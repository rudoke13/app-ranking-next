import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { logAction, monthOfDate } from "@/lib/domain/admin-log"
import { hasAdminAccess } from "@/lib/domain/permissions"
import {
  parseRoundDatesInput,
  roundDateColumns,
  roundDatesInputSchema,
} from "@/lib/domain/round-dates-input"
import {
  lockCategory,
  openDueRounds,
  roundRowColumns,
  toScheduleRoundForEdit,
  type RoundRow,
} from "@/lib/domain/round-lifecycle"
import { planEdit } from "@/lib/domain/round-schedule"

// "Editar datas" de uma rodada programada ou aberta (R6: estender = mudar o
// encerramento) e, se pedido, empurrar as programadas seguintes (R12).
// "Excluir" só para programada. Só admin.

const editSchema = roundDatesInputSchema.extend({ cascade: z.boolean().optional() })

// Rodadas gerais antigas (sem categoria) formam um grupo só.
const GENERAL_KEY = 0

const roundIdFrom = async (params: Promise<{ id: string }>) => {
  const { id } = await params
  const roundId = Number(id)
  return Number.isInteger(roundId) && roundId > 0 ? roundId : null
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  if (!hasAdminAccess(session)) {
    return NextResponse.json({ ok: false, message: "Só o admin muda as datas da rodada." }, { status: 403 })
  }
  const roundId = await roundIdFrom(params)
  if (!roundId) {
    return NextResponse.json({ ok: false, message: "Rodada inválida." }, { status: 400 })
  }
  const parsed = editSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }
  const dates = parseRoundDatesInput(parsed.data)
  if (!dates) {
    return NextResponse.json({ ok: false, message: "Datas inválidas." }, { status: 400 })
  }

  const target = await db.rounds.findUnique({ where: { id: roundId }, select: { ranking_id: true } })
  if (!target) {
    return NextResponse.json({ ok: false, message: "Rodada não encontrada." }, { status: 404 })
  }
  const rankingKey = target.ranking_id ?? GENERAL_KEY
  const actorId = Number(session.userId) || null

  const result = await db.$transaction(async (tx) => {
    await lockCategory(tx, rankingKey)
    const rows = (await tx.rounds.findMany({
      where: { ranking_id: target.ranking_id },
      select: roundRowColumns,
    })) as RoundRow[]
    const plan = planEdit(
      rows.map((row) => toScheduleRoundForEdit(row, rankingKey)),
      roundId,
      dates,
      parsed.data.cascade === true
    )
    if (plan.problem) return plan
    const now = new Date()
    for (const update of plan.updates) {
      await tx.rounds.update({
        where: { id: update.id },
        data: { ...roundDateColumns(update.dates), updated_at: now, updated_by: actorId },
      })
    }
    const edited = rows.find((row) => row.id === roundId)
    await logAction(tx, {
      action: "round_edited",
      actorId,
      rankingId: target.ranking_id,
      roundId,
      details: {
        month: edited ? monthOfDate(edited.reference_month) : null,
        updatedIds: plan.updates.map((item) => item.id),
        days: plan.days,
      },
    })
    return plan
  })

  if (result.problem) {
    return NextResponse.json({ ok: false, message: result.problem }, { status: 422 })
  }
  // Datas novas podem já estar vencidas: abre se puder (R5).
  if (target.ranking_id !== null) await openDueRounds(new Date(), [target.ranking_id])
  return NextResponse.json({
    ok: true,
    data: { updated: result.updates.map((item) => item.id), days: result.days },
  })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  if (!hasAdminAccess(session)) {
    return NextResponse.json({ ok: false, message: "Só o admin exclui rodadas." }, { status: 403 })
  }
  const roundId = await roundIdFrom(params)
  if (!roundId) {
    return NextResponse.json({ ok: false, message: "Rodada inválida." }, { status: 400 })
  }
  const round = await db.rounds.findUnique({
    where: { id: roundId },
    select: { status: true, ranking_id: true, reference_month: true, _count: { select: { challenges: true } } },
  })
  if (!round) {
    return NextResponse.json({ ok: false, message: "Rodada não encontrada." }, { status: 404 })
  }
  if (round.status !== "draft") {
    return NextResponse.json(
      { ok: false, message: "Só rodada programada pode ser excluída." },
      { status: 422 }
    )
  }
  if (round._count.challenges > 0) {
    return NextResponse.json({ ok: false, message: "Esta rodada já tem desafios." }, { status: 422 })
  }
  // Só apaga se ainda estiver programada (não abriu no meio do caminho).
  const actorId = Number(session.userId) || null
  const deleted = await db.$transaction(async (tx) => {
    const removed = await tx.rounds.deleteMany({ where: { id: roundId, status: "draft" } })
    if (removed.count) {
      await logAction(tx, {
        action: "round_deleted",
        actorId,
        rankingId: round.ranking_id,
        roundId,
        details: { month: monthOfDate(round.reference_month) },
      })
    }
    return removed
  })
  if (!deleted.count) {
    return NextResponse.json(
      { ok: false, message: "Só rodada programada pode ser excluída." },
      { status: 422 }
    )
  }
  return NextResponse.json({ ok: true, data: { status: "deleted" } })
}
