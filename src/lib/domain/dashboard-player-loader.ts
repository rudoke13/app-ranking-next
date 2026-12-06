import { appMonthOf } from "@/lib/app-month"
import { db } from "@/lib/db"
import { monthKeyFromValue } from "@/lib/date"
import { accessApplies } from "@/lib/domain/access-rules"
import {
  challengeableNow,
  type ChallengeRules,
  type ChallengeTarget,
  type ChallengeViewer,
} from "@/lib/domain/challenge-eligibility"
import { challengesInPeriod, savedMonthBlockReason } from "@/lib/domain/challenge-month"
import { isDateToBeAgreed } from "@/lib/domain/challenge-schedule"
import { noRoundWindowState, resolveChallengeWindows, toWindowState } from "@/lib/domain/challenges"
import {
  headToHeadByOpponent,
  leaveLists,
  nextAction,
  pickRoundGame,
  pickSuggestions,
  playerStats,
  recentChart,
  recentResultsByPlayer,
  suggestionsVisible,
  type NextAction,
  type PlayerStats,
  type RoundGame,
  type Suggestion,
} from "@/lib/domain/dashboard-player"
import { openRoundQuery } from "@/lib/domain/dashboard-round"
import { isReturnMode, licenseReturnChallengeIds } from "@/lib/domain/license-return"
import { gameOutcomeFor, historyMonthsFrom, type GameOutcome } from "@/lib/domain/player-history"
import {
  gameSelect,
  loadMonthInputs,
  loadSituation,
  monthOfGame,
  toGameRow,
  type ChallengeRecord,
  type HistorySituation,
} from "@/lib/domain/player-history-loader"
import { categoryAccessFrom, categoryChallengeRange, type CategoryRules } from "@/lib/domain/category-rules"
import { rankingUpdatedAtQuery } from "@/lib/domain/ranking-updated-at"
import { openPeriodBlock } from "@/lib/domain/position-log"
import { loadPositionLog } from "@/lib/domain/position-log-loader"
import { isMonthSaved } from "@/lib/domain/round-actions"
import { roundLabelsFor, roundStateFor } from "@/lib/domain/round-lifecycle"
import {
  lastMonthChangeFromRow,
  type LastMonthChange,
  type LastMonthChangeRow,
} from "@/lib/ui/position-change-label"
import { playerFullName } from "@/lib/ui/position-change-text"

// Dados de cada cartão do Dashboard do jogador (spec
// 2026-12-03-dashboard-jogador-design.md). Só lê. As regras de quem pode ser
// desafiado são lidas como na rota do Ranking (players/route.ts), para nunca
// sugerir quem o botão Desafiar recusaria.

export type DashboardPlayer = {
  rankingId: number
  playerName: string
  nextAction: NextAction
  position: {
    current: number | null
    lastMonthChange: LastMonthChange | null
    rankingUpdatedAt: string | null
    chart: Array<{ month: string; position: number }>
    // "Depois de <mês>: subiu 1 (19º → 18º)" e as mudanças registradas do
    // período aberto (spec 2026-12-04-historico-acoes-design.md, R4).
    positionLog: { title: string; lines: string[] } | null
  }
  stats: PlayerStats
  suggestions: { canChallenge: boolean; count: number; items: Suggestion[] }
  situation: HistorySituation | null
  lastResults: Array<{ id: number; month: string; outcome: GameOutcome; opponentName: string }>
  // "Jogadores em licença" (todos) e "Jogadores inativos" (só admin), como antes:
  // a tela do Ranking não mostra quem está suspenso.
  onLeave: LeavePlayer[]
  inactive: LeavePlayer[]
  // Desafios sem resultado nas outras categorias do jogador (o Dashboard mostra
  // uma categoria; sem isto, o WhatsApp e o "Lançar resultado" delas sumiriam).
  otherGames: Array<{ rankingId: number; rankingName: string; game: RoundGame }>
}

const OTHER_GAMES_LIMIT = 5

export type LeavePlayer = { id: number; name: string; avatarUrl: string | null }

