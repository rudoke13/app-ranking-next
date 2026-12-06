import { formatMonthYearPt, monthKeyFromValue, shiftMonthValue } from "@/lib/date"

import { db } from "@/lib/db"
import {
  challengeRoundMonthValue,
  challengeRoundSelect,
  challengesInPeriod,
  type ChallengeRoundRef,
} from "@/lib/domain/challenge-month"
import {
  WALKOVER_PENALTY_POSITIONS,
  WALKOVERS_PER_YEAR_TRIGGER,
  WALKOVER_YEAR_RULE_START,
  playerWalkoverSummary,
  walkoverPenaltiesForMonth,
  walkoverPenaltyStatus,
  walkoversFromChallenges,
  type WalkoverEntry,
  type WalkoverPenaltyReason,
  type WalkoverPenaltyStatus,
} from "@/lib/domain/walkover-rules"
import { monthPenaltyReasons, savedPenaltyReasons } from "@/lib/domain/walkover-justified"

// Regra dos 2 W.O. em rodadas seguidas (regulamento, item 7.8).
export const WALKOVER_CONSECUTIVE_TRIGGER = 2
export { WALKOVER_PENALTY_POSITIONS }

type PlayedMonthRow = { month_start: Date }

export type WalkoverPenaltyMonthItem = {
  month: { value: string; label: string }
  // W.O. que o jogador deu no mês (não compareceu); W.O. duplo conta.
  walkoverCount: number
  // Vazio = sem penalidade no mês.
  penaltyReasons: WalkoverPenaltyReason[]
  // "applied" = já perdeu (mês salvo); "pending" = vai perder no Salvar do mês.
  penaltyStatus: WalkoverPenaltyStatus | null
}

export type WalkoverPenaltyHistory = {
  penaltyPositions: number
  consecutiveTrigger: number
  yearTrigger: number
  // Mês em que a regra dos 3 no ano passa a valer ("2027-01").
  yearRuleStart: string
  // Do mês mais recente: rodadas com W.O. (ele e a anterior) e W.O. no ano
  // (null antes de a regra dos 3 no ano valer).
  consecutive: number
  yearCount: number | null
  months: WalkoverPenaltyMonthItem[]
}

export type AutomaticWalkoverPenalty = {
  userId: number
  positionsDown: number
  triggerMonths: [string, string]
  reasons: WalkoverPenaltyReason[]
}

