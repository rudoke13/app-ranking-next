import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { monthKeyFromValue } from "@/lib/date"
import { db } from "@/lib/db"
import { getAllowedRankingIds } from "@/lib/domain/collaborator-access"
import { hasStaffAccess } from "@/lib/domain/permissions"
import { newRoundDefaultWindows } from "@/lib/domain/round-defaults"

const createSchema = z.object({
  title: z.string().min(3).max(150),
  reference_month: z.string().regex(/^\d{4}-\d{2}$/),
  ranking_id: z.number().int().positive().optional().nullable(),
})

const monthLabel = (value: Date) =>
  value.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })

export async function GET() {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Nao autorizado." },
      { status: 401 }
    )
  }

  if (!hasStaffAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Acesso restrito." },
      { status: 403 }
    )
  }

  const allowedRankingIds = await getAllowedRankingIds(session)
  if (allowedRankingIds !== null && allowedRankingIds.length === 0) {
    return NextResponse.json({
      ok: true,
      data: [],
      viewer: { role: session.role, allowedRankingIds },
    })
  }

  const rounds = await db.rounds.findMany({
    include: { rankings: true },
    where:
      allowedRankingIds === null
        ? undefined
        : {
            ranking_id: {
              in: allowedRankingIds,
            },
          },
    orderBy: [{ reference_month: "desc" }, { id: "desc" }],
  })

  return NextResponse.json({
    ok: true,
    data: rounds.map((round) => ({
      id: round.id,
      title: round.title,
      status: round.status,
      referenceMonth: round.reference_month.toISOString().slice(0, 7),
      referenceLabel: monthLabel(round.reference_month),
      ranking: round.rankings
        ? { id: round.rankings.id, name: round.rankings.name }
        : null,
      openChallengesAt: round.open_challenges_at.toISOString(),
      matchesDeadline: round.matches_deadline.toISOString(),
    })),
    viewer: { role: session.role, allowedRankingIds },
  })
}

export async function POST(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Nao autorizado." },
      { status: 401 }
    )
  }

  if (!hasStaffAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Acesso restrito." },
      { status: 403 }
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados invalidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const allowedRankingIds = await getAllowedRankingIds(session)
  if (allowedRankingIds !== null) {
    const requestedRankingId = parsed.data.ranking_id
    if (!requestedRankingId) {
      return NextResponse.json(
        { ok: false, message: "Colaborador precisa selecionar um ranking." },
        { status: 403 }
      )
    }
    if (!allowedRankingIds.includes(requestedRankingId)) {
      return NextResponse.json(
        { ok: false, message: "Sem permissao para este ranking." },
        { status: 403 }
      )
    }
  }

  const monthKey = monthKeyFromValue(parsed.data.reference_month)
  if (Number.isNaN(monthKey.getTime())) {
    return NextResponse.json(
      { ok: false, message: "Mes de referencia invalido." },
      { status: 400 }
    )
  }

  // Janelas padrão no horário de Brasília (03/12/2026).
  const windows = newRoundDefaultWindows(parsed.data.reference_month)

  const created = await db.rounds.create({
    data: {
      title: parsed.data.title.trim(),
      reference_month: monthKey,
      ranking_id: parsed.data.ranking_id ?? null,
      round_opens_at: windows.roundOpensAt,
      blue_point_opens_at: windows.blueStart,
      blue_point_closes_at: windows.blueEnd,
      open_challenges_at: windows.openStart,
      open_challenges_end_at: windows.openEnd,
      matches_deadline: windows.deadline,
      status: "open",
      updated_by: Number(session.userId),
    },
  })

  return NextResponse.json({ ok: true, data: { id: created.id } }, { status: 201 })
}
