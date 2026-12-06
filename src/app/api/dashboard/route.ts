import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import {
  resolveChallengeResultForUser,
  resolveChallengeStatus,
  resolveChallengeWinner,
} from "@/lib/challenges/result"
import { openRoundQuery } from "@/lib/domain/dashboard-round"
import { ensureRoundsOpened } from "@/lib/domain/round-auto-open"
import { loadDashboardPlayer } from "@/lib/domain/dashboard-player-loader"
import { parseCategoryParam, pickDashboardCategory } from "@/lib/domain/dashboard-category"
import { isDateToBeAgreed } from "@/lib/domain/challenge-schedule"
import { challengeRoundMonthValue, challengeRoundSelect } from "@/lib/domain/challenge-month"
import { loadCategorySummaries } from "@/lib/domain/dashboard-categories-loader"
import { db } from "@/lib/db"

const formatName = (first?: string | null, last?: string | null, nickname?: string | null) => {
  const full = `${first ?? ""} ${last ?? ""}`.trim()
  if (nickname && nickname.trim()) {
    return full ? `${full} "${nickname.trim()}"` : nickname.trim()
  }
  return full || "Jogador"
}

type DashboardCacheEntry = {
  cachedAt: number
  data: unknown
}

type DashboardInFlightResult = {
  dataPayload: unknown
  baseQueryMs: number
  roundQueryMs: number
  statsQueryMs: number
}

const DASHBOARD_CACHE_TTL_MS = 0
const MAX_DASHBOARD_CACHE_ENTRIES = 300
const dashboardCache = new Map<string, DashboardCacheEntry>()
const dashboardInFlight = new Map<string, Promise<DashboardInFlightResult>>()
const NO_STORE_CACHE_CONTROL =
  "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"

const readDashboardCache = (cacheKey: string) => {
  if (DASHBOARD_CACHE_TTL_MS <= 0) return null
  const cached = dashboardCache.get(cacheKey)
  if (!cached) return null
  if (Date.now() - cached.cachedAt > DASHBOARD_CACHE_TTL_MS) {
    dashboardCache.delete(cacheKey)
    return null
  }
  return cached.data
}

const writeDashboardCache = (cacheKey: string, data: unknown) => {
  if (DASHBOARD_CACHE_TTL_MS <= 0) return
  if (dashboardCache.size >= MAX_DASHBOARD_CACHE_ENTRIES) {
    const oldestKey = dashboardCache.keys().next().value
    if (oldestKey) {
      dashboardCache.delete(oldestKey)
    }
  }
  dashboardCache.set(cacheKey, {
    cachedAt: Date.now(),
    data,
  })
}

