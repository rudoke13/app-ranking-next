import { appMonthOf } from "@/lib/app-month"
import { monthKeyFromValue } from "@/lib/date"
import { db } from "@/lib/db"
import { buildStartOrder } from "@/lib/domain/month-ranking"

export const rankingConfig = {
  maxPositionsUp: 10,
  inactiveMonths: [] as number[],
  accessEntryRules: {
    "ranking-masculino": 30,
    "ranking-feminino": 10,
    "ranking-master-45": 20,
  },
  bluePointPolicy: {
    consecutiveChallengesThreshold: 2,
    rangeLimit: 10,
  },
}

export function getAccessThreshold(slug?: string | null) {
  if (!slug) return null
  const value =
    rankingConfig.accessEntryRules[
      slug as keyof typeof rankingConfig.accessEntryRules
    ]
  return value === undefined ? null : Number(value)
}

export function maxPositionsUp() {
  return rankingConfig.maxPositionsUp
}

// Mês (dia 1, meia-noite UTC, como round_month) em que cai o instante, no
// horário de Brasília: o mês vira à meia-noite de Brasília (03/12/2026).
export function monthStartFrom(value: Date) {
  return monthKeyFromValue(appMonthOf(value))
}

export function monthDiff(from: Date, to: Date) {
  return (to.getFullYear() - from.getFullYear()) * 12 +
    (to.getMonth() - from.getMonth())
}

export function nextActiveMonth(from: Date) {
  const next = new Date(from)
  next.setDate(1)
  next.setHours(0, 0, 0, 0)
  let guard = 0
  do {
    next.setMonth(next.getMonth() + 1)
    guard += 1
    if (guard > 24) {
      break
    }
  } while (rankingConfig.inactiveMonths.includes(next.getMonth() + 1))

  return next
}

export async function ensureBaselineSnapshot(
  rankingId: number,
  monthStart: Date
) {
  const existing = await db.ranking_snapshots.findFirst({
    where: {
      ranking_id: rankingId,
      round_month: monthStart,
      snapshot_type: "start",
    },
    select: { id: true },
  })

  if (existing) {
    return
  }

  const members = await db.ranking_memberships.findMany({
    where: { ranking_id: rankingId },
    select: { id: true, user_id: true, position: true, is_suspended: true },
  })

  if (members.length === 0) {
    return
  }

  // Ativos pela posição e depois os suspensos (R6): o suspenso guarda a posição
  // de volta e não pode ocupar um número no meio dos ativos.
  const order = buildStartOrder(
    [],
    members.map((member) => ({
      userId: member.user_id,
      membershipId: member.id,
      isSuspended: Boolean(member.is_suspended),
      position: member.position ?? null,
    }))
  )

  const data = order.map((userId, index) => ({
    ranking_id: rankingId,
    round_month: monthStart,
    snapshot_type: "start" as const,
    user_id: userId,
    position: index + 1,
  }))

  await db.ranking_snapshots.createMany({
    data,
    skipDuplicates: true,
  })
}