const monthValueFromDate = (value: Date) => {
  const year = value.getUTCFullYear()
  const month = String(value.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

// Mês do desafio: o da rodada dele (spec 2026-12-04, R2); "" sem rodada.
export const resolveChallengeMonthValue = (challenge: ChallengeRoundRef) =>
  challengeRoundMonthValue(challenge)

export async function listRankingReferenceMonths(
  rankingId: number,
  baseMonth: string,
  take = 6
) {
  const baseMonthStart = monthKeyFromValue(baseMonth)
  if (Number.isNaN(baseMonthStart.getTime())) {
    return [baseMonth]
  }

  const roundRows = await db.rounds.findMany({
    where: {
      status: { not: "draft" },
      reference_month: { lte: baseMonthStart },
      OR: [{ ranking_id: rankingId }, { ranking_id: null }],
    },
    distinct: ["reference_month"],
    select: { reference_month: true },
    orderBy: { reference_month: "desc" },
    take: Math.max(24, take * 4),
  })

  const monthsSet = new Set(
    roundRows.map((row) => monthValueFromDate(row.reference_month))
  )

  if (monthsSet.size < take) {
    // Mês de um jogo = mês da rodada dele (spec 2026-12-04, R2).
    const playedMonthRows = await db.$queryRaw<PlayedMonthRow[]>`
      SELECT DISTINCT r.reference_month AS month_start
      FROM challenges c
      JOIN rounds r ON r.id = c.round_id
      WHERE c.ranking_id = ${rankingId}
        AND c.status <> 'cancelled'
        AND r.reference_month <= ${baseMonthStart}
      ORDER BY month_start DESC
      LIMIT ${Math.max(24, take * 4)}
    `

    for (const row of playedMonthRows) {
      monthsSet.add(monthValueFromDate(row.month_start))
      if (monthsSet.size >= take) break
    }
  }

  monthsSet.add(baseMonth)

  return Array.from(monthsSet)
    .filter((value) => value <= baseMonth)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, take)
}

// Rodada anterior do ranking para a regra dos 2 W.O. seguidos (meses sem rodada
// não quebram a sequência). Uma busca só, usada pelo cálculo do mês e pelo Perfil,
// para os dois nunca discordarem.
async function previousRoundMonthFor(rankingId: number, month: string) {
  const months = await listRankingReferenceMonths(rankingId, month, 3)
  const index = months.indexOf(month)
  return index >= 0 ? months[index + 1] ?? null : months[1] ?? null
}

export async function getPlayerWalkoverPenaltyHistory(
  rankingId: number,
  userId: number,
  baseMonth: string,
  take = 6
): Promise<WalkoverPenaltyHistory> {
  const listed = await listRankingReferenceMonths(rankingId, baseMonth, take)
  const orderedMonths = listed.length ? listed : [baseMonth]
  // Rodada anterior de cada mês, pela mesma busca do cálculo do mês.
  const previousRoundMonths = await Promise.all(
    orderedMonths.map((month) => previousRoundMonthFor(rankingId, month))
  )

  const empty: WalkoverPenaltyHistory = {
    penaltyPositions: WALKOVER_PENALTY_POSITIONS,
    consecutiveTrigger: WALKOVER_CONSECUTIVE_TRIGGER,
    yearTrigger: WALKOVERS_PER_YEAR_TRIGGER,
    yearRuleStart: WALKOVER_YEAR_RULE_START,
    consecutive: 0,
    yearCount: orderedMonths[0] >= WALKOVER_YEAR_RULE_START ? 0 : null,
    months: orderedMonths.map((value) => ({
      month: { value, label: formatMonthYearPt(value) },
      walkoverCount: 0,
      penaltyReasons: [],
      penaltyStatus: null,
    })),
  }

  // Desde janeiro do mês mais antigo mostrado (regra dos 3 no ano) ou desde a
  // rodada anterior a ele (regra dos 2 seguidos), o que vier antes.
  const firstMonth = [
    `${orderedMonths[orderedMonths.length - 1].slice(0, 4)}-01`,
    ...previousRoundMonths.filter((value): value is string => value !== null),
  ].sort()[0]
  const start = monthKeyFromValue(firstMonth)
  const endExclusive = monthKeyFromValue(shiftMonthValue(orderedMonths[0], 1))
  if (Number.isNaN(start.getTime()) || Number.isNaN(endExclusive.getTime())) {
    return empty
  }

  const monthKeys = orderedMonths.map((value) => monthKeyFromValue(value))
  const [challenges, savedRows, roundRows, saveLogs] = await Promise.all([
    db.challenges.findMany({
      where: {
        ranking_id: rankingId,
        status: "completed",
        AND: [
          challengesInPeriod(start, endExclusive),
          { OR: [{ challenger_id: userId }, { challenged_id: userId }] },
        ],
      },
      select: {
        challenger_id: true,
        challenged_id: true,
        challenger_walkover: true,
        challenged_walkover: true,
        challenger_walkover_justified: true,
        challenged_walkover_justified: true,
        ...challengeRoundSelect,
      },
    }),
    // Mês salvo = tem a foto de fim (Salvar), como em isMonthSaved.
    db.ranking_snapshots.findMany({
      where: {
        ranking_id: rankingId,
        snapshot_type: "end",
        round_month: { in: monthKeys },
      },
      distinct: ["round_month"],
      select: { round_month: true },
    }),
    db.rounds.findMany({
      where: {
        status: { not: "draft" },
        reference_month: { in: monthKeys },
        OR: [{ ranking_id: rankingId }, { ranking_id: null }],
      },
      select: { reference_month: true },
    }),
    // O Salvar de cada mês guarda quem perdeu posições (o mais recente vale).
    db.admin_actions.findMany({
      where: { action: "month_saved", ranking_id: rankingId, round_month: { in: monthKeys } },
      select: { round_month: true, details: true },
      orderBy: { id: "desc" },
    }),
  ])
  const savedMonths = new Set(savedRows.map((row) => monthValueFromDate(row.round_month)))
  const roundMonths = new Set(roundRows.map((row) => monthValueFromDate(row.reference_month)))

  const summaryMonths = orderedMonths.map((month, index) => ({
    month,
    previousRoundMonth: previousRoundMonths[index],
  }))
  const summary = playerWalkoverSummary({
    userId,
    months: summaryMonths,
    walkovers: walkoversFromChallenges(challenges),
  })
  // Salvar antigo, sem a lista de quem perdeu posições: foi antes do atestado
  // existir, então todo W.O. contou.
  const countingAll = playerWalkoverSummary({
    userId,
    months: summaryMonths,
    walkovers: walkoversFromChallenges(
      challenges.map((challenge) => ({
        ...challenge,
        challenger_walkover_justified: false,
        challenged_walkover_justified: false,
      }))
    ),
  })
  const storedByMonth = new Map<string, ReturnType<typeof savedPenaltyReasons>>()
  for (const log of saveLogs) {
    if (!log.round_month) continue
    const month = monthValueFromDate(log.round_month)
    if (!storedByMonth.has(month)) storedByMonth.set(month, savedPenaltyReasons(log.details, userId))
  }

  return {
    ...empty,
    consecutive: summary.consecutive,
    yearCount: summary.yearCount,
    months: summary.months.map((item, index) => {
      const monthSaved = savedMonths.has(item.month)
      const penaltyReasons = monthPenaltyReasons({
        saved: monthSaved,
        stored: storedByMonth.get(item.month) ?? null,
        withJustified: item.penaltyReasons,
        countingAll: countingAll.months[index]?.penaltyReasons ?? [],
      })
      const penaltyStatus = walkoverPenaltyStatus({
        penaltyReasons,
        monthSaved,
        roundExists: roundMonths.has(item.month),
      })
      return {
        month: { value: item.month, label: formatMonthYearPt(item.month) },
        walkoverCount: item.walkoverCount,
        // Mês sem rodada: o cálculo nunca roda, então não há penalidade.
        penaltyReasons: penaltyStatus ? penaltyReasons : [],
        penaltyStatus,
      }
    }),
  }
}

export async function getAutomaticWalkoverPenaltiesForRound(
  rankingId: number,
  referenceMonth: string,
  candidateUserIds: number[],
  extraWalkovers: WalkoverEntry[] = []
): Promise<AutomaticWalkoverPenalty[]> {
  const previousMonth = await previousRoundMonthFor(rankingId, referenceMonth)

  // Busca desde o começo do ano civil (regra dos 3 no ano) ou desde a rodada
  // anterior (regra dos 2 seguidos), o que vier antes.
  const yearStartMonth = `${referenceMonth.slice(0, 4)}-01`
  const firstMonth =
    previousMonth && previousMonth < yearStartMonth ? previousMonth : yearStartMonth
  const start = monthKeyFromValue(firstMonth)
  const endExclusive = monthKeyFromValue(shiftMonthValue(referenceMonth, 1))
  if (Number.isNaN(start.getTime()) || Number.isNaN(endExclusive.getTime())) {
    return []
  }

  const challenges = await db.challenges.findMany({
    where: {
      ranking_id: rankingId,
      status: "completed",
      ...challengesInPeriod(start, endExclusive),
    },
    select: {
      challenger_id: true,
      challenged_id: true,
      challenger_walkover: true,
      challenged_walkover: true,
      challenger_walkover_justified: true,
      challenged_walkover_justified: true,
      ...challengeRoundSelect,
    },
  })

  const decisions = walkoverPenaltiesForMonth({
    month: referenceMonth,
    roundMonths: previousMonth ? [previousMonth, referenceMonth] : [referenceMonth],
    walkovers: [...walkoversFromChallenges(challenges), ...extraWalkovers],
  })

  const candidates = new Set(candidateUserIds)
  return decisions
    .filter((decision) => candidates.has(decision.userId))
    .map((decision) => ({
      userId: decision.userId,
      positionsDown: WALKOVER_PENALTY_POSITIONS,
      triggerMonths: [
        decision.previousRoundMonth ?? referenceMonth,
        referenceMonth,
      ] as [string, string],
      reasons: decision.reasons,
    }))
}
