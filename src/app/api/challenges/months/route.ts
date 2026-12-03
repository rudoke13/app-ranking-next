import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"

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
}

type MonthsCacheEntry = {
  cachedAt: number
  data: MonthsPayload
}

const MONTHS_CACHE_TTL_MS = 0
let monthsCache: MonthsCacheEntry | null = null
let monthsInFlight: Promise<MonthsPayload> | null = null

const readMonthsCache = () => {
  if (MONTHS_CACHE_TTL_MS <= 0) return null
  if (!monthsCache) return null
  if (Date.now() - monthsCache.cachedAt > MONTHS_CACHE_TTL_MS) {
    monthsCache = null
    return null
  }
  return monthsCache.data
}

export async function GET(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return jsonResponse(
      { ok: false, message: "Nao autorizado." },
      { status: 401 }
    )
  }

  const searchParams = new URL(request.url).searchParams
  const freshParam = (searchParams.get("fresh") ?? "").toLowerCase()
  const forceFresh =
    freshParam === "1" || freshParam === "true" || freshParam === "yes"

  if (!forceFresh) {
    const cached = readMonthsCache()
    if (cached) {
      return jsonResponse({ ok: true, data: cached })
    }

    if (monthsInFlight) {
      const data = await monthsInFlight
      return jsonResponse({ ok: true, data })
    }
  }

  const loadMonths = async (): Promise<MonthsPayload> => {
    const [rounds, challenges, openRound, challengeMonths] = await Promise.all([
      db.rounds.findMany({
        distinct: ["reference_month"],
        select: { reference_month: true },
        orderBy: { reference_month: "desc" },
        take: 24,
      }),
      db.$queryRaw<Array<{ month_start: Date }>>`
        SELECT month_start
        FROM (
          SELECT date_trunc('month', scheduled_for AT TIME ZONE 'America/Sao_Paulo')::date AS month_start
          FROM challenges
          WHERE scheduled_for IS NOT NULL
          UNION
          SELECT date_trunc('month', played_at AT TIME ZONE 'America/Sao_Paulo')::date AS month_start
          FROM challenges
          WHERE played_at IS NOT NULL
        ) AS months
        ORDER BY month_start DESC
        LIMIT 24
      `,
      db.rounds.findFirst({
        where: { status: "open" },
        select: { reference_month: true },
        orderBy: { reference_month: "desc" },
      }),
      db.$queryRaw<Array<{ month: string }>>`
        SELECT DISTINCT to_char(scheduled_for AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS month
        FROM challenges
        WHERE scheduled_for IS NOT NULL AND status <> 'cancelled'
        ORDER BY month DESC
        LIMIT 24
      `,
    ])

    const monthSet = new Set<string>()

    rounds.forEach((round) => {
      monthSet.add(monthValueFromDateOnly(round.reference_month))
    })

    challenges.forEach((challenge) => {
      // month_start é uma data (meia-noite UTC): no fuso de Brasília ela cairia
      // no último dia do mês anterior.
      monthSet.add(monthValueFromDateOnly(challenge.month_start))
    })

    const currentMonth = openRound?.reference_month
      ? monthValueFromDateOnly(openRound.reference_month)
      : null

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
    }
  }

  const inFlight = loadMonths()
  if (!forceFresh) {
    monthsInFlight = inFlight
  }
  const payload = await inFlight.finally(() => {
    if (monthsInFlight === inFlight) {
      monthsInFlight = null
    }
  })

  if (MONTHS_CACHE_TTL_MS > 0) {
    monthsCache = {
      cachedAt: Date.now(),
      data: payload,
    }
  }

  return jsonResponse({ ok: true, data: payload })
}
