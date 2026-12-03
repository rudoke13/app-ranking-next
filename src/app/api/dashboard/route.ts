import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import {
  resolveChallengeResultForUser,
  resolveChallengeStatus,
  resolveChallengeWinner,
} from "@/lib/challenges/result"
import { dashboardMonthRange, openRoundQuery } from "@/lib/domain/dashboard-round"
import { isDateToBeAgreed } from "@/lib/domain/challenge-schedule"
import { loadCategorySummaries } from "@/lib/domain/dashboard-categories-loader"
import { db } from "@/lib/db"
import { rankingUpdatedAtQuery } from "@/lib/domain/ranking-updated-at"
import {
  lastMonthChangeFromRow,
  type LastMonthChange,
  type LastMonthChangeRow,
} from "@/lib/ui/position-change-label"

const formatName = (first?: string | null, last?: string | null, nickname?: string | null) => {
  const full = `${first ?? ""} ${last ?? ""}`.trim()
  if (nickname && nickname.trim()) {
    return full ? `${full} "${nickname.trim()}"` : nickname.trim()
  }
  return full || "Jogador"
}

const toCount = (value: unknown) => {
  if (typeof value === "number") return value
  if (typeof value === "bigint") return Number(value)
  if (typeof value === "string") {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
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
  const cacheKey = `${session.role}:${userId}`
  const searchParams = new URL(request.url).searchParams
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
  const openGlobalRoundPromise = db.rounds.findFirst(openRoundQuery(null))

  const baseQueryStartedAt = performance.now()
  const membershipPromise = db.ranking_memberships.findFirst({
    where: { user_id: userId },
    select: {
      ranking_id: true,
      position: true,
      rankings: {
        select: { id: true, name: true, slug: true },
      },
    },
    orderBy: { ranking_id: "asc" },
  })

  const receivedChallengesPromise = db.challenges.findMany({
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
  })

  const myChallengesPromise = db.challenges.findMany({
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
  })

  const recentResultsPromise = db.challenges.findMany({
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
  })

  const membership = await membershipPromise
  // Item 1.1: sem categoria (o admin), uma linha por categoria.
  const categoriesPromise = membership
    ? Promise.resolve(null)
    : loadCategorySummaries(now)

  const roundQueryStartedAt = performance.now()
  const openRankingRoundPromise = membership
    ? db.rounds.findFirst(openRoundQuery(membership.ranking_id))
    : Promise.resolve(null)
  const [openRankingRound, openGlobalRound] = await Promise.all([
    openRankingRoundPromise,
    openGlobalRoundPromise,
  ])
  const currentRound = openRankingRound ?? openGlobalRound ?? null
  // Números do mês = mês da rodada aberta (sem rodada aberta, o do calendário).
  const { start: monthStart, end: nextMonth } = dashboardMonthRange(
    currentRound?.reference_month ?? null,
    now
  )

  type DashboardStatsRow = {
    active_players: unknown
    blue_points: unknown
    challenge_month_count: unknown
    pending_month_count: unknown
    my_pending_month_count: unknown
  }

  const statsQueryStartedAt = performance.now()
  const statsPromise = membership
    ? Promise.all([
        db.$queryRaw<DashboardStatsRow[]>`
          SELECT
            (
              SELECT COUNT(*)
              FROM ranking_memberships rm
              WHERE rm.ranking_id = ${membership.ranking_id}
                AND rm.is_suspended = false
            ) AS active_players,
            (
              SELECT COUNT(*)
              FROM ranking_memberships rm
              WHERE rm.ranking_id = ${membership.ranking_id}
                AND rm.is_blue_point = true
                AND rm.is_suspended = false
            ) AS blue_points,
            (
              SELECT COUNT(*)
              FROM challenges c
              WHERE c.ranking_id = ${membership.ranking_id}
                AND c.scheduled_for >= ${monthStart}
                AND c.scheduled_for < ${nextMonth}
                AND c.status <> 'cancelled'
            ) AS challenge_month_count,
            (
              SELECT COUNT(*)
              FROM challenges c
              WHERE c.ranking_id = ${membership.ranking_id}
                AND c.scheduled_for >= ${monthStart}
                AND c.scheduled_for < ${nextMonth}
                AND c.status IN ('scheduled', 'accepted')
            ) AS pending_month_count,
            (
              SELECT COUNT(*)
              FROM challenges c
              WHERE c.ranking_id = ${membership.ranking_id}
                AND c.scheduled_for >= ${monthStart}
                AND c.scheduled_for < ${nextMonth}
                AND c.status IN ('scheduled', 'accepted')
                AND (c.challenger_id = ${userId} OR c.challenged_id = ${userId})
            ) AS my_pending_month_count
        `,
        db.ranking_memberships.findMany({
          where: {
            ranking_id: membership.ranking_id,
            is_suspended: true,
          },
          select: {
            user_id: true,
            license_position: true,
            position: true,
            users: {
              select: {
                first_name: true,
                last_name: true,
                nickname: true,
                avatarUrl: true,
              },
            },
          },
          orderBy: [{ license_position: "asc" }, { position: "asc" }],
        }),
        db.ranking_snapshots.aggregate(
          rankingUpdatedAtQuery(membership.ranking_id)
        ),
        // Item 4: início e fim do jogador no último mês salvo da categoria.
        db.$queryRaw<LastMonthChangeRow[]>`
          WITH last AS (
            SELECT MAX(round_month) AS month_key
            FROM ranking_snapshots
            WHERE ranking_id = ${membership.ranking_id}
              AND snapshot_type = 'end'
          )
          SELECT
            to_char(last.month_key, 'YYYY-MM') AS month,
            EXISTS (
              SELECT 1
              FROM ranking_snapshots st
              WHERE st.ranking_id = ${membership.ranking_id}
                AND st.round_month = last.month_key
                AND st.snapshot_type = 'start'
            ) AS has_start,
            s.position AS start_position,
            e.position AS end_position
          FROM last
          LEFT JOIN ranking_snapshots e
            ON e.ranking_id = ${membership.ranking_id}
            AND e.round_month = last.month_key
            AND e.snapshot_type = 'end'
            AND e.user_id = ${userId}
          LEFT JOIN ranking_snapshots s
            ON s.ranking_id = ${membership.ranking_id}
            AND s.round_month = last.month_key
            AND s.snapshot_type = 'start'
            AND s.user_id = ${userId}
        `,
      ])
    : Promise.resolve(null)

  const [receivedChallengesRaw, myChallenges, recentResultsRaw, statsPayload] =
    await Promise.all([
      receivedChallengesPromise,
      myChallengesPromise,
      recentResultsPromise,
      statsPromise,
    ])
  const baseQueryMs = performance.now() - baseQueryStartedAt
  const roundQueryMs = performance.now() - roundQueryStartedAt

  let activePlayers = 0
  let bluePoints = 0
  let challengeMonthCount = 0
  let pendingMonthCount = 0
  let myPendingMonthCount = 0
  let rankingUpdatedAt: Date | null = null
  let lastMonthChange: LastMonthChange | null = null
  let suspendedMembers: Array<{
    user_id: number
    license_position: number | null
    position: number | null
    users: {
      first_name: string
      last_name: string
      nickname: string | null
      avatarUrl: string | null
    }
  }> = []
  const statsQueryMs = membership ? performance.now() - statsQueryStartedAt : 0

  if (membership && statsPayload) {
    const [statsRows, suspendedRows, lastSnapshot, lastChangeRows] = statsPayload
    rankingUpdatedAt = lastSnapshot._max.created_at ?? null
    lastMonthChange = lastMonthChangeFromRow(lastChangeRows[0])
    const stats = statsRows[0]

    activePlayers = toCount(stats?.active_players)
    bluePoints = toCount(stats?.blue_points)
    challengeMonthCount = toCount(stats?.challenge_month_count)
    pendingMonthCount = toCount(stats?.pending_month_count)
    myPendingMonthCount = toCount(stats?.my_pending_month_count)
    suspendedMembers = suspendedRows
  }

  const licensePlayers = suspendedMembers.filter(
    (membership) => membership.license_position !== null
  )
  const inactivePlayers = suspendedMembers.filter(
    (membership) => membership.license_position === null
  )

  const receivedChallenges = receivedChallengesRaw

  const recentResults = recentResultsRaw
  const categories = await categoriesPromise

  const dataPayload = {
    viewerId: userId,
    isAdmin,
    categories,
    defaultRanking: membership
      ? {
          id: membership.rankings.id,
          name: membership.rankings.name,
          slug: membership.rankings.slug,
          position: membership.position ?? null,
        }
      : null,
    round: currentRound
      ? {
          id: currentRound.id,
          title: currentRound.title,
          referenceMonth: currentRound.reference_month.toISOString(),
          rankingName: membership?.rankings.name ?? "Geral",
          bluePointOpensAt: currentRound.blue_point_opens_at.toISOString(),
          openChallengesAt: currentRound.open_challenges_at.toISOString(),
          matchesDeadline: currentRound.matches_deadline.toISOString(),
          status: currentRound.status,
        }
      : null,
    stats: {
      activePlayers,
      bluePoints,
      challengeMonthCount,
      pendingMonthCount,
      myPendingCount: myPendingMonthCount,
      myPosition: membership?.position ?? null,
      rankingUpdatedAt: rankingUpdatedAt?.toISOString() ?? null,
      lastMonthChange,
    },
    licensePlayers: licensePlayers.map((membership) => ({
      id: membership.user_id,
      name: formatName(
        membership.users.first_name,
        membership.users.last_name,
        membership.users.nickname
      ),
      avatarUrl: membership.users.avatarUrl ?? null,
    })),
    inactivePlayers: inactivePlayers.map((membership) => ({
      id: membership.user_id,
      name: formatName(
        membership.users.first_name,
        membership.users.last_name,
        membership.users.nickname
      ),
      avatarUrl: membership.users.avatarUrl ?? null,
    })),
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
