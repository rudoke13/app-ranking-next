import { appMonthOf } from "@/lib/app-month"
import { db } from "@/lib/db"
import { formatMonthYearPt, monthKeyFromValue } from "@/lib/date"
import { resolveMonthRoundWindows } from "@/lib/domain/blue-point"
import { loadBlueSituation, previousBlueMonths } from "@/lib/domain/blue-point-situation"
import { scheduledDateLabel, isDateToBeAgreed } from "@/lib/domain/challenge-schedule"
import { openRoundQuery } from "@/lib/domain/dashboard-round"
import {
  availableYears,
  canViewHistory,
  chartPoints,
  defaultYear,
  gameOutcomeFor,
  headToHead,
  historyMonthsFrom,
  summarizeYear,
  type GameOutcome,
  type GameRow,
  type HeadToHead,
  type HeadToHeadItem,
  type HistoryMonthPositions,
  type YearSummary,
} from "@/lib/domain/player-history"
import { loadPositionChanges } from "@/lib/domain/position-change-loader"
import { roundLabelsFor } from "@/lib/domain/round-lifecycle"
import {
  getPlayerWalkoverPenaltyHistory,
  resolveChallengeMonthValue,
} from "@/lib/domain/walkover-penalty"
import { rankingConfig } from "@/lib/domain/ranking"
import { formatDayTimeInAppTz } from "@/lib/timezone-client"
import { bluePointRoundLine, bluePointSituationText, blueUseState } from "@/lib/ui/blue-point-text"
import {
  CURRENT_RULES_FROM,
  playerFullName,
  type PositionChangeText,
} from "@/lib/ui/position-change-text"

// Histórico do jogador por ano (itens 2.1 e 2.2). Só lê o que está gravado:
// fotos de início e fim, desafios, ponto azul e rodadas.

export type HistoryGameView = GameOutcome & {
  id: number
  opponentName: string
  opponentStart: number | null
  dateLabel: string | null
}

export type HistoryMonthView = HistoryMonthPositions & {
  label: string
  bluePoint: boolean
  // "Tinha o ponto azul: ... · usou" (só rodadas com registro, de fev/2027 em diante)
  blueLine: string | null
  games: HistoryGameView[]
  positionChange: PositionChangeText | null
}

export type HistorySituation = {
  position: number | null
  bluePoint: boolean
  consecutive: number
  consecutiveTrigger: number
  yearCount: number | null
  yearTrigger: number
  yearRuleStart: string
}

export type PlayerHistoryPayload = {
  player: { userId: number; name: string; avatarUrl: string | null }
  ranking: { id: number; name: string }
  // Só no próprio histórico; senão []
  categories: Array<{ id: number; name: string }>
  years: number[]
  year: number
  // blueText: frase do ponto azul (por que tem ou não tem)
  situation: (HistorySituation & { blueText: string }) | null
  // Mês da rodada aberta, fora da lista do ano
  currentMonth: HistoryMonthView | null
  summary: YearSummary
  chart: Array<{ month: string; position: number }>
  // Do ano, mais novo primeiro, sem o currentMonth
  months: HistoryMonthView[]
  headToHead: (Omit<HeadToHead, "items"> & { items: Array<HeadToHeadItem & { rankingName: string }> }) | null
}