// Sem categoria (o admin): o mesmo de hoje. Sem vínculo, os números do clube,
// licença e inativos ficam vazios, como já ficavam.
async function loadWithoutCategory(userId: number, now: Date) {
  // Abre a programada cuja data chegou antes de ler a rodada (R5).
  await ensureRoundsOpened()
  const [openGlobalRound, receivedChallenges, myChallenges, recentResults, categories] = await Promise.all([
    db.rounds.findFirst(openRoundQuery(null)),
    db.challenges.findMany({
      where: {
        challenged_id: userId,
        status: { not: "cancelled" },
      },
      select: {
        id: true,
        status: true,
        scheduled_for: true,
        created_at: true,
        winner: true,
        played_at: true,
        challenger_games: true,
        challenged_games: true,
        challenger_walkover: true,
        challenged_walkover: true,
        users_challenges_challenger_idTousers: {
          select: { first_name: true, last_name: true, nickname: true },
        },
      },
      orderBy: [{ scheduled_for: "desc" }, { id: "desc" }],
      take: 3,
    }),
    db.challenges.findMany({
      where: {
        OR: [{ challenger_id: userId }, { challenged_id: userId }],
        status: { not: "cancelled" },
      },
      select: {
        id: true,
        status: true,
        winner: true,
        played_at: true,
        challenger_games: true,
        challenged_games: true,
        challenger_walkover: true,
        challenged_walkover: true,
        scheduled_for: true,
        created_at: true,
        challenger_id: true,
        challenged_id: true,
        rankings: { select: { name: true } },
        ...challengeRoundSelect,
        users_challenges_challenger_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            nickname: true,
            avatarUrl: true,
            phone: true,
          },
        },
        users_challenges_challenged_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            nickname: true,
            avatarUrl: true,
            phone: true,
          },
        },
      },
      orderBy: [{ scheduled_for: "desc" }, { id: "desc" }],
      take: 10,
    }),
    db.challenges.findMany({
      where: {
        AND: [
          {
            OR: [{ challenger_id: userId }, { challenged_id: userId }],
          },
          {
            OR: [
              { status: "completed" },
              { winner: { not: null } },
              { played_at: { not: null } },
              { challenger_games: { not: null } },
              { challenged_games: { not: null } },
              { challenger_walkover: true },
              { challenged_walkover: true },
              { challenger_retired: true },
              { challenged_retired: true },
            ],
          },
        ],
      },
      select: {
        id: true,
        status: true,
        winner: true,
        played_at: true,
        scheduled_for: true,
        challenger_id: true,
        challenged_id: true,
        challenger_games: true,
        challenged_games: true,
        challenger_tiebreak: true,
        challenged_tiebreak: true,
        challenger_walkover: true,
        challenged_walkover: true,
        challenger_retired: true,
        challenged_retired: true,
        users_challenges_challenger_idTousers: {
          select: { first_name: true, last_name: true, nickname: true },
        },
        users_challenges_challenged_idTousers: {
          select: { first_name: true, last_name: true, nickname: true },
        },
      },
      orderBy: [{ played_at: "desc" }, { scheduled_for: "desc" }, { id: "desc" }],
      take: 9,
    }),
    // Item 1.1: sem categoria (o admin), uma linha por categoria.
    loadCategorySummaries(now),
  ])

  return {
    categories,
    legacy: {
      round: openGlobalRound
        ? {
            id: openGlobalRound.id,
            title: openGlobalRound.title,
            referenceMonth: openGlobalRound.reference_month.toISOString(),
            rankingName: "Geral",
            bluePointOpensAt: openGlobalRound.blue_point_opens_at.toISOString(),
            openChallengesAt: openGlobalRound.open_challenges_at.toISOString(),
            matchesDeadline: openGlobalRound.matches_deadline.toISOString(),
            status: openGlobalRound.status,
          }
        : null,
      stats: {
        activePlayers: 0,
        bluePoints: 0,
        challengeMonthCount: 0,
        pendingMonthCount: 0,
        myPendingCount: 0,
        myPosition: null,
        rankingUpdatedAt: null,
        lastMonthChange: null,
      },
      licensePlayers: [] as Array<{ id: number; name: string; avatarUrl: string | null }>,
      inactivePlayers: [] as Array<{ id: number; name: string; avatarUrl: string | null }>,
      received: receivedChallenges.map((challenge) => ({
        id: challenge.id,
        status: resolveChallengeStatus({
          status: challenge.status,
          winner: challenge.winner,
          played_at: challenge.played_at,
          challenger_games: challenge.challenger_games,
          challenged_games: challenge.challenged_games,
          challenger_walkover: challenge.challenger_walkover,
          challenged_walkover: challenge.challenged_walkover,
        }),
        scheduledFor: challenge.scheduled_for.toISOString(),
        dateToBeAgreed: isDateToBeAgreed({
          createdAt: challenge.created_at,
          scheduledFor: challenge.scheduled_for,
        }),
        opponent: formatName(
          challenge.users_challenges_challenger_idTousers.first_name,
          challenge.users_challenges_challenger_idTousers.last_name,
          challenge.users_challenges_challenger_idTousers.nickname
        ),
      })),
      myChallenges: myChallenges.map((challenge) => ({
        id: challenge.id,
        status: resolveChallengeStatus({
          status: challenge.status,
          winner: challenge.winner,
          played_at: challenge.played_at,
          challenger_games: challenge.challenger_games,
          challenged_games: challenge.challenged_games,
          challenger_walkover: challenge.challenger_walkover,
          challenged_walkover: challenge.challenged_walkover,
        }),
        scheduledFor: challenge.scheduled_for.toISOString(),
        // Mês da rodada do jogo (spec 2026-12-04, R2); null sem rodada.
        roundMonth: challengeRoundMonthValue(challenge) || null,
        dateToBeAgreed: isDateToBeAgreed({
          createdAt: challenge.created_at,
          scheduledFor: challenge.scheduled_for,
        }),
        ranking: challenge.rankings.name,
        isChallenger: challenge.challenger_id === userId,
        challenger: {
          id: challenge.challenger_id,
          name: formatName(
            challenge.users_challenges_challenger_idTousers.first_name,
            challenge.users_challenges_challenger_idTousers.last_name,
            challenge.users_challenges_challenger_idTousers.nickname
          ),
          avatarUrl: challenge.users_challenges_challenger_idTousers.avatarUrl ?? null,
          phone: challenge.users_challenges_challenger_idTousers.phone ?? null,
        },
        challenged: {
          id: challenge.challenged_id,
          name: formatName(
            challenge.users_challenges_challenged_idTousers.first_name,
            challenge.users_challenges_challenged_idTousers.last_name,
            challenge.users_challenges_challenged_idTousers.nickname
          ),
          avatarUrl: challenge.users_challenges_challenged_idTousers.avatarUrl ?? null,
          phone: challenge.users_challenges_challenged_idTousers.phone ?? null,
        },
      })),
      recentResults: recentResults.map((challenge) => ({
          winner: resolveChallengeWinner({
            winner: challenge.winner,
            challenger_games: challenge.challenger_games,
            challenged_games: challenge.challenged_games,
            challenger_walkover: challenge.challenger_walkover,
            challenged_walkover: challenge.challenged_walkover,
            challenger_retired: challenge.challenger_retired,
            challenged_retired: challenge.challenged_retired,
          }),
        id: challenge.id,
        playedAt: challenge.played_at?.toISOString() ?? null,
          result: resolveChallengeResultForUser({
            userId,
            challengerId: challenge.challenger_id,
            challengedId: challenge.challenged_id,
            winner: challenge.winner,
            challenger_games: challenge.challenger_games,
            challenged_games: challenge.challenged_games,
            challenger_walkover: challenge.challenger_walkover,
            challenged_walkover: challenge.challenged_walkover,
            challenger_retired: challenge.challenger_retired,
            challenged_retired: challenge.challenged_retired,
          }),
        challenger: {
          id: challenge.challenger_id,
          name: formatName(
            challenge.users_challenges_challenger_idTousers.first_name,
            challenge.users_challenges_challenger_idTousers.last_name,
            challenge.users_challenges_challenger_idTousers.nickname
          ),
        },
        challenged: {
          id: challenge.challenged_id,
          name: formatName(
            challenge.users_challenges_challenged_idTousers.first_name,
            challenge.users_challenges_challenged_idTousers.last_name,
            challenge.users_challenges_challenged_idTousers.nickname
          ),
        },
        score: {
          challengerGames: challenge.challenger_games,
          challengedGames: challenge.challenged_games,
          challengerTiebreak: challenge.challenger_tiebreak,
          challengedTiebreak: challenge.challenged_tiebreak,
          challengerWalkover: Boolean(challenge.challenger_walkover),
          challengedWalkover: Boolean(challenge.challenged_walkover),
          challengerRetired: Boolean(challenge.challenger_retired),
          challengedRetired: Boolean(challenge.challenged_retired),
        },
      })),
    },
  }
}

