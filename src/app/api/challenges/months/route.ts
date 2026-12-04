import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { hasStaffAccess } from "@/lib/domain/permissions"
import { ensureRoundsOpened } from "@/lib/domain/round-auto-open"
import { challengeMonthLabels, viewerNextRound, viewerOpenMonth } from "@/lib/ui/challenge-months"

export const dynamic = "force-dynamic"
export const revalidate = 0

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
} as const

const jsonResponse = (body: unknown, init?: { status?: number }) =>
  NextResponse.json(body, {
    status: init?.status,
    headers: NO_STORE_HEADERS,
  })

const monthValueFromDateOnly = (value: Date) => {
  const year = value.getUTCFullYear()
  const month = String(value.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

type MonthsPayload = {
  months: string[]
  currentMonth: string | null
  // Meses (do agendamento, como no cálculo do ranking) com algum desafio não
  // cancelado: a tela abre no último deles enquanto a rodada aberta está vazia.
  monthsWithChallenges: string[]
  // Nome curto de cada mês de rodada da lista ("1ª/2027 · fev").
  labels: Record<string, string>
  // Sem rodada aberta nas categorias de quem vê: a próxima programada (R9).
  nextRound: { label: string; opensAt: string } | null
}

// Pedido em andamento por quem está vendo: o jogador recebe o mês das
// categorias dele (item 4.1), então a resposta não pode ir para outra pessoa.
const monthsInFlight = new Map<string, Promise<MonthsPayload>>()

export async function GET(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return jsonResponse(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  const searchParams = new URL(request.url).searchParams
  const freshParam = (searchParams.get("fresh") ?? "").toLowerCase()
  const forceFresh =
    freshParam === "1" || freshParam === "true" || freshParam === "yes"

  const isStaff = hasStaffAccess(session)
  const scope = isStaff ? "staff" : `user:${session.userId}`

  if (!forceFresh) {
    const pending = monthsInFlight.get(scope)
    if (pending) {
      const data = await pending
      return jsonResponse({ ok: true, data })
    }
  }

  const loadMonths = async (): Promise<MonthsPayload> => {
    // Jogador: só as categorias dele (staff: todas).
    const rankingIds = isStaff
      ? null
      : (
          await db.ranking_memberships.findMany({
            where: { user_id: Number(session.userId) },
            select: { ranking_id: true },
          })
        ).map((membership) => membership.ranking_id)
    const rankingFilter =
      rankingIds === null ? Prisma.empty : Prisma.sql`AND c.ranking_id = ANY(${rankingIds}::int[])`

    // Abre a programada cuja data chegou antes de ler a rodada (R5).
    await ensureRoundsOpened()
    const viewerRounds =
      rankingIds === null ? {} : { OR: [{ ranking_id: { in: rankingIds } }, { ranking_id: null }] }
    const [rounds, challenges, openRounds, challengeMonths, roundMonthRows, drafts] = await Promise.all([
      // Rodadas programadas (ainda sem jogo) não entram na lista de meses.
      db.rounds.findMany({
        where: { status: { not: "draft" } },
        distinct: ["reference_month"],
        select: { reference_month: true },
        orderBy: { reference_month: "desc" },
        take: 24,
      }),
      // Mês de um jogo = mês da rodada dele (spec 2026-12-04, R2).
      db.$queryRaw<Array<{ month_start: Date }>>`
        SELECT DISTINCT r.reference_month AS month_start
        FROM challenges c
        JOIN rounds r ON r.id = c.round_id
        ORDER BY month_start DESC
        LIMIT 24
      `,
      db.rounds.findMany({
        where: { status: "open" },
        select: { ranking_id: true, reference_month: true },
      }),
      db.$queryRaw<Array<{ month: string }>>`
        SELECT DISTINCT to_char(r.reference_month, 'YYYY-MM') AS month
        FROM challenges c
        JOIN rounds r ON r.id = c.round_id
        WHERE c.status <> 'cancelled' ${rankingFilter}
        ORDER BY month DESC
        LIMIT 24
      `,
      // Meses de rodada de quem vê (programadas incluídas), para o número.
      db.rounds.findMany({
        where: viewerRounds,
        distinct: ["reference_month"],
        select: { reference_month: true },
      }),
      db.rounds.findMany({
        where: {
          status: "draft",
          ...(rankingIds === null ? {} : { ranking_id: { in: rankingIds } }),
        },
        select: {
          ranking_id: true,
          reference_month: true,
          round_opens_at: true,
          blue_point_opens_at: true,
        },
      }),
    ])
    const roundMonths = roundMonthRows.map((row) => monthValueFromDateOnly(row.reference_month))

    const monthSet = new Set<string>()

    rounds.forEach((round) => {
      monthSet.add(monthValueFromDateOnly(round.reference_month))
    })

    challenges.forEach((challenge) => {
      // month_start é uma data (meia-noite UTC): no fuso de Brasília ela cairia
      // no último dia do mês anterior.
      monthSet.add(monthValueFromDateOnly(challenge.month_start))
    })

    const currentMonth = viewerOpenMonth(
      openRounds.map((round) => ({
        rankingId: round.ranking_id,
        referenceMonth: monthValueFromDateOnly(round.reference_month),
      })),
      rankingIds
    )

    if (currentMonth) {
      monthSet.add(currentMonth)
    }

    const months = Array.from(monthSet)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 24)

    return {
      months,
      currentMonth,
      monthsWithChallenges: challengeMonths.map((row) => row.month),
      labels: challengeMonthLabels(roundMonths, months),
      nextRound: currentMonth
        ? null
        : viewerNextRound(
            drafts.map((round) => ({
              rankingId: round.ranking_id,
              referenceMonth: monthValueFromDateOnly(round.reference_month),
              opensAt: round.round_opens_at ?? round.blue_point_opens_at,
            })),
            rankingIds,
            roundMonths
          ),
    }
  }

  const inFlight = loadMonths()
  if (!forceFresh) {
    monthsInFlight.set(scope, inFlight)
  }
  const payload = await inFlight.finally(() => {
    if (monthsInFlight.get(scope) === inFlight) {
      monthsInFlight.delete(scope)
    }
  })

  return jsonResponse({ ok: true, data: payload })
}
