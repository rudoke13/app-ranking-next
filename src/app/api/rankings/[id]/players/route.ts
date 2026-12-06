import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import {
  formatMonthYearPt,
  monthKeyFromValue,
} from "@/lib/date"
import {
  resolveChallengeWindows,
  noRoundWindowState,
  toWindowState,
} from "@/lib/domain/challenges"
import { appMonthOf } from "@/lib/app-month"
import { showsBluePoint } from "@/lib/domain/challenge-eligibility"
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import { CATEGORY_RULES_SELECT, categoryAccessFrom, categoryChallengeRange } from "@/lib/domain/category-rules"
import { db } from "@/lib/db"
import { canManageRanking } from "@/lib/domain/collaborator-access"
import { isMonthSaved } from "@/lib/domain/round-actions"
import { ensureRoundsOpened } from "@/lib/domain/round-auto-open"
import { roundLabelsFor, roundStateFor } from "@/lib/domain/round-lifecycle"
import { roundAutoWalkoverIds } from "@/lib/domain/auto-walkover"
import {
  bluePointUsersOfMonth,
  estimatedSourceMonth,
  listPastMonths,
  pastMonthRows,
  rankingMonthView,
} from "@/lib/domain/ranking-past-months"
import {
  resolveChallengeWinner,
} from "@/lib/challenges/result"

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

const monthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/)
  .optional()

const monthLabel = (value: Date) => formatMonthYearPt(monthValueUtc(value))