const monthValueOf = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`

export const gameSelect = {
  id: true,
  ranking_id: true,
  status: true,
  winner: true,
  challenger_id: true,
  challenged_id: true,
  scheduled_for: true,
  created_at: true,
  played_at: true,
  challenger_games: true,
  challenged_games: true,
  challenger_tiebreak: true,
  challenged_tiebreak: true,
  challenger_walkover: true,
  challenged_walkover: true,
  challenger_retired: true,
  challenged_retired: true,
  // Mês do jogo = mês da rodada dele (spec 2026-12-04, R2).
  rounds: { select: { reference_month: true } },
} as const

export type ChallengeRecord = {
  id: number
  ranking_id: number
  status: string
  winner: "challenger" | "challenged" | null
  challenger_id: number
  challenged_id: number
  scheduled_for: Date
  created_at: Date | null
  played_at: Date | null
  challenger_games: number | null
  challenged_games: number | null
  challenger_tiebreak: number | null
  challenged_tiebreak: number | null
  challenger_walkover: boolean | null
  challenged_walkover: boolean | null
  challenger_retired: boolean | null
  challenged_retired: boolean | null
  rounds: { reference_month: Date } | null
}

export const toGameRow = (row: ChallengeRecord): GameRow => ({
  id: row.id,
  challengerId: row.challenger_id,
  challengedId: row.challenged_id,
  status: row.status,
  winner: row.winner,
  challengerGames: row.challenger_games,
  challengedGames: row.challenged_games,
  challengerTiebreak: row.challenger_tiebreak,
  challengedTiebreak: row.challenged_tiebreak,
  challengerWalkover: Boolean(row.challenger_walkover),
  challengedWalkover: Boolean(row.challenged_walkover),
  challengerRetired: Boolean(row.challenger_retired),
  challengedRetired: Boolean(row.challenged_retired),
})

export const monthOfGame = (row: ChallengeRecord) => resolveChallengeMonthValue(row)

// O que os meses do histórico precisam além dos jogos: meses com rodada,
// fotos de início e fim do jogador e meses da categoria com foto de início.
export async function loadMonthInputs(rankingId: number, userId: number) {
  const [roundRows, playerSnapshots, startMonthRows] = await Promise.all([
    db.rounds.findMany({
      where: { status: { not: "draft" }, OR: [{ ranking_id: rankingId }, { ranking_id: null }] },
      distinct: ["reference_month"],
      select: { reference_month: true },
    }),
    db.ranking_snapshots.findMany({
      where: { ranking_id: rankingId, user_id: userId },
      select: { round_month: true, snapshot_type: true, position: true },
    }),
    db.ranking_snapshots.findMany({
      where: { ranking_id: rankingId, snapshot_type: "start" },
      distinct: ["round_month"],
      select: { round_month: true },
      orderBy: { round_month: "asc" },
    }),
  ])
  const starts = new Map<string, number>()
  const ends = new Map<string, number>()
  for (const row of playerSnapshots) {
    ;(row.snapshot_type === "end" ? ends : starts).set(monthValueOf(row.round_month), row.position)
  }
  return {
    roundMonths: new Set(roundRows.map((row) => monthValueOf(row.reference_month))),
    starts,
    ends,
    categoryStartMonths: startMonthRows.map((row) => monthValueOf(row.round_month)),
  }
}

// Ranking padrão: a categoria atual do jogador (a primeira por id); sem
// categoria, a primeira em que ele tem histórico.
export async function defaultHistoryRanking(userId: number): Promise<number | null> {
  const membership = await db.ranking_memberships.findFirst({
    where: { user_id: userId },
    orderBy: { ranking_id: "asc" },
    select: { ranking_id: true },
  })
  if (membership) return membership.ranking_id
  const categories = await historyCategoryIds(userId)
  return categories[0] ?? null
}

async function historyCategoryIds(userId: number): Promise<number[]> {
  const [snapshots, challenges, memberships] = await Promise.all([
    db.ranking_snapshots.findMany({
      where: { user_id: userId },
      distinct: ["ranking_id"],
      select: { ranking_id: true },
    }),
    db.challenges.findMany({
      where: {
        status: { notIn: ["cancelled", "declined"] },
        OR: [{ challenger_id: userId }, { challenged_id: userId }],
      },
      distinct: ["ranking_id"],
      select: { ranking_id: true },
    }),
    db.ranking_memberships.findMany({ where: { user_id: userId }, select: { ranking_id: true } }),
  ])
  return [
    ...new Set([...snapshots, ...challenges, ...memberships].map((row) => Number(row.ranking_id))),
  ].sort((a, b) => a - b)
}

export async function historyAccess(input: {
  rankingId: number
  targetId: number
  viewerId: number
  canManage: boolean
  viewerRole: string
}): Promise<"ok" | "forbidden" | "not_found"> {
  const [ranking, targetMembership, viewerMembership, snapshot, challenge] = await Promise.all([
    db.rankings.findUnique({
      where: { id: input.rankingId },
      select: { is_active: true, only_for_enrolled_players: true },
    }),
    db.ranking_memberships.findUnique({
      where: { ranking_id_user_id: { ranking_id: input.rankingId, user_id: input.targetId } },
      select: { id: true },
    }),
    db.ranking_memberships.findUnique({
      where: { ranking_id_user_id: { ranking_id: input.rankingId, user_id: input.viewerId } },
      select: { id: true },
    }),
    db.ranking_snapshots.findFirst({
      where: { ranking_id: input.rankingId, user_id: input.targetId },
      select: { id: true },
    }),
    db.challenges.findFirst({
      where: {
        ranking_id: input.rankingId,
        status: { notIn: ["cancelled", "declined"] },
        OR: [{ challenger_id: input.targetId }, { challenged_id: input.targetId }],
      },
      select: { id: true },
    }),
  ])
  if (!ranking) return "not_found"
  // Como a rota antiga: a categoria só para inscritos vale para jogador e membro.
  const restricted = input.viewerRole === "player" || input.viewerRole === "member"
  return canViewHistory({
    isSelf: input.targetId === input.viewerId,
    canManage: input.canManage,
    hasHistory: Boolean(snapshot || challenge),
    targetIsMember: Boolean(targetMembership),
    onlyEnrolled: restricted && ranking.only_for_enrolled_players,
    viewerIsMember: Boolean(viewerMembership),
    rankingActive: ranking.is_active,
  })
}

export async function loadPlayerHistory(input: {
  rankingId: number
  userId: number
  viewerId: number
  year: number | null
  now: Date
}): Promise<PlayerHistoryPayload> {
  const { rankingId, userId } = input
  const isSelf = userId === input.viewerId
  const todayMonth = appMonthOf(input.now)

  const [ranking, user, membership, monthInputs, openRankingRound, openGlobalRound, games] =
    await Promise.all([
      db.rankings.findUniqueOrThrow({ where: { id: rankingId }, select: { id: true, name: true } }),
      db.users.findUniqueOrThrow({
        where: { id: userId },
        select: { first_name: true, last_name: true, nickname: true, avatarUrl: true },
      }),
      db.ranking_memberships.findUnique({
        where: { ranking_id_user_id: { ranking_id: rankingId, user_id: userId } },
        select: { position: true, is_blue_point: true },
      }),
      loadMonthInputs(rankingId, userId),
      db.rounds.findFirst({ ...openRoundQuery(rankingId), select: { reference_month: true } }),
      db.rounds.findFirst({ ...openRoundQuery(null), select: { reference_month: true } }),
      db.challenges.findMany({
        where: {
          ranking_id: rankingId,
          status: { notIn: ["cancelled", "declined"] },
          OR: [{ challenger_id: userId }, { challenged_id: userId }],
        },
        select: gameSelect,
        orderBy: [{ scheduled_for: "desc" }, { id: "desc" }],
      }),
    ])

  const openRound = openRankingRound ?? openGlobalRound
  const openMonth = openRound ? monthValueOf(openRound.reference_month) : null
  const gameMonthOf = new Map(games.map((game) => [game.id, monthOfGame(game)]))
  const allMonths = historyMonthsFrom({
    ...monthInputs,
    gameMonths: new Set(gameMonthOf.values()),
    openMonth,
    isMember: Boolean(membership),
  })

  const todayYear = Number(todayMonth.slice(0, 4))
  const years = availableYears(allMonths)
  const year = input.year ?? defaultYear(allMonths, todayYear)
  const yearMonths = allMonths.filter(
    (item) => Number(item.month.slice(0, 4)) === year && item.month !== openMonth
  )
  const current = membership ? (allMonths.find((item) => item.month === openMonth) ?? null) : null
  const shownMonths = [...yearMonths, ...(current ? [current] : [])]
  const shownMonthValues = shownMonths.map((item) => item.month)

  const shownGames = games.filter((game) => shownMonthValues.includes(gameMonthOf.get(game.id) ?? ""))
  const opponentIds = [
    ...new Set(shownGames.map((game) => (game.challenger_id === userId ? game.challenged_id : game.challenger_id))),
  ]
  // Mês com explicação: posição de fim gravada (não estimada).
  const explainedMonths = shownMonths
    .filter((item) => item.kind === "closed" && !item.endEstimated)
    .map((item) => item.month)
  const lastRuleMonth = explainedMonths.filter((month) => month >= CURRENT_RULES_FROM).sort().pop()

  const [opponentStarts, opponents, bluePointRows, penalties] = await Promise.all([
    opponentIds.length && shownMonthValues.length
      ? db.ranking_snapshots.findMany({
          where: {
            ranking_id: rankingId,
            snapshot_type: "start",
            user_id: { in: opponentIds },
            round_month: { in: shownMonthValues.map((month) => monthKeyFromValue(month)) },
          },
          select: { round_month: true, user_id: true, position: true },
        })
      : Promise.resolve([]),
    opponentIds.length
      ? db.users.findMany({
          where: { id: { in: opponentIds } },
          select: { id: true, first_name: true, last_name: true, nickname: true },
        })
      : Promise.resolve([]),
    shownMonthValues.length
      ? db.blue_point_history.findMany({
          where: {
            ranking_id: rankingId,
            user_id: userId,
            month_key: { in: shownMonthValues.map((month) => monthKeyFromValue(month)) },
          },
          select: { month_key: true, reason: true },
        })
      : Promise.resolve([]),
    lastRuleMonth
      ? getPlayerWalkoverPenaltyHistory(rankingId, userId, lastRuleMonth, 12)
      : Promise.resolve(null),
  ])

  const blueRecordOf = new Map(bluePointRows.map((row) => [monthValueOf(row.month_key), row.reason]))
  const [positionChanges, roundLabels, blueWindows] = await Promise.all([
    loadPositionChanges({
      rankingId,
      userId,
      months: explainedMonths,
      withLog: isSelf,
      penaltyReasonsByMonth: new Map(
        (penalties?.months ?? [])
          .filter((month) => month.penaltyStatus === "applied")
          .map((month) => [month.month.value, month.penaltyReasons])
      ),
    }),
    // "1ª rodada de 2027 · fevereiro" em cada bloco (rodadas independentes, R11).
    roundLabelsFor(rankingId),
    resolveMonthRoundWindows(rankingId, [...blueRecordOf.keys()]),
  ])

  const opponentStartOf = new Map(
    opponentStarts.map((row) => [`${monthValueOf(row.round_month)}:${row.user_id}`, row.position])
  )
  const opponentById = new Map(opponents.map((row) => [row.id, row]))
  // Ponto azul de cada rodada: só pelo registro da abertura (A3).
  const blueThreshold = Math.max(1, rankingConfig.bluePointPolicy.consecutiveChallengesThreshold)
  const validGames = games.filter((game) => ["completed", "scheduled", "accepted"].includes(game.status))
  const challengedMonths = new Set(
    validGames.filter((game) => game.challenged_id === userId).map((game) => gameMonthOf.get(game.id) ?? "")
  )
  // Usou = desafiou na janela do ponto azul daquela rodada (como a contagem).
  const usedBlue = (month: string) => {
    const window = blueWindows.get(month)
    if (!window) return false
    return validGames.some((game) => {
      if (game.challenger_id !== userId || gameMonthOf.get(game.id) !== month) return false
      const createdAt = game.created_at ?? game.scheduled_for ?? game.played_at
      return Boolean(createdAt && createdAt >= window.blueStart && createdAt < window.blueEnd)
    })
  }
  const blueLineOf = (month: string) => {
    const reason = blueRecordOf.get(month)
    if (!reason) return null
    return bluePointRoundLine({
      reason,
      previousMonths: previousBlueMonths({
        reason,
        month,
        roundMonths: [...roundLabels.keys()],
        challengedMonths,
        threshold: blueThreshold,
      }),
      used: blueUseState(usedBlue(month), blueWindows.get(month)?.blueEnd ?? null, input.now),
    })
  }

  const gameView = (game: ChallengeRecord, month: string): HistoryGameView => {
    const outcome = gameOutcomeFor(userId, toGameRow(game))
    return {
      ...outcome,
      id: game.id,
      opponentName: playerFullName(opponentById.get(outcome.opponentId), outcome.opponentId),
      opponentStart: opponentStartOf.get(`${month}:${outcome.opponentId}`) ?? null,
      dateLabel: scheduledDateLabel({
        status: game.status,
        dateToBeAgreed: isDateToBeAgreed({ createdAt: game.created_at, scheduledFor: game.scheduled_for }),
        formatted: formatDayTimeInAppTz(game.scheduled_for),
      }),
    }
  }

  const monthView = (item: HistoryMonthPositions): HistoryMonthView => ({
    ...item,
    label: roundLabels.get(item.month) ?? formatMonthYearPt(item.month),
    bluePoint: blueRecordOf.has(item.month),
    blueLine: blueLineOf(item.month),
    games: shownGames
      .filter((game) => gameMonthOf.get(game.id) === item.month)
      .map((game) => gameView(game, item.month)),
    positionChange: positionChanges.get(item.month)?.positionChange ?? null,
  })

  const yearOutcomes = games
    .filter((game) => (gameMonthOf.get(game.id) ?? "").startsWith(`${year}-`))
    .map((game) => gameOutcomeFor(userId, toGameRow(game)))

  const [categories, baseSituation, blueSituation, h2h] = await Promise.all([
    isSelf ? loadCategories(userId) : Promise.resolve([]),
    isSelf ? loadSituation(rankingId, userId, openMonth ?? todayMonth, membership) : Promise.resolve(null),
    isSelf ? loadBlueSituation(rankingId, userId, input.now) : Promise.resolve(null),
    isSelf ? Promise.resolve(null) : loadHeadToHead(input.viewerId, userId),
  ])
  const situation = baseSituation
    ? {
        ...baseSituation,
        blueText: blueSituation
          ? bluePointSituationText(blueSituation, input.now)
          : `Ponto azul: ${baseSituation.bluePoint ? "sim" : "não"}.`,
      }
    : null

  return {
    player: { userId, name: playerFullName(user, userId), avatarUrl: user.avatarUrl ?? null },
    ranking: { id: ranking.id, name: ranking.name },
    categories,
    years,
    year,
    situation,
    currentMonth: current ? monthView(current) : null,
    summary: summarizeYear(yearMonths, yearOutcomes),
    chart: chartPoints(yearMonths),
    months: [...yearMonths].reverse().map(monthView),
    headToHead: h2h,
  }
}

async function loadCategories(userId: number) {
  const ids = await historyCategoryIds(userId)
  if (!ids.length) return []
  const rankings = await db.rankings.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  })
  return rankings.map((ranking) => ({ id: ranking.id, name: ranking.name }))
}

export async function loadSituation(
  rankingId: number,
  userId: number,
  baseMonth: string,
  membership: { position: number | null; is_blue_point: boolean | null } | null,
  // Meses lidos: "seguidos" e "no ano" só dependem do mais recente, então o
  // Dashboard lê 1 (menos consultas); o histórico continua lendo 6.
  months = 6
): Promise<HistorySituation | null> {
  if (!membership) return null
  const walkovers = await getPlayerWalkoverPenaltyHistory(rankingId, userId, baseMonth, months)
  return {
    position: membership.position,
    bluePoint: Boolean(membership.is_blue_point),
    consecutive: walkovers.consecutive,
    consecutiveTrigger: walkovers.consecutiveTrigger,
    yearCount: walkovers.yearCount,
    yearTrigger: walkovers.yearTrigger,
    yearRuleStart: walkovers.yearRuleStart,
  }
}

// Confronto direto: jogos entre quem olha e o jogador, em qualquer categoria.
// Só para quem olha sendo jogador (tem ou teve vínculo com alguma categoria).
async function loadHeadToHead(viewerId: number, userId: number): Promise<PlayerHistoryPayload["headToHead"]> {
  const viewerPlays = await db.ranking_memberships.findFirst({ where: { user_id: viewerId }, select: { id: true } })
  if (!viewerPlays) return null
  const rows = await db.challenges.findMany({
    where: {
      status: { notIn: ["cancelled", "declined"] },
      OR: [
        { challenger_id: viewerId, challenged_id: userId },
        { challenger_id: userId, challenged_id: viewerId },
      ],
    },
    select: { ...gameSelect, rankings: { select: { name: true } } },
  })
  const rankingNameById = new Map(rows.map((row) => [row.id, row.rankings.name]))
  const result = headToHead(
    viewerId,
    rows.map((row) => ({ ...toGameRow(row), month: monthOfGame(row) }))
  )
  return {
    ...result,
    items: result.items.map((item) => ({ ...item, rankingName: rankingNameById.get(item.id) ?? "" })),
  }
}