export async function GET(request: Request) {
  const startedAt = performance.now()
  const buildTimingHeader = (entries: Array<[string, number]>) =>
    entries.map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`).join(", ")
  const applyResponseMeta = (
    response: NextResponse,
    entries: Array<[string, number]>
  ) => {
    response.headers.set("Server-Timing", buildTimingHeader(entries))
    response.headers.set("Cache-Control", NO_STORE_CACHE_CONTROL)
    response.headers.set("Vary", "Cookie")
  }

  const session = await getSessionFromCookies()
  if (!session) {
    const response = NextResponse.json(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
    applyResponseMeta(
      response,
      [["total", performance.now() - startedAt]]
    )
    return response
  }
  const sessionMs = performance.now() - startedAt

  const userId = Number(session.userId)
  const isAdmin = session.role === "admin"
  if (!Number.isFinite(userId)) {
    const response = NextResponse.json(
      { ok: false, message: "Usuário inválido." },
      { status: 400 }
    )
    applyResponseMeta(
      response,
      [
        ["session", sessionMs],
        ["total", performance.now() - startedAt],
      ]
    )
    return response
  }
  const searchParams = new URL(request.url).searchParams
  // B3: quem joga em 2 categorias escolhe qual ver (?categoria=); cada uma
  // tem a sua guarda.
  const requestedCategory = parseCategoryParam(searchParams.get("categoria"))
  const cacheKey = `${session.role}:${userId}:${requestedCategory ?? "padrao"}`
  const freshParam = (searchParams.get("fresh") ?? "").toLowerCase()
  const bypassCache =
    freshParam === "1" || freshParam === "true" || freshParam === "yes"
  const inFlightKey = bypassCache ? `${cacheKey}:fresh` : cacheKey

  if (bypassCache) {
    dashboardCache.delete(cacheKey)
  }

  if (!bypassCache) {
    const cachedData = readDashboardCache(cacheKey)
    if (cachedData) {
      const response = NextResponse.json({
        ok: true,
        data: cachedData,
      })
      applyResponseMeta(response, [
          ["session", sessionMs],
          ["cache", performance.now() - startedAt - sessionMs],
          ["total", performance.now() - startedAt],
        ])
      return response
    }
  }

  const pendingFetch = dashboardInFlight.get(inFlightKey)
  if (pendingFetch) {
    try {
      const pendingResult = await pendingFetch
      const response = NextResponse.json({
        ok: true,
        data: pendingResult.dataPayload,
      })
      applyResponseMeta(response, [
          ["session", sessionMs],
          ["wait", performance.now() - startedAt - sessionMs],
          ["total", performance.now() - startedAt],
        ])
      return response
    } catch {
      const response = NextResponse.json(
        { ok: false, message: "Erro ao carregar dashboard." },
        { status: 500 }
      )
      applyResponseMeta(
        response,
        [
          ["session", sessionMs],
          ["total", performance.now() - startedAt],
        ]
      )
      return response
    }
  }

  let resolveInFlight: ((value: DashboardInFlightResult) => void) | undefined
  let rejectInFlight: ((reason?: unknown) => void) | undefined
  const inFlightPromise = new Promise<DashboardInFlightResult>((resolve, reject) => {
    resolveInFlight = resolve
    rejectInFlight = reject
  })
  dashboardInFlight.set(inFlightKey, inFlightPromise)

  try {
  const now = new Date()

  const baseQueryStartedAt = performance.now()
  const memberships = await db.ranking_memberships.findMany({
    where: { user_id: userId },
    select: {
      ranking_id: true,
      position: true,
      rankings: {
        select: { id: true, name: true, slug: true, challenge_range: true, has_access_challenge: true, access_from_position: true },
      },
    },
    orderBy: { ranking_id: "asc" },
  })
  const chosenCategory = pickDashboardCategory(
    memberships.map((item) => ({ rankingId: item.ranking_id })),
    requestedCategory
  )
  const membership = memberships.find((item) => item.ranking_id === chosenCategory) ?? null
  // Seletor no topo do Início: só com 2 ou mais categorias.
  const myCategories =
    memberships.length > 1 ? memberships.map((item) => ({ id: item.rankings.id, name: item.rankings.name })) : []
  const baseQueryMs = performance.now() - baseQueryStartedAt

  const roundQueryStartedAt = performance.now()
  // Jogador com categoria: os cartões do Dashboard novo (bloco 3). Sem
  // categoria (o admin): o quadro de categorias, como hoje.
  const player = membership
    ? await loadDashboardPlayer({
        rankingId: membership.ranking_id,
        rankingRules: membership.rankings,
        userId,
        isAdmin,
        now,
      })
    : null
  const roundQueryMs = performance.now() - roundQueryStartedAt

  const statsQueryStartedAt = performance.now()
  const withoutCategory = membership ? null : await loadWithoutCategory(userId, now)
  const statsQueryMs = performance.now() - statsQueryStartedAt

  const dataPayload = {
    viewerId: userId,
    isAdmin,
    categories: withoutCategory?.categories ?? null,
    defaultRanking: membership
      ? {
          id: membership.rankings.id,
          name: membership.rankings.name,
          slug: membership.rankings.slug,
          position: membership.position ?? null,
        }
      : null,
    player,
    myCategories,
    ...(withoutCategory ? withoutCategory.legacy : {}),
  }

  writeDashboardCache(cacheKey, dataPayload)
  resolveInFlight?.({
    dataPayload,
    baseQueryMs,
    roundQueryMs,
    statsQueryMs,
  })

  const response = NextResponse.json({
    ok: true,
    data: dataPayload,
  })
  applyResponseMeta(response, [
      ["session", sessionMs],
      ["base", baseQueryMs],
      ["round", roundQueryMs],
      ["stats", statsQueryMs],
      ["total", performance.now() - startedAt],
    ])
  return response
  } catch (error) {
    rejectInFlight?.(error)
    const response = NextResponse.json(
      { ok: false, message: "Erro ao carregar dashboard." },
      { status: 500 }
    )
    applyResponseMeta(
      response,
      [
        ["session", sessionMs],
        ["total", performance.now() - startedAt],
      ]
    )
    return response
  } finally {
    if (dashboardInFlight.get(inFlightKey) === inFlightPromise) {
      dashboardInFlight.delete(inFlightKey)
    }
  }
}
