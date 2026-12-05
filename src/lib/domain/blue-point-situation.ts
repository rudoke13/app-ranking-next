import { shiftMonthValue, monthKeyFromValue } from "@/lib/date"
import { appMonthOf } from "@/lib/app-month"
import { db } from "@/lib/db"
import { monthOfDate } from "@/lib/domain/admin-log"
import {
  evaluateBluePointAfterRound,
  resolveRecentReferenceMonthKeys,
  resolveSnapshotPositions,
} from "@/lib/domain/blue-point"
import { blueRecordReason } from "@/lib/domain/blue-point-record"
import { openRoundQuery } from "@/lib/domain/dashboard-round"
import type { BlueReason, BlueSituation } from "@/lib/ui/blue-point-text"

// Situação do ponto azul do jogador para o histórico (spec 2026-12-04-blocos-6-7, A3).
// Rodada que decide: a aberta, se já foi salva (a marcação já é da próxima);
// senão a última fechada. Com a rodada aberta ainda sem Salvar, a marcação é
// desta rodada (scope "this_round").
export async function loadBlueSituation(rankingId: number, userId: number, now: Date): Promise<BlueSituation | null> {
  const [membership, openRound] = await Promise.all([
    db.ranking_memberships.findUnique({
      where: { ranking_id_user_id: { ranking_id: rankingId, user_id: userId } },
      select: { position: true, is_blue_point: true },
    }),
    db.rounds.findFirst({
      ...openRoundQuery(rankingId),
      select: { reference_month: true, blue_point_opens_at: true, blue_point_closes_at: true },
    }),
  ])
  if (!membership) return null

  const openMonth = openRound ? monthOfDate(openRound.reference_month) : null
  const saved = openMonth
    ? Boolean(
        await db.ranking_snapshots.findFirst({
          where: { ranking_id: rankingId, round_month: monthKeyFromValue(openMonth), snapshot_type: "end" },
          select: { id: true },
        })
      )
    : false
  const scope: BlueSituation["scope"] = openMonth && !saved ? "this_round" : "next_round"
  const decidingMonth =
    openMonth && saved
      ? openMonth
      : ((
          await resolveRecentReferenceMonthKeys(
            rankingId,
            monthKeyFromValue(openMonth ?? shiftMonthValue(appMonthOf(now), 1)),
            1
          )
        )[0] ?? null)

  const hasBlue = Boolean(membership.is_blue_point)
  const blueWindow =
    scope === "this_round" && openRound?.blue_point_opens_at && openRound.blue_point_closes_at
      ? { start: openRound.blue_point_opens_at.toISOString(), end: openRound.blue_point_closes_at.toISOString() }
      : null

  // Sem rodada salva ainda: só a marcação.
  if (!decidingMonth) {
    return {
      hasBlue,
      position: membership.position,
      scope,
      reason: hasBlue ? "manual" : null,
      consecutiveMonths: [],
      streakCount: 0,
      lastUnusedMonth: null,
      decidingMonth: null,
      nextMonth: openMonth,
      blueWindow,
    }
  }

  const decidingKey = monthKeyFromValue(decidingMonth)
  const [endPositions, nextRound, record] = await Promise.all([
    resolveSnapshotPositions(rankingId, decidingKey),
    scope === "this_round"
      ? Promise.resolve(null)
      : db.rounds.findFirst({
          where: { OR: [{ ranking_id: rankingId }, { ranking_id: null }], reference_month: { gt: decidingKey } },
          select: { reference_month: true },
          orderBy: { reference_month: "asc" },
        }),
    scope === "this_round" && openMonth
      ? db.blue_point_history.findFirst({
          where: { ranking_id: rankingId, user_id: userId, month_key: monthKeyFromValue(openMonth) },
          select: { reason: true },
        })
      : Promise.resolve(null),
  ])
  const evaluation = await evaluateBluePointAfterRound({
    rankingId,
    roundMonth: decidingKey,
    endPositions: Object.fromEntries(endPositions),
  })
  const item = evaluation.items.find((entry) => entry.userId === userId)
  const reason: BlueReason | null = hasBlue ? (record?.reason ?? blueRecordReason(item)) : null

  return {
    hasBlue,
    position: item?.position ?? membership.position,
    scope,
    reason,
    consecutiveMonths: item?.recentChallengeMonths ?? [],
    streakCount: item?.recentChallengeCount ?? 0,
    lastUnusedMonth: item?.lastUnusedBluePointMonth ?? null,
    decidingMonth,
    nextMonth: scope === "this_round" ? openMonth : nextRound ? monthOfDate(nextRound.reference_month) : null,
    blueWindow,
    threshold: evaluation.threshold,
  }
}

// Linha da rodada no histórico: as rodadas que deram o ponto azul daquela
// rodada (as anteriores a ela, na lista de rodadas da categoria).
export function previousBlueMonths(input: {
  reason: BlueReason
  month: string
  roundMonths: string[]
  challengedMonths: Set<string>
  threshold: number
}): string[] {
  const before = [...new Set(input.roundMonths)].filter((value) => value < input.month).sort()
  if (input.reason === "manual") return []
  if (input.reason === "no_reachable_opponent") return before.slice(-1)
  return before.slice(-input.threshold).filter((value) => input.challengedMonths.has(value))
}
