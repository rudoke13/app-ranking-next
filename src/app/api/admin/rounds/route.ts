import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { monthKeyFromValue } from "@/lib/date"
import { db } from "@/lib/db"
import { adminRoundsListData } from "@/lib/domain/admin-rounds-list"
import { logAction } from "@/lib/domain/admin-log"
import { getAllowedRankingIds } from "@/lib/domain/collaborator-access"
import { hasAdminAccess, hasStaffAccess } from "@/lib/domain/permissions"
import { ensureRoundsOpened } from "@/lib/domain/round-auto-open"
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
import { monthLabel, programProblems, type RoundDates } from "@/lib/domain/round-schedule"

// Admin → Rodadas (spec 2026-12-04-rodadas-independentes-design.md).
// GET: a lista (equipe; colaborador vê as categorias dele).
// POST: "Programar rodadas" — várias rodadas de uma categoria ou de todas as
// categorias ativas, de uma vez, tudo ou nada (só admin).

const programSchema = z.object({
  ranking_id: z.union([z.number().int().positive(), z.literal("all")]),
  rounds: z
    .array(roundDatesInputSchema.extend({ reference_month: z.string().regex(/^\d{4}-\d{2}$/) }))
    .min(1)
    .max(12),
})

export async function GET() {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  if (!hasStaffAccess(session)) {
    return NextResponse.json({ ok: false, message: "Acesso restrito." }, { status: 403 })
  }

  const allowedRankingIds = await getAllowedRankingIds(session)
  if (allowedRankingIds !== null && allowedRankingIds.length === 0) {
    return NextResponse.json({
      ok: true,
      data: adminRoundsListData([], { role: session.role, allowedRankingIds }, new Date()),
    })
  }

  // Abre a programada cuja data chegou antes de mostrar a lista (R5).
  await ensureRoundsOpened()
  const rounds = await db.rounds.findMany({
    include: { rankings: { select: { id: true, name: true } } },
    where: allowedRankingIds === null ? undefined : { ranking_id: { in: allowedRankingIds } },
    orderBy: [{ reference_month: "desc" }, { id: "desc" }],
  })

  const activeCategories = hasAdminAccess(session)
    ? await db.rankings.findMany({ where: { is_active: true }, select: { id: true, name: true }, orderBy: { id: "asc" } })
    : undefined

  return NextResponse.json({
    ok: true,
    data: { ...adminRoundsListData(rounds, { role: session.role, allowedRankingIds }, new Date()), activeCategories },
  })
}

export async function POST(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  if (!hasAdminAccess(session)) {
    return NextResponse.json({ ok: false, message: "Só o admin programa rodadas." }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const parsed = programSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const incomingRows: Array<{ referenceMonth: string; dates: RoundDates }> = []
  for (const row of parsed.data.rounds) {
    const dates = parseRoundDatesInput(row)
    if (!dates || Number.isNaN(monthKeyFromValue(row.reference_month).getTime())) {
      return NextResponse.json(
        { ok: false, message: `Datas inválidas em ${monthLabel(row.reference_month)}.` },
        { status: 400 }
      )
    }
    incomingRows.push({ referenceMonth: row.reference_month, dates })
  }

  const targets =
    parsed.data.ranking_id === "all"
      ? await db.rankings.findMany({ where: { is_active: true }, select: { id: true, name: true }, orderBy: { id: "asc" } })
      : await db.rankings.findMany({ where: { id: parsed.data.ranking_id }, select: { id: true, name: true } })
  if (!targets.length) {
    return NextResponse.json({ ok: false, message: "Categoria não encontrada." }, { status: 404 })
  }
  const many = parsed.data.ranking_id === "all"
  const actorId = Number(session.userId) || null

  const result = await db.$transaction(async (tx) => {
    const problems: string[] = []
    for (const target of targets) {
      await lockCategory(tx, target.id)
      const existing = (await tx.rounds.findMany({
        where: { ranking_id: target.id },
        select: roundRowColumns,
      })) as RoundRow[]
      const found = programProblems(
        existing.map((row) => toScheduleRoundForEdit(row, target.id)),
        incomingRows.map((row) => ({ rankingId: target.id, ...row }))
      )
      problems.push(...found.map((text) => (many ? `${target.name}: ${text}` : text)))
    }
    if (problems.length) return { problems, created: 0 }
    let created = 0
    for (const target of targets) {
      for (const row of incomingRows) {
        await tx.rounds.create({
          data: {
            title: `Rodada de ${monthLabel(row.referenceMonth)}`,
            reference_month: monthKeyFromValue(row.referenceMonth),
            ranking_id: target.id,
            ...roundDateColumns(row.dates),
            status: "draft",
            updated_by: actorId,
          },
        })
        created += 1
      }
      await logAction(tx, {
        action: "rounds_programmed",
        actorId,
        rankingId: target.id,
        details: { months: incomingRows.map((row) => row.referenceMonth) },
      })
    }
    return { problems, created }
  })

  if (result.problems.length) {
    return NextResponse.json({ ok: false, message: result.problems.join("\n") }, { status: 422 })
  }

  // Programada com a data de abrir já passada abre agora, se puder (R5).
  const opened = await openDueRounds(new Date(), targets.map((target) => target.id))
  return NextResponse.json(
    { ok: true, data: { created: result.created, opened: opened.opened.length } },
    { status: 201 }
  )
}
