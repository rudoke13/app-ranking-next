import { appWallTime } from "@/lib/app-month"
import { monthKeyFromDate, monthKeyFromValue } from "@/lib/date"
import { db } from "@/lib/db"
import {
  challengeRoundMonthValue,
  challengeRoundSelect,
  challengesInPeriod,
} from "@/lib/domain/challenge-month"
import {
  BLUE_RECORD_FROM,
  blueDecision,
  blueStreaks,
  noReachableOpponent,
  type BlueRound,
} from "@/lib/domain/blue-point-rule"
import { getAccessThreshold, rankingConfig } from "@/lib/domain/ranking"

const toMonthStart = (value: string) => new Date(`${value}-01T00:00:00`)

const toMonthValueFromDate = (value: Date) => {
  const monthKey = monthKeyFromDate(value)
  if (Number.isNaN(monthKey.getTime())) return ""
  const year = monthKey.getUTCFullYear()
  const month = String(monthKey.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

const formatName = (
  first?: string | null,
  last?: string | null,
  nickname?: string | null
) => {
  const full = `${first ?? ""} ${last ?? ""}`.trim()
  if (nickname && nickname.trim()) {
    return full ? `${full} "${nickname.trim()}"` : nickname.trim()
  }
  return full || "Jogador"
}

const buildPositionMap = (positions: Record<number, number>) => {
  const map = new Map<number, number>()

  for (const [userIdRaw, positionRaw] of Object.entries(positions)) {
    const userId = Number(userIdRaw)
    const position = Number(positionRaw)
    if (!Number.isFinite(userId) || userId <= 0) continue
    if (!Number.isFinite(position) || position <= 0) continue
    map.set(userId, position)
  }

  return map
}

const resolveSnapshotPositions = async (
  rankingId: number,
  monthStart: Date
) => {
  const monthKey = monthKeyFromDate(monthStart)

  const endSnapshot = await db.ranking_snapshots.findMany({
    where: {
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: "end",
    },
    select: {
      user_id: true,
      position: true,
    },
    orderBy: { position: "asc" },
  })

  if (endSnapshot.length) {
    return new Map(endSnapshot.map((row) => [row.user_id, row.position]))
  }

  const startSnapshot = await db.ranking_snapshots.findMany({
    where: {
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: "start",
    },
    select: {
      user_id: true,
      position: true,
    },
    orderBy: { position: "asc" },
  })

  if (startSnapshot.length) {
    return new Map(startSnapshot.map((row) => [row.user_id, row.position]))
  }

  return new Map<number, number>()
}

// Meses de rodada da categoria antes de `monthStart` (ou até ele, com
// inclusive), do mais novo ao mais antigo, os `limit` primeiros.
const resolveRecentReferenceMonthKeys = async (
  rankingId: number,
  monthStart: Date,
  limit: number,
  options: { inclusive?: boolean } = {}
) => {
  const monthKey = monthKeyFromDate(monthStart)
  const bound = options.inclusive ? { lte: monthKey } : { lt: monthKey }

  const [roundRows, snapshotRows] = await Promise.all([
    db.rounds.findMany({
      where: {
        status: { not: "draft" },
        ranking_id: rankingId,
        reference_month: bound,
      },
      select: { reference_month: true },
      orderBy: { reference_month: "desc" },
    }),
    db.ranking_snapshots.findMany({
      where: {
        ranking_id: rankingId,
        round_month: bound,
      },
      select: { round_month: true },
      orderBy: { round_month: "desc" },
    }),
  ])

  const monthKeys = new Set<string>()

  for (const row of roundRows) {
    const monthKey = toMonthValueFromDate(row.reference_month)
    if (monthKey) monthKeys.add(monthKey)
  }

  for (const row of snapshotRows) {
    const monthKey = toMonthValueFromDate(row.round_month)
    if (monthKey) monthKeys.add(monthKey)
  }

  return Array.from(monthKeys)
    .sort((left, right) => right.localeCompare(left))
    .slice(0, limit)
}

export type BluePointReason =
  | "consecutive_challenges"
  | "no_reachable_opponent"
  | "unused_previous_blue_point"
  | null

export type BluePointEvaluationItem = {
  userId: number
  name: string
  avatarUrl: string | null
  position: number
  enabled: boolean
  locked: boolean
  reason: BluePointReason
  challengedConsecutive: boolean
  recentChallengeMonths: string[]
  recentChallengeCount: number
  lastUnusedBluePointMonth: string | null
  challengedCountInMonth: number
  totalMatchesInMonth: number
  hasChallengeInMonth: boolean
  currentBluePoint: boolean
  currentLocked: boolean
  isAccessChallenge: boolean
  isSuspended: boolean
}

export type BluePointEvaluationResult = {
  threshold: number
  recentMonthKeys: string[]
  items: BluePointEvaluationItem[]
}

type MonthRoundWindow = {
  monthKey: string
  blueStart: Date
  blueEnd: Date
}

// Sem rodada gravada: janela do ponto azul no dia 1 às 07:00 de Brasília, por 24 h.
const buildFallbackMonthWindow = (monthKey: string): MonthRoundWindow => {
  const [year, month] = monthKey.split("-").map(Number)
  const blueStart = appWallTime(year, month, 1, 7, 0)
  const blueEnd = new Date(blueStart.getTime() + 24 * 60 * 60 * 1000)

  return {
    monthKey,
    blueStart,
    blueEnd,
  }
}

const resolveMonthRoundWindows = async (
  rankingId: number,
  monthKeys: string[]
) => {
  if (!monthKeys.length) return new Map<string, MonthRoundWindow>()

  const monthDates = monthKeys
    .map((value) => monthKeyFromDate(toMonthStart(value)))
    .filter((value) => !Number.isNaN(value.getTime()))

  const rows = await db.rounds.findMany({
    where: {
      reference_month: { in: monthDates },
      OR: [{ ranking_id: rankingId }, { ranking_id: null }],
    },
    select: {
      ranking_id: true,
      reference_month: true,
      blue_point_opens_at: true,
      blue_point_closes_at: true,
      open_challenges_at: true,
    },
    orderBy: [{ reference_month: "desc" }, { id: "desc" }],
  })

  const windows = new Map<string, MonthRoundWindow>()

  for (const row of rows) {
    const monthKey = toMonthValueFromDate(row.reference_month)
    if (!monthKey) continue

    const existing = windows.get(monthKey)
    const isRankingSpecific = row.ranking_id === rankingId
    if (existing && !isRankingSpecific) continue

    const fallback = buildFallbackMonthWindow(monthKey)
    const blueStart = row.blue_point_opens_at
      ? new Date(row.blue_point_opens_at)
      : fallback.blueStart
    const blueEndSource =
      row.blue_point_closes_at ?? row.open_challenges_at ?? fallback.blueEnd
    const blueEnd = new Date(blueEndSource)

    windows.set(monthKey, {
      monthKey,
      blueStart,
      blueEnd: blueEnd >= blueStart ? blueEnd : blueStart,
    })
  }

  for (const monthKey of monthKeys) {
    if (!windows.has(monthKey)) {
      windows.set(monthKey, buildFallbackMonthWindow(monthKey))
    }
  }

  return windows
}

// Ponto azul para a rodada seguinte à rodada R (spec 2026-12-04-blocos-6-7, A1):
// conta os desafios até R, inclusive. Salvar, Modo edição e Fechar chamam com R
// = a rodada salva; endPositions = lista final de R.
export async function evaluateBluePointAfterRound({
  rankingId,
  roundMonth,
  endPositions,
}: {
  rankingId: number
  roundMonth: Date
  endPositions: Record<number, number>
}): Promise<BluePointEvaluationResult> {
  const threshold = Math.max(1, rankingConfig.bluePointPolicy.consecutiveChallengesThreshold)
  const historyLimit = Math.max(threshold + 4, 8)
  const monthKey = monthKeyFromDate(roundMonth)
  const nextMonthKey = new Date(Date.UTC(monthKey.getUTCFullYear(), monthKey.getUTCMonth() + 1, 1))

  const [members, ranking, startRows, roundGames, rounds] = await Promise.all([
    db.ranking_memberships.findMany({
      where: { ranking_id: rankingId },
      select: {
        user_id: true,
        position: true,
        is_access_challenge: true,
        is_suspended: true,
        is_blue_point: true,
        is_locked: true,
        users: { select: { first_name: true, last_name: true, nickname: true, avatarUrl: true } },
      },
      orderBy: [{ position: "asc" }, { user_id: "asc" }],
    }),
    db.rankings.findUnique({ where: { id: rankingId }, select: { id: true, slug: true } }),
    db.ranking_snapshots.findMany({
      where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "start" },
      select: { user_id: true, position: true },
    }),
    // Jogos da rodada R (pela rodada, não pela data).
    db.challenges.findMany({
      where: {
        ranking_id: rankingId,
        status: { in: ["completed", "scheduled", "accepted"] },
        ...challengesInPeriod(monthKey, nextMonthKey),
      },
      select: { challenger_id: true, challenged_id: true },
    }),
    loadBlueRounds(rankingId, monthKey, historyLimit),
  ])

  if (!ranking) {
    throw new Error("Ranking não encontrado.")
  }

  const finalPositions = buildPositionMap(endPositions)
  const busy = new Set<number>()
  const challengedCountInMonth = new Map<number, number>()
  const totalMatchesInMonth = new Map<number, number>()
  for (const game of roundGames) {
    busy.add(game.challenger_id)
    busy.add(game.challenged_id)
    totalMatchesInMonth.set(game.challenger_id, (totalMatchesInMonth.get(game.challenger_id) ?? 0) + 1)
    totalMatchesInMonth.set(game.challenged_id, (totalMatchesInMonth.get(game.challenged_id) ?? 0) + 1)
    challengedCountInMonth.set(game.challenged_id, (challengedCountInMonth.get(game.challenged_id) ?? 0) + 1)
  }

  // "Sem adversário" na lista do início de R (sem foto de início: ninguém
  // jogou, vale a lista final).
  const startPositions = startRows.length
    ? new Map(startRows.map((row) => [row.user_id, row.position]))
    : finalPositions
  const locked = noReachableOpponent({
    startPositions,
    busy,
    accessUsers: new Set(members.filter((member) => member.is_access_challenge).map((member) => member.user_id)),
    accessFrom: getAccessThreshold(ranking.slug) ?? null,
    maxUp: rankingConfig.maxPositionsUp,
  })

  const streaks = blueStreaks(
    rounds,
    members.map((member) => member.user_id),
    threshold
  )

  const items = members.map((member): BluePointEvaluationItem => {
    const userId = member.user_id
    // De licença: fica com a posição de volta (como antes).
    const position = finalPositions.get(userId) ?? member.position ?? 0
    const streak = streaks.get(userId) ?? { count: 0, months: [], lastUnused: null }
    const challengedConsecutive = streak.count >= threshold
    const isLocked = locked.has(userId)
    const decision = blueDecision({
      finalPosition: position > 0 ? position : null,
      consecutive: challengedConsecutive,
      locked: isLocked,
    })
    const reason: BluePointReason =
      decision.reason ??
      (isLocked
        ? "no_reachable_opponent"
        : challengedConsecutive
        ? "consecutive_challenges"
        : streak.lastUnused
        ? "unused_previous_blue_point"
        : null)
    return {
      userId,
      name: formatName(member.users.first_name, member.users.last_name, member.users.nickname),
      avatarUrl: member.users.avatarUrl ?? null,
      position,
      enabled: decision.enabled,
      locked: decision.enabled && isLocked,
      reason,
      challengedConsecutive,
      recentChallengeMonths: streak.months.slice(-threshold),
      recentChallengeCount: Math.min(streak.count, threshold),
      lastUnusedBluePointMonth: streak.lastUnused,
      challengedCountInMonth: challengedCountInMonth.get(userId) ?? 0,
      totalMatchesInMonth: totalMatchesInMonth.get(userId) ?? 0,
      hasChallengeInMonth: busy.has(userId),
      currentBluePoint: position > 1 ? Boolean(member.is_blue_point) : false,
      currentLocked: position > 1 ? Boolean(member.is_locked) : false,
      isAccessChallenge: Boolean(member.is_access_challenge),
      isSuspended: Boolean(member.is_suspended),
    }
  })

  return {
    threshold,
    recentMonthKeys: rounds
      .map((round) => round.month)
      .reverse()
      .slice(0, threshold),
    items,
  }
}

// As rodadas da categoria até `upTo` (inclusive), da mais antiga à mais nova,
// as últimas `limit`, prontas para a regra (blueStreaks).
export async function loadBlueRounds(rankingId: number, upTo: Date, limit: number): Promise<BlueRound[]> {
  const months = (await resolveRecentReferenceMonthKeys(rankingId, upTo, limit, { inclusive: true })).sort(
    (left, right) => left.localeCompare(right)
  )
  if (!months.length) return []

  const oldest = monthKeyFromValue(months[0])
  const last = monthKeyFromValue(months[months.length - 1])
  const endExclusive = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1))
  const recordMonths = months.filter((month) => month >= BLUE_RECORD_FROM)

  const [windows, games, startRows, memberRows, records] = await Promise.all([
    resolveMonthRoundWindows(rankingId, months),
    db.challenges.findMany({
      where: {
        ranking_id: rankingId,
        status: { in: ["completed", "scheduled", "accepted"] },
        ...challengesInPeriod(oldest, endExclusive),
      },
      select: {
        id: true,
        challenger_id: true,
        challenged_id: true,
        played_at: true,
        scheduled_for: true,
        created_at: true,
        ...challengeRoundSelect,
      },
    }),
    db.ranking_snapshots.findMany({
      where: {
        ranking_id: rankingId,
        snapshot_type: "start",
        round_month: { in: months.map((month) => monthKeyFromValue(month)) },
      },
      select: { round_month: true, user_id: true },
    }),
    db.ranking_memberships.findMany({ where: { ranking_id: rankingId }, select: { user_id: true } }),
    recordMonths.length
      ? db.blue_point_history.findMany({
          where: { ranking_id: rankingId, month_key: { in: recordMonths.map((month) => monthKeyFromValue(month)) } },
          select: { month_key: true, user_id: true },
        })
      : Promise.resolve([] as Array<{ month_key: Date; user_id: number }>),
  ])

  // Jogo de volta da licença: marca do evento de criação (spec 2026-12-04-volta-licenca).
  const licenseReturnIds = new Set(
    games.length
      ? (
          await db.challenge_events.findMany({
            where: {
              challenge_id: { in: games.map((game) => game.id) },
              event_type: "created",
              payload: { path: ["license_return"], equals: true },
            },
            select: { challenge_id: true },
          })
        ).map((event) => event.challenge_id)
      : []
  )

  const rounds = new Map<string, BlueRound>(
    months.map((month) => [
      month,
      {
        month,
        challenged: new Set<number>(),
        used: new Set<number>(),
        couldNotUse: new Set<number>(),
        had: month >= BLUE_RECORD_FROM ? new Set<number>() : null,
      },
    ])
  )

  for (const game of games) {
    const month = challengeRoundMonthValue(game)
    const round = rounds.get(month)
    if (!round) continue
    round.challenged.add(game.challenged_id)
    if (licenseReturnIds.has(game.id)) round.couldNotUse.add(game.challenger_id)
    const createdAt = game.created_at ?? game.scheduled_for ?? game.played_at
    const window = windows.get(month)
    if (createdAt && window && createdAt >= window.blueStart && createdAt < window.blueEnd) {
      round.used.add(game.challenger_id)
    }
  }

  // De licença na rodada: não estava na foto de início (só quando há foto).
  const startByMonth = new Map<string, Set<number>>()
  for (const row of startRows) {
    const month = toMonthValueFromDate(row.round_month)
    const set = startByMonth.get(month) ?? new Set<number>()
    set.add(row.user_id)
    startByMonth.set(month, set)
  }
  for (const [month, inStart] of startByMonth) {
    const round = rounds.get(month)
    if (!round) continue
    for (const member of memberRows) {
      if (!inStart.has(member.user_id)) round.couldNotUse.add(member.user_id)
    }
  }

  for (const row of records) {
    rounds.get(toMonthValueFromDate(row.month_key))?.had?.add(row.user_id)
  }

  return months.map((month) => rounds.get(month) as BlueRound)
}

// Ponto azul que vale na rodada `monthStart` (painel do admin): a avaliação
// depois da rodada anterior a ela.
export async function getBluePointEvaluation({
  rankingId,
  monthStart,
  positionsByUser,
}: {
  rankingId: number
  monthStart: Date
  positionsByUser?: Record<number, number>
}): Promise<BluePointEvaluationResult> {
  const [previous] = await resolveRecentReferenceMonthKeys(rankingId, monthStart, 1)
  const current = monthKeyFromDate(monthStart)
  const roundMonth = previous
    ? monthKeyFromValue(previous)
    : new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 1, 1))
  const endPositions =
    positionsByUser ?? Object.fromEntries(await resolveSnapshotPositions(rankingId, roundMonth))
  return evaluateBluePointAfterRound({ rankingId, roundMonth, endPositions })
}

export async function persistBluePointEvaluation(
  rankingId: number,
  items: BluePointEvaluationItem[]
) {
  for (const item of items) {
    await db.ranking_memberships.updateMany({
      where: { ranking_id: rankingId, user_id: item.userId },
      data: { is_blue_point: item.enabled, is_locked: item.locked },
    })
  }
}