const monthValueUtc = (value: Date) => {
  const year = value.getUTCFullYear()
  const month = String(value.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

const PLAYED_MONTHS_CACHE_TTL_MS = 0
const PLAYERS_RESPONSE_CACHE_TTL_MS = 0
const MAX_PLAYERS_RESPONSE_CACHE_ENTRIES = 300
const MAX_PLAYED_MONTHS_CACHE_ENTRIES = 200

type PlayedMonthRow = { month_start: Date }
type RoundMonthRow = { reference_month: Date }
type PlayedMonthsCacheEntry = {
  rows: PlayedMonthRow[]
  cachedAt: number
}

const playedMonthsCache = new Map<number, PlayedMonthsCacheEntry>()
type PlayersResponsePayload = {
  ok: true
  data: unknown
}
type PlayersResponseCacheEntry = {
  payload: PlayersResponsePayload
  cachedAt: number
}
const playersResponseCache = new Map<string, PlayersResponseCacheEntry>()
const playersResponseInFlight = new Map<
  string,
  Promise<PlayersResponsePayload | NextResponse>
>()

const readPlayersResponseCache = (cacheKey: string) => {
  if (PLAYERS_RESPONSE_CACHE_TTL_MS <= 0) return null
  const cached = playersResponseCache.get(cacheKey)
  if (!cached) return null
  if (Date.now() - cached.cachedAt > PLAYERS_RESPONSE_CACHE_TTL_MS) {
    playersResponseCache.delete(cacheKey)
    return null
  }
  return cached.payload
}

const writePlayersResponseCache = (
  cacheKey: string,
  payload: PlayersResponsePayload
) => {
  if (PLAYERS_RESPONSE_CACHE_TTL_MS <= 0) return
  if (playersResponseCache.size >= MAX_PLAYERS_RESPONSE_CACHE_ENTRIES) {
    const oldestKey = playersResponseCache.keys().next().value
    if (oldestKey) {
      playersResponseCache.delete(oldestKey)
    }
  }
  playersResponseCache.set(cacheKey, {
    payload,
    cachedAt: Date.now(),
  })
}

// Meses com jogo com resultado: o mês da rodada de cada jogo (spec 2026-12-04, R2).
const queryPlayedMonths = (rankingId: number) =>
  db.$queryRaw<PlayedMonthRow[]>`
      SELECT DISTINCT r.reference_month AS month_start
      FROM challenges c
      JOIN rounds r ON r.id = c.round_id
      WHERE c.ranking_id = ${rankingId}
        AND (
          c.status = 'completed'
          OR c.winner IS NOT NULL
          OR c.played_at IS NOT NULL
          OR c.challenger_games IS NOT NULL
          OR c.challenged_games IS NOT NULL
          OR c.challenger_walkover = true
          OR c.challenged_walkover = true
        )
      ORDER BY month_start DESC
      LIMIT 24
    `

const getPlayedMonths = async (rankingId: number) => {
  if (PLAYED_MONTHS_CACHE_TTL_MS <= 0) {
    return queryPlayedMonths(rankingId)
  }
  const cached = playedMonthsCache.get(rankingId)
  const now = Date.now()
  if (cached && now - cached.cachedAt <= PLAYED_MONTHS_CACHE_TTL_MS) {
    return cached.rows
  }

  const rows = await queryPlayedMonths(rankingId)

  playedMonthsCache.set(rankingId, {
    rows,
    cachedAt: now,
  })
  if (playedMonthsCache.size > MAX_PLAYED_MONTHS_CACHE_ENTRIES) {
    const oldestKey = playedMonthsCache.keys().next().value
    if (oldestKey !== undefined) {
      playedMonthsCache.delete(oldestKey)
    }
  }
  return rows
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromCookies()
  if (!session) {
    return jsonResponse(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  const { id } = await params
  const rankingId = Number(id)
  if (!Number.isFinite(rankingId)) {
    return jsonResponse(
      { ok: false, message: "Ranking inválido." },
      { status: 400 }
    )
  }

  const { searchParams } = new URL(request.url)
  const monthParam = monthSchema.safeParse(searchParams.get("month") || undefined)
  if (!monthParam.success) {
    return jsonResponse(
      { ok: false, message: "Mês inválido." },
      { status: 400 }
    )
  }
  const forceFresh =
    searchParams.get("fresh") === "1" ||
    searchParams.get("fresh") === "true" ||
    searchParams.get("fresh") === "yes"
  const compactMode =
    searchParams.get("compact") === "1" ||
    searchParams.get("compact") === "true" ||
    searchParams.get("compact") === "yes"
  const responseCacheKey = `${session.role}:${session.userId}:${rankingId}:${monthParam.data ?? "open"}:${compactMode ? "compact" : "full"}`
  const inFlightKey = forceFresh ? `${responseCacheKey}:fresh` : responseCacheKey

  if (forceFresh) {
    playersResponseCache.delete(responseCacheKey)
  } else {
    const cached = readPlayersResponseCache(responseCacheKey)
    if (cached) {
      return jsonResponse(cached)
    }
  }
  const pendingCached = playersResponseInFlight.get(inFlightKey)
  if (pendingCached) {
    const payload = await pendingCached
    if (payload instanceof NextResponse) {
      return payload
    }
    return jsonResponse(payload)
  }

  const pending = (async (): Promise<PlayersResponsePayload | NextResponse> => {
  const now = new Date()
  const userId = Number(session.userId)
  const isAdmin = session.role === "admin"
  const isRestrictedToMembership =
    session.role === "player" || session.role === "member"

  const [ranking, userMembership] = await Promise.all([
    db.rankings.findUnique({
      where: { id: rankingId },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        is_active: true,
        only_for_enrolled_players: true,
        ...CATEGORY_RULES_SELECT,
      },
    }),
    Number.isFinite(userId)
      ? db.ranking_memberships.findUnique({
          where: {
            ranking_id_user_id: {
              ranking_id: rankingId,
              user_id: userId,
            },
          },
          select: { id: true },
        })
      : Promise.resolve(null),
  ])

  if (!ranking || (!ranking.is_active && !isAdmin)) {
    return jsonResponse(
      { ok: false, message: "Ranking não encontrado." },
      { status: 404 }
    )
  }

  if (
    isRestrictedToMembership &&
    ranking.only_for_enrolled_players &&
    !userMembership
  ) {
    return jsonResponse(
      { ok: false, message: "Categoria disponível apenas para inscritos." },
      { status: 403 }
    )
  }

  if (compactMode) {
    const memberships = await db.ranking_memberships.findMany({
      where: { ranking_id: rankingId },
      select: {
        id: true,
        user_id: true,
        position: true,
        is_suspended: true,
        users: {
          select: {
            first_name: true,
            last_name: true,
            nickname: true,
          },
        },
      },
      orderBy: [{ is_suspended: "asc" }, { position: "asc" }, { user_id: "asc" }],
    })

    const activePlayers = memberships
      .filter((membership) => !membership.is_suspended)
      .map((membership) => ({
        userId: membership.user_id,
        position: membership.position ?? 0,
        firstName: membership.users.first_name ?? "",
        lastName: membership.users.last_name ?? "",
        nickname: membership.users.nickname ?? null,
        isSuspended: false,
      }))

    const suspended = memberships
      .filter((membership) => membership.is_suspended)
      .map((membership) => ({
        userId: membership.user_id,
        position: membership.position ?? 0,
        firstName: membership.users.first_name ?? "",
        lastName: membership.users.last_name ?? "",
        nickname: membership.users.nickname ?? null,
        isSuspended: true,
      }))

    const compactResponse: PlayersResponsePayload = {
      ok: true,
      data: {
        players: activePlayers,
        suspended,
      },
    }

    writePlayersResponseCache(responseCacheKey, compactResponse)
    return compactResponse
  }

  // Abre a programada cuja data chegou antes de ler a rodada (R5).
  await ensureRoundsOpened()
  const [openRankingRound, openGlobalRound, canManage] = await Promise.all([
    db.rounds.findFirst({
      where: {
        status: "open",
        ranking_id: rankingId,
      },
      select: {
        id: true,
        reference_month: true,
        round_opens_at: true,
        matches_deadline: true,
        blue_point_opens_at: true,
        blue_point_closes_at: true,
        open_challenges_at: true,
        open_challenges_end_at: true,
      },
      orderBy: [{ reference_month: "desc" }, { id: "desc" }],
    }),
    db.rounds.findFirst({
      where: {
        status: "open",
        ranking_id: null,
      },
      select: {
        id: true,
        reference_month: true,
        round_opens_at: true,
        matches_deadline: true,
        blue_point_opens_at: true,
        blue_point_closes_at: true,
        open_challenges_at: true,
        open_challenges_end_at: true,
      },
      orderBy: [{ reference_month: "desc" }, { id: "desc" }],
    }),
    canManageRanking(session, rankingId),
  ])

  const openRound = openRankingRound ?? openGlobalRound ?? null

  const openMonthValue = openRound
    ? monthValueUtc(openRound.reference_month)
    : null

  // "live" = agora: a rodada aberta ou, sem ela, as posições de hoje (R9).
  const monthView = rankingMonthView({
    openMonth: openMonthValue,
    calendarMonth: appMonthOf(now),
    requested: monthParam.data ?? null,
  })
  const requestedMonthValue = monthView.requested
  const liveMonthValue = monthView.live

  const monthStart = monthKeyFromValue(requestedMonthValue)
  if (Number.isNaN(monthStart.getTime())) {
    return jsonResponse(
      { ok: false, message: "Mês inválido." },
      { status: 400 }
    )
  }
  const monthKey = monthKeyFromValue(requestedMonthValue)
  if (Number.isNaN(monthKey.getTime())) {
    return jsonResponse(
      { ok: false, message: "Mês inválido." },
      { status: 400 }
    )
  }
  const nextMonth = new Date(monthStart)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  const shouldUseSnapshot = monthView.isPast
  const challengeWindowPromise = resolveChallengeWindows(rankingId, now, {
    openRankingRound,
    openGlobalRound,
  })
  const shouldLoadMonthHistory = canManage

  const [
    memberships,
    roundMonths,
    playedMonths,
    snapshotRows,
    challengeWindow,
    monthSaved,
    snapshotMonthRows,
  ] = await Promise.all([
    db.ranking_memberships.findMany({
      where: { ranking_id: rankingId },
      select: {
        id: true,
        user_id: true,
        position: true,
        is_blue_point: true,
        is_access_challenge: true,
        is_suspended: true,
        users: {
          select: {
            first_name: true,
            last_name: true,
            nickname: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { position: "asc" },
    }),
    shouldLoadMonthHistory
      ? db.rounds.findMany({
          where: {
            status: { not: "draft" },
            OR: [{ ranking_id: rankingId }, { ranking_id: null }],
          },
          distinct: ["reference_month"],
          select: { reference_month: true },
          orderBy: { reference_month: "desc" },
          take: 12,
        })
      : Promise.resolve([] as RoundMonthRow[]),
    shouldLoadMonthHistory
      ? getPlayedMonths(rankingId)
      : Promise.resolve([] as PlayedMonthRow[]),
    shouldUseSnapshot
      ? db.ranking_snapshots.findMany({
          where: {
            ranking_id: rankingId,
            round_month: monthKey,
            snapshot_type: { in: ["end", "start"] },
          },
          select: { user_id: true, position: true, snapshot_type: true },
          orderBy: { position: "asc" },
        })
      : Promise.resolve([]),
    challengeWindowPromise,
    // Mês salvo = já tem a foto de fim (fluxo Atualizar → Salvar → Fechar mês).
    isMonthSaved(rankingId, monthStart),
    // Meses com foto de início e de fim (item 2.3: meses anteriores).
    db.ranking_snapshots.groupBy({
      by: ["round_month", "snapshot_type"],
      where: { ranking_id: rankingId, snapshot_type: { in: ["start", "end"] } },
    }),
  ])

  // Item 2.3: mês passado é só consulta, com as posições do fechamento.
  const isPastMonth = monthView.isPast
  const endMonthValues = snapshotMonthRows
    .filter((row) => row.snapshot_type === "end")
    .map((row) => monthValueUtc(row.round_month))
  const startMonthValues = snapshotMonthRows
    .filter((row) => row.snapshot_type === "start")
    .map((row) => monthValueUtc(row.round_month))
  const pastMonthOptions = listPastMonths({
    endMonths: endMonthValues,
    startMonths: startMonthValues,
    openMonth: liveMonthValue,
  })
  // Sem foto de fim (set a nov/2025): início do próximo mês com foto de início.
  const estimatedFrom =
    isPastMonth && !endMonthValues.includes(requestedMonthValue)
      ? estimatedSourceMonth(requestedMonthValue, startMonthValues)
      : null
  const [estimatedRows, pastBlueRows] = await Promise.all([
    estimatedFrom
      ? db.ranking_snapshots.findMany({
          where: {
            ranking_id: rankingId,
            round_month: monthKeyFromValue(estimatedFrom),
            snapshot_type: "start",
          },
          select: { user_id: true, position: true },
          orderBy: { position: "asc" },
        })
      : Promise.resolve([] as Array<{ user_id: number; position: number }>),
    isPastMonth
      ? db.blue_point_history.findMany({
          where: { ranking_id: rankingId, month_key: monthKey },
          select: { user_id: true, month_key: true },
        })
      : Promise.resolve([] as Array<{ user_id: number; month_key: Date }>),
  ])
  const pastBlueUsers = bluePointUsersOfMonth(pastBlueRows, requestedMonthValue)

  // Sem rodada aberta não há janela (spec 2026-12-04, R9).
  const bluePhaseEnd = challengeWindow ? challengeWindow.blueEnd ?? challengeWindow.openStart : null
  const isBluePhaseOpen = bluePhaseEnd !== null && now < bluePhaseEnd
  const blueChallengeStatuses: Array<"scheduled" | "accepted" | "completed"> = [
    "scheduled",
    "accepted",
    "completed",
  ]
  const blueCandidateUserIds = memberships
    .filter((membership) => membership.is_blue_point)
    .map((membership) => membership.user_id)
  // Usou o ponto azul = desafiou nesta rodada durante a janela azul (como o POST).
  const blueChallengesInWindow = openRound && challengeWindow && bluePhaseEnd && blueCandidateUserIds.length
    ? await db.challenges.findMany({
        where: {
          ranking_id: rankingId,
          challenger_id: { in: blueCandidateUserIds },
          status: { in: blueChallengeStatuses },
          round_id: openRound.id,
          created_at: { gte: challengeWindow.blueStart, lt: bluePhaseEnd },
        },
        select: { challenger_id: true },
        distinct: ["challenger_id"],
      })
    : []
  const blueUsersWhoUsedWindow = new Set<number>(
    blueChallengesInWindow.map((row) => row.challenger_id)
  )
  const hasEffectiveBluePoint = (membership: {
    is_blue_point: boolean | null
    user_id: number
  } | null) => {
    if (!membership) return false
    return showsBluePoint({
      hasBluePoint: Boolean(membership.is_blue_point),
      roundOpen: Boolean(openRound),
      bluePhaseOpen: isBluePhaseOpen,
      usedBlueWindow: blueUsersWhoUsedWindow.has(membership.user_id),
    })
  }

  const summaryTargetUserIdList = memberships
    .filter((membership) => !membership.is_suspended)
    .map((membership) => membership.user_id)
  const challengesTake = Math.min(
    Math.max(summaryTargetUserIdList.length * 2, 80),
    280
  )

  const challenges = summaryTargetUserIdList.length
    ? await db.challenges.findMany({
        where: {
          ranking_id: rankingId,
          status: { in: ["completed", "scheduled", "accepted"] },
          // Limites do mês à meia-noite de Brasília (03/12/2026).
          ...challengesInPeriod(monthStart, nextMonth),
          OR: [
            { challenger_id: { in: summaryTargetUserIdList } },
            { challenged_id: { in: summaryTargetUserIdList } },
          ],
        },
        select: {
          id: true,
          challenger_id: true,
          challenged_id: true,
          status: true,
          winner: true,
          challenger_games: true,
          challenged_games: true,
          challenger_walkover: true,
          challenged_walkover: true,
          played_at: true,
          scheduled_for: true,
        },
        orderBy: [
          { scheduled_for: "desc" },
          { played_at: "desc" },
          { id: "desc" },
        ],
        take: challengesTake,
      })
    : []

  const viewerMembership =
    Number.isFinite(userId)
      ? memberships.find((membership) => membership.user_id === userId) ?? null
      : null
  const viewerHasEffectiveBluePoint = hasEffectiveBluePoint(viewerMembership)
  let viewerBlueCanChallengeInOpen = false

  if (viewerMembership?.is_blue_point && !isBluePhaseOpen) {
    viewerBlueCanChallengeInOpen = !blueUsersWhoUsedWindow.has(userId)
  }

  let snapshotPositions: Map<number, number> | null = null
  if (estimatedRows.length) {
    snapshotPositions = new Map(estimatedRows.map((row) => [row.user_id, row.position]))
  } else if (shouldUseSnapshot && snapshotRows.length) {
    const endRows = snapshotRows.filter((row) => row.snapshot_type === "end")
    const baseRows =
      endRows.length > 0
        ? endRows
        : snapshotRows.filter((row) => row.snapshot_type === "start")
    if (baseRows.length) {
      snapshotPositions = new Map(
        baseRows
          .slice()
          .sort((a, b) => a.position - b.position)
          .map((row) => [row.user_id, row.position])
      )
    }
  }

  // Seta do mês passado: posição de início → posição do fechamento.
  const monthChangeByUser = new Map(
    isPastMonth && snapshotPositions
      ? pastMonthRows({
          start: new Map(
            snapshotRows
              .filter((row) => row.snapshot_type === "start")
              .map((row) => [row.user_id, row.position])
          ),
          end: snapshotPositions,
        }).map((row) => [
          row.userId,
          { startPosition: row.startPosition, delta: row.delta, isNew: row.isNew },
        ])
      : []
  )

  const months = (() => {
    if (!canManage) {
      // Item 2.3: o jogador escolhe o mês atual ou um mês anterior.
      return Array.from(
        new Set([
          liveMonthValue,
          ...pastMonthOptions.map((option) => option.value),
        ])
      )
    }
    const monthSet = new Set<string>()
    roundMonths.forEach((row) => {
      monthSet.add(monthValueUtc(row.reference_month))
    })
    playedMonths.forEach((row) => {
      monthSet.add(monthValueUtc(row.month_start))
    })
    monthSet.add(requestedMonthValue)
    monthSet.add(liveMonthValue)
    const maxMonthValue = liveMonthValue
    return Array.from(monthSet)
      .filter((value) => value <= maxMonthValue)
      .sort((a, b) => b.localeCompare(a))
  })()

  const membershipUserIds = new Set(summaryTargetUserIdList)

  const summaries = new Map<
    number,
    {
      status: string
      result: "win" | "loss" | "pending"
    }
  >()
  let viewerChallengeTargetId: number | null = null

  if (Number.isFinite(userId)) {
    const viewerCreatedChallenge = challenges.find(
      (row) => row.challenger_id === userId
    )
    viewerChallengeTargetId = viewerCreatedChallenge?.challenged_id ?? null
  }

  for (const row of challenges) {
    // Para o resumo visual da lista, so consideramos resultado (vitoria/derrota)
    // quando o desafio esta efetivamente concluido no banco.
    // Isso evita mostrar resultado por dados legados (winner placar em desafio nao concluido).
    const isCompleted = row.status === "completed"
    const status = isCompleted ? "completed" : row.status
    const winner = isCompleted
      ? resolveChallengeWinner({
          winner: row.winner,
          challenger_games: row.challenger_games,
          challenged_games: row.challenged_games,
          challenger_walkover: row.challenger_walkover,
          challenged_walkover: row.challenged_walkover,
        })
      : null

    const challengerId = row.challenger_id
    const challengedId = row.challenged_id

    if (membershipUserIds.has(challengerId) && !summaries.has(challengerId)) {
      summaries.set(challengerId, {
        status,
        result:
          status === "completed"
            ? winner === "challenger"
              ? "win"
              : winner === "challenged"
              ? "loss"
              : "pending"
            : "pending",
      })
    }

    if (membershipUserIds.has(challengedId) && !summaries.has(challengedId)) {
      summaries.set(challengedId, {
        status,
        result:
          status === "completed"
            ? winner === "challenged"
              ? "win"
              : winner === "challenger"
              ? "loss"
              : "pending"
            : "pending",
      })
    }

    if (summaries.size >= membershipUserIds.size) {
      break
    }
  }

  const activePlayers = [] as Array<Record<string, unknown>>
  const suspendedPlayers = [] as Array<Record<string, unknown>>

  const membershipByUser = new Map(
    memberships.map((membership) => [membership.user_id, membership])
  )

  if (snapshotPositions && snapshotPositions.size > 0) {
    const snapshotEntries = Array.from(snapshotPositions.entries()).sort(
      (a, b) => a[1] - b[1]
    )
    const missingUserIds = snapshotEntries
      .map(([userId]) => userId)
      .filter((userId) => !membershipByUser.has(userId))

    const missingUsers = missingUserIds.length
      ? await db.users.findMany({
          where: { id: { in: missingUserIds } },
          select: {
            id: true,
            first_name: true,
            last_name: true,
            nickname: true,
            avatarUrl: true,
          },
        })
      : []

    const missingUsersById = new Map(
      missingUsers.map((user) => [user.id, user])
    )

    snapshotEntries.forEach(([userId, position]) => {
      const membership = membershipByUser.get(userId)
      const user = membership?.users ?? missingUsersById.get(userId)
      if (!user) return
      activePlayers.push({
        membershipId: membership?.id ?? 0,
        userId,
        position,
        firstName: user.first_name,
        lastName: user.last_name,
        nickname: user.nickname ?? null,
        avatarUrl: user.avatarUrl ?? null,
        // Mês passado: o ponto azul daquele mês; o acesso de hoje não vale lá.
        isBluePoint: isPastMonth
          ? pastBlueUsers.has(userId)
          : hasEffectiveBluePoint(membership ?? null),
        isAccessChallenge: isPastMonth ? false : Boolean(membership?.is_access_challenge),
        isSuspended: false,
        summary: summaries.get(userId) ?? null,
        monthChange: monthChangeByUser.get(userId) ?? null,
      })
    })
  } else {
    for (const membership of memberships) {
      const user = membership.users
      const snapshotPosition = snapshotPositions?.get(membership.user_id)
      const resolvedPosition =
        snapshotPosition ?? membership.position ?? 0
      const payload = {
        membershipId: membership.id,
        userId: membership.user_id,
        position: resolvedPosition,
        firstName: user.first_name,
        lastName: user.last_name,
        nickname: user.nickname,
        avatarUrl: user.avatarUrl ?? null,
        isBluePoint: isPastMonth
          ? pastBlueUsers.has(membership.user_id)
          : hasEffectiveBluePoint(membership),
        isAccessChallenge: isPastMonth ? false : Boolean(membership.is_access_challenge),
        isSuspended: Boolean(membership.is_suspended),
        summary: summaries.get(membership.user_id) ?? null,
        monthChange: null,
      }

      if (membership.is_suspended) {
        suspendedPlayers.push(payload)
      } else {
        activePlayers.push(payload)
      }
    }
  }

  const sortByPosition = (
    a: Record<string, unknown>,
    b: Record<string, unknown>
  ) => {
    const posA =
      typeof a.position === "number" && a.position > 0
        ? a.position
        : Number.MAX_SAFE_INTEGER
    const posB =
      typeof b.position === "number" && b.position > 0
        ? b.position
        : Number.MAX_SAFE_INTEGER
    if (posA !== posB) return posA - posB
    const idA = typeof a.userId === "number" ? a.userId : 0
    const idB = typeof b.userId === "number" ? b.userId : 0
    return idA - idB
  }

  activePlayers.sort(sortByPosition)
  suspendedPlayers.sort(sortByPosition)

  const baseAccessThreshold = categoryAccessFrom(ranking)
  const accessThreshold = baseAccessThreshold
    ? Math.min(baseAccessThreshold, memberships.length)
    : null
  const windowState = challengeWindow ? toWindowState(challengeWindow, now) : null
  const canManageAll = session.role === "admin"

  const responseBody: PlayersResponsePayload = {
    ok: true,
    data: {
      serverNow: now.toISOString(),
      viewerId: Number(session.userId),
      viewerChallengeTargetId,
      canManage,
      canManageAll,
      ranking: {
        id: ranking.id,
        name: ranking.name,
        slug: ranking.slug,
        description: ranking.description,
      },
      month: {
        value: requestedMonthValue,
        label: monthLabel(monthStart),
        saved: monthSaved,
        // W.O. automáticos da rodada salva (texto do Restaurar, 6.9): só a equipe.
        autoWalkovers:
          canManage && monthSaved
            ? (await roundAutoWalkoverIds(db, rankingId, monthStart, nextMonth)).length
            : 0,
        isPast: isPastMonth,
        estimated: estimatedRows.length > 0,
      },
      currentMonth: liveMonthValue,
      // Rodada aberta e próxima programada (painel do admin) e o nome de cada
      // mês de rodada ("1ª rodada de 2027 · fevereiro").
      roundState: await roundStateFor(ranking.id, now),
      roundLabels: Object.fromEntries(await roundLabelsFor(ranking.id)),
      months,
      estimatedMonths: pastMonthOptions
        .filter((option) => option.estimated)
        .map((option) => option.value),
      accessThreshold,
      maxPositionsUp: categoryChallengeRange(ranking),
      challengeWindow: windowState
        ? {
            phase: windowState.phase,
            canChallenge: windowState.canChallenge,
            requiresBlue: windowState.requiresBlue,
            requiresRegular: windowState.requiresRegular,
            viewerBlueCanChallengeInOpen:
              viewerHasEffectiveBluePoint && viewerBlueCanChallengeInOpen,
            message: windowState.message,
            unlockAt: windowState.unlockAt?.toISOString() ?? null,
            roundStart: windowState.roundStart.toISOString(),
            blueStart: windowState.blueStart.toISOString(),
            blueEnd: windowState.blueEnd?.toISOString() ?? null,
            openStart: windowState.openStart.toISOString(),
            openEnd: windowState.openEnd?.toISOString() ?? null,
            roundEnd: windowState.roundEnd?.toISOString() ?? null,
          }
        : { ...noRoundWindowState(), viewerBlueCanChallengeInOpen: false },
      players: activePlayers,
      suspended: suspendedPlayers,
    },
  }

  writePlayersResponseCache(responseCacheKey, responseBody)
  return responseBody
  })()

  playersResponseInFlight.set(inFlightKey, pending)
  const payload = await pending.finally(() => {
    if (playersResponseInFlight.get(inFlightKey) === pending) {
      playersResponseInFlight.delete(inFlightKey)
    }
  })

  if (payload instanceof NextResponse) {
    return payload
  }
  return jsonResponse(payload)
}