const roundSelect = {
  id: true,
  reference_month: true,
  round_opens_at: true,
  matches_deadline: true,
  blue_point_opens_at: true,
  blue_point_closes_at: true,
  open_challenges_at: true,
  open_challenges_end_at: true,
} as const

// "Tem jogo" no mês da rodada, como na rota do Ranking.
const busyStatuses: Array<"scheduled" | "accepted" | "completed"> = ["scheduled", "accepted", "completed"]
const notCancelled = { notIn: ["cancelled" as const, "declined" as const] }

const monthValueOf = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`

export async function loadDashboardPlayer(input: {
  rankingId: number
  rankingRules: Pick<CategoryRules, "challenge_range" | "has_access_challenge" | "access_from_position">
  userId: number
  isAdmin: boolean
  now: Date
}): Promise<DashboardPlayer | null> {
  const { rankingId, userId, now } = input

  const [memberships, openRankingRound, openGlobalRound, games, otherRows, monthInputs, updatedAt, lastChangeRows] =
    await Promise.all([
      db.ranking_memberships.findMany({
        where: { ranking_id: rankingId },
        select: {
          user_id: true,
          position: true,
          is_blue_point: true,
          is_access_challenge: true,
          is_suspended: true,
          license_position: true,
          return_mode: true,
          users: { select: { first_name: true, last_name: true, nickname: true, avatarUrl: true } },
        },
      }),
      db.rounds.findFirst({ ...openRoundQuery(rankingId), select: roundSelect }),
      db.rounds.findFirst({ ...openRoundQuery(null), select: roundSelect }),
      // Jogos do jogador na categoria, do mais novo ao mais velho (como o histórico)
      db.challenges.findMany({
        where: {
          ranking_id: rankingId,
          status: notCancelled,
          OR: [{ challenger_id: userId }, { challenged_id: userId }],
        },
        select: gameSelect,
        orderBy: [{ scheduled_for: "desc" }, { id: "desc" }],
      }),
      // Sem resultado nas outras categorias (status cru, como a rota do resultado)
      db.challenges.findMany({
        where: {
          ranking_id: { not: rankingId },
          status: { in: ["scheduled", "accepted"] },
          OR: [{ challenger_id: userId }, { challenged_id: userId }],
        },
        select: { ...gameSelect, rankings: { select: { name: true } } },
        orderBy: [{ scheduled_for: "asc" }, { id: "asc" }],
        take: OTHER_GAMES_LIMIT,
      }),
      loadMonthInputs(rankingId, userId),
      db.ranking_snapshots.aggregate(rankingUpdatedAtQuery(rankingId)),
      // Início e fim do jogador no último mês salvo da categoria (item 4).
      db.$queryRaw<LastMonthChangeRow[]>`
        WITH last AS (
          SELECT MAX(round_month) AS month_key
          FROM ranking_snapshots
          WHERE ranking_id = ${rankingId}
            AND snapshot_type = 'end'
        )
        SELECT
          to_char(last.month_key, 'YYYY-MM') AS month,
          EXISTS (
            SELECT 1
            FROM ranking_snapshots st
            WHERE st.ranking_id = ${rankingId}
              AND st.round_month = last.month_key
              AND st.snapshot_type = 'start'
          ) AS has_start,
          s.position AS start_position,
          e.position AS end_position
        FROM last
        LEFT JOIN ranking_snapshots e
          ON e.ranking_id = ${rankingId}
          AND e.round_month = last.month_key
          AND e.snapshot_type = 'end'
          AND e.user_id = ${userId}
        LEFT JOIN ranking_snapshots s
          ON s.ranking_id = ${rankingId}
          AND s.round_month = last.month_key
          AND s.snapshot_type = 'start'
          AND s.user_id = ${userId}
      `,
    ])

  const viewer = memberships.find((membership) => membership.user_id === userId)
  if (!viewer) return null

  const openRound = openRankingRound ?? openGlobalRound ?? null
  const openMonth = openRound ? monthValueOf(openRound.reference_month) : null
  // Mês da rodada: o da rodada aberta; sem rodada aberta, o do calendário (como o Ranking)
  const roundMonth = openMonth ?? appMonthOf(now)
  const monthStart = monthKeyFromValue(roundMonth)
  const nextMonth = new Date(monthStart)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)

  const window = await resolveChallengeWindows(rankingId, now, { openRankingRound, openGlobalRound })
  // Sem rodada aberta não há janela (spec 2026-12-04, R9): ninguém desafia.
  const windowState = window ? toWindowState(window, now) : null
  const phase = windowState?.phase ?? noRoundWindowState().phase
  const bluePhaseEnd = window ? window.blueEnd ?? window.openStart : null
  const blueMemberIds = memberships.filter((membership) => membership.is_blue_point).map((m) => m.user_id)

  const outcomeOf = (row: ChallengeRecord) => gameOutcomeFor(userId, toGameRow(row))
  const roundGames = games
    .filter((game) => busyStatuses.includes(game.status as (typeof busyStatuses)[number]))
    .filter((game) => monthOfGame(game) === roundMonth)
    .map((row) => ({ row, outcome: outcomeOf(row) }))
  const roundPick = pickRoundGame(roundGames)
  const finished = games
    .map((row) => ({ row, outcome: outcomeOf(row) }))
    .filter((game) => game.outcome.result !== "pending")
  const lastThree = finished.slice(0, 3)
  const others = otherRows.map((row) => ({ row, outcome: outcomeOf(row) }))
  const opponentIds = [
    ...new Set(
      [...(roundPick ? [roundPick] : []), ...lastThree, ...others].map((game) => game.outcome.opponentId)
    ),
  ]

  const [monthSaved, monthChallenges, blueUsedRows, situation, opponents] = await Promise.all([
    isMonthSaved(rankingId, monthStart),
    db.challenges.findMany({
      where: { ranking_id: rankingId, status: { in: busyStatuses }, ...challengesInPeriod(monthStart, nextMonth) },
      select: { challenger_id: true, challenged_id: true },
    }),
    // Usou o ponto azul = desafiou nesta rodada durante a janela azul (como o POST).
    openRound && window && bluePhaseEnd && blueMemberIds.length
      ? db.challenges.findMany({
          where: {
            ranking_id: rankingId,
            challenger_id: { in: blueMemberIds },
            status: { in: busyStatuses },
            round_id: openRound.id,
            created_at: { gte: window.blueStart, lt: bluePhaseEnd },
          },
          select: { challenger_id: true },
          distinct: ["challenger_id"],
        })
      : Promise.resolve([] as Array<{ challenger_id: number }>),
    loadSituation(rankingId, userId, roundMonth, viewer, 1),
    opponentIds.length
      ? db.users.findMany({
          where: { id: { in: opponentIds } },
          select: { id: true, first_name: true, last_name: true, nickname: true, phone: true },
        })
      : Promise.resolve([]),
  ])

  // Ponto azul efetivo e "azul pode desafiar na janela livre", como em players/route.ts
  const isBluePhaseOpen = bluePhaseEnd !== null && now < bluePhaseEnd
  const usedBlueWindow = new Set(blueUsedRows.map((row) => row.challenger_id))
  const effectiveBlue = (membership: { user_id: number; is_blue_point: boolean | null }) =>
    Boolean(membership.is_blue_point) && (isBluePhaseOpen || usedBlueWindow.has(membership.user_id))
  const blueCanChallengeInOpen =
    effectiveBlue(viewer) && Boolean(viewer.is_blue_point) && !isBluePhaseOpen && !usedBlueWindow.has(userId)
  const busy = new Set(monthChallenges.flatMap((row) => [row.challenger_id, row.challenged_id]))
  const baseThreshold = categoryAccessFrom(input.rankingRules)
  const accessThreshold = baseThreshold ? Math.min(baseThreshold, memberships.length) : null

  const viewerState: ChallengeViewer = {
    userId,
    position: viewer.position ?? 0,
    isBlue: effectiveBlue(viewer),
    blueCanChallengeInOpen,
    isAccess: accessApplies({ isAccessChallenge: Boolean(viewer.is_access_challenge), accessThreshold }),
    isSuspended: Boolean(viewer.is_suspended),
    hasChallenge: busy.has(userId),
    monthLocked: Boolean(savedMonthBlockReason({ isAdmin: input.isAdmin, monthSaved })),
  }
  const targets: ChallengeTarget[] = memberships.map((membership) => ({
    userId: membership.user_id,
    position: membership.position ?? 0,
    isBluePoint: effectiveBlue(membership),
    isSuspended: Boolean(membership.is_suspended),
    hasChallenge: busy.has(membership.user_id),
  }))
  const rules: ChallengeRules = { phase, maxUp: categoryChallengeRange(input.rankingRules), accessThreshold }
  const challengeable = challengeableNow(viewerState, targets, rules)
  const candidateIds = challengeable.map((target) => target.userId)

  const [headToHeadRows, candidateRows] = candidateIds.length
    ? await Promise.all([
        // Confronto direto em qualquer categoria, como no histórico
        db.challenges.findMany({
          where: {
            status: notCancelled,
            OR: [
              { challenger_id: userId, challenged_id: { in: candidateIds } },
              { challenger_id: { in: candidateIds }, challenged_id: userId },
            ],
          },
          select: gameSelect,
        }),
        // Últimos jogos de cada candidato, na categoria
        db.challenges.findMany({
          where: {
            ranking_id: rankingId,
            status: notCancelled,
            OR: [{ challenger_id: { in: candidateIds } }, { challenged_id: { in: candidateIds } }],
          },
          select: gameSelect,
        }),
      ])
    : [[], []]

  const dated = (rows: ChallengeRecord[]) => rows.map((row) => ({ ...toGameRow(row), month: monthOfGame(row) }))
  const headToHead = headToHeadByOpponent(userId, dated(headToHeadRows))
  const recent = recentResultsByPlayer(candidateIds, dated(candidateRows))
  const memberById = new Map(memberships.map((membership) => [membership.user_id, membership]))
  const opponentById = new Map(opponents.map((user) => [user.id, user]))
  const nameOf = (id: number) => playerFullName(opponentById.get(id) ?? memberById.get(id)?.users, id)

  const suggestions = pickSuggestions({
    viewerPosition: viewerState.position,
    isAccess: viewerState.isAccess,
    lastPosition: Math.max(
      0,
      ...memberships.filter((membership) => !membership.is_suspended).map((membership) => membership.position ?? 0)
    ),
    candidates: challengeable.map((target) => ({
      target,
      name: nameOf(target.userId),
      headToHead: headToHead.get(target.userId) ?? { wins: 0, losses: 0, lastResults: [] },
      recent: recent.get(target.userId) ?? [],
    })),
  })

  // Jogo de volta da licença: a marca do evento de criação (spec 2026-12-04-volta-licenca).
  const pendingIds = [...(roundPick ? [roundPick.row.id] : []), ...others.map((other) => other.row.id)]
  const licenseReturnIds = await licenseReturnChallengeIds(pendingIds)

  // Telefone só do adversário de um jogo sem resultado, para o WhatsApp (como hoje)
  const toRoundGame = (
    pick: { row: ChallengeRecord; outcome: GameOutcome },
    opponentPosition: number | null
  ): RoundGame => ({
    id: pick.row.id,
    opponentName: nameOf(pick.outcome.opponentId),
    opponentPosition,
    opponentPhone: opponentById.get(pick.outcome.opponentId)?.phone ?? null,
    scheduledFor: pick.row.scheduled_for.toISOString(),
    dateToBeAgreed: isDateToBeAgreed({ createdAt: pick.row.created_at, scheduledFor: pick.row.scheduled_for }),
    isChallenger: pick.row.challenger_id === userId,
    outcome: pick.outcome,
    licenseReturn: licenseReturnIds.has(pick.row.id),
    // Mesma regra da rota de resultado: 5 minutos depois de criado.
    resultOpensAt: new Date((pick.row.created_at ?? pick.row.scheduled_for).getTime() + 5 * 60 * 1000).toISOString(),
  })
  const roundGame: RoundGame | null = roundPick
    ? toRoundGame(roundPick, memberById.get(roundPick.outcome.opponentId)?.position ?? null)
    : null

  const leave = leaveLists(
    memberships.map((membership) => ({
      ...membership,
      isSuspended: Boolean(membership.is_suspended),
      licensePosition: membership.license_position,
    }))
  )
  const toLeavePlayer = (membership: (typeof memberships)[number]): LeavePlayer => ({
    id: membership.user_id,
    name: playerFullName(membership.users, membership.user_id),
    avatarUrl: membership.users.avatarUrl ?? null,
  })

  const months = historyMonthsFrom({
    ...monthInputs,
    gameMonths: new Set(games.map((game) => monthOfGame(game))),
    openMonth,
    isMember: true,
  })

  // Nome da rodada e, sem rodada aberta, a próxima programada (spec 2026-12-04).
  const [roundLabels, nextRound, positionLogData] = await Promise.all([
    roundLabelsFor(rankingId),
    openRound
      ? Promise.resolve(undefined)
      : roundStateFor(rankingId, now).then((state) =>
          state.next ? { label: state.next.label, opensAt: state.next.opensAt } : null
        ),
    loadPositionLog(rankingId, userId),
  ])
  const lastSaveRow = lastChangeRows[0]
  const positionLog = openPeriodBlock({
    lastSave: lastSaveRow?.month
      ? {
          month: lastSaveRow.month,
          endPosition:
            lastSaveRow.end_position === null || lastSaveRow.end_position === undefined
              ? null
              : Number(lastSaveRow.end_position),
        }
      : null,
    // Em licença: fora da lista.
    current: viewerState.isSuspended ? null : (viewer.position ?? null),
    changes: positionLogData.changes,
    saves: positionLogData.saves,
  })
  const action = nextAction({
    roundLabel: roundLabels.get(roundMonth) ?? null,
    nextRound,
    suspended: viewerState.isSuspended,
    // Volta da licença (spec 2026-12-04-volta-licenca-design.md, Telas)
    licenseReturn: {
      licensePosition: viewer.license_position ?? null,
      mode: isReturnMode(viewer.return_mode) ? viewer.return_mode : null,
      roundOpen: Boolean(openRound),
      activeCount: memberships.filter((membership) => !membership.is_suspended).length,
    },
    monthSaved,
    roundMonth,
    roundGame,
    phase: windowState?.phase ?? null,
    windows: windowState
      ? {
          roundStart: windowState.roundStart.toISOString(),
          blueStart: windowState.blueStart.toISOString(),
          blueEnd: windowState.blueEnd?.toISOString() ?? null,
          openStart: windowState.openStart.toISOString(),
          openEnd: windowState.openEnd?.toISOString() ?? null,
        }
      : null,
    matchesDeadline: openRound?.matches_deadline?.toISOString() ?? null,
    isBlue: viewerState.isBlue,
    challengeableCount: challengeable.length,
  })

  return {
    rankingId,
    playerName: playerFullName(viewer.users, userId),
    nextAction: action,
    position: {
      current: viewer.position ?? null,
      lastMonthChange: lastMonthChangeFromRow(lastChangeRows[0]),
      rankingUpdatedAt: updatedAt._max.created_at?.toISOString() ?? null,
      chart: recentChart(months, openMonth),
      positionLog,
    },
    stats: playerStats(
      games.map((row) => ({ month: monthOfGame(row), outcome: outcomeOf(row) })),
      Number(appMonthOf(now).slice(0, 4))
    ),
    suggestions: {
      canChallenge: suggestionsVisible(action, challengeable.length),
      count: challengeable.length,
      items: suggestions,
    },
    situation,
    lastResults: lastThree.map((game) => ({
      id: game.row.id,
      month: monthOfGame(game.row),
      outcome: game.outcome,
      opponentName: nameOf(game.outcome.opponentId),
    })),
    onLeave: leave.onLeave.map(toLeavePlayer),
    inactive: input.isAdmin ? leave.inactive.map(toLeavePlayer) : [],
    otherGames: others.map((other) => ({
      rankingId: other.row.ranking_id,
      rankingName: other.row.rankings.name,
      game: toRoundGame(other, null),
    })),
  }
}
