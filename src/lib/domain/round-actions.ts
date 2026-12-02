import { formatMonthYearPt, monthKeyFromDate } from "@/lib/date"
import { db } from "@/lib/db"
import { Prisma } from "@prisma/client"
import {
  getBluePointEvaluation,
  persistBluePointEvaluation,
} from "@/lib/domain/blue-point"
import {
  rankingConfig,
  getAccessThreshold,
  monthDiff,
  nextActiveMonth,
} from "@/lib/domain/ranking"
import {
  MANUAL_ORDER_LOG_LINE,
  MANUAL_ORDER_LOG_MESSAGE,
} from "@/lib/domain/round-overrides"
import { resolveChallengeWinner } from "@/lib/challenges/result"
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import {
  atualizarRanking,
  type RankingRoundEvent,
} from "@/lib/domain/ranking-round-processor"
import { RankingSimulator } from "@/lib/domain/ranking-simulator"
import {
  buildMonthEvents,
  closeBlockReason,
  saveBlockReason,
} from "@/lib/domain/month-flow"
import {
  buildStartOrder,
  calcularRankingDoMes,
  type MonthMember,
} from "@/lib/domain/month-ranking"
import { walkoversFromChallenges } from "@/lib/domain/walkover-rules"
import {
  getAutomaticWalkoverPenaltiesForRound,
  WALKOVER_PENALTY_POSITIONS,
} from "@/lib/domain/walkover-penalty"

const toMonthStart = (value: string) => new Date(`${value}-01T00:00:00`)
const monthRange = (monthStart: Date) => {
  const start = new Date(
    monthStart.getFullYear(),
    monthStart.getMonth(),
    1,
    0,
    0,
    0,
    0
  )
  const end = new Date(start)
  end.setMonth(end.getMonth() + 1)
  return { start, end }
}

const shiftMonth = (value: Date | null | undefined, offset: number) => {
  if (!value) return null
  const shifted = new Date(value)
  shifted.setMonth(shifted.getMonth() + offset)
  return shifted
}

type BaselinePositions = Record<number, number>

type MembershipPositionClient = Pick<typeof db, "ranking_memberships" | "$executeRaw">

const normalizeMembershipPositions = (positions: BaselinePositions) => {
  const byUser = new Map<number, number>()

  for (const [position, userId] of Object.entries(positions)) {
    const id = Number(userId)
    const pos = Number(position)
    if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(pos) || pos <= 0) {
      continue
    }
    const current = byUser.get(id)
    if (!current || pos < current) {
      byUser.set(id, pos)
    }
  }

  return Array.from(byUser.entries()).map(([userId, position]) => ({
    userId,
    position,
  }))
}

const applyMembershipPositions = async (
  client: MembershipPositionClient,
  rankingId: number,
  positions: BaselinePositions
) => {
  const updates = normalizeMembershipPositions(positions)
  if (!updates.length) return

  const values = Prisma.join(
    updates.map((row) => Prisma.sql`(${row.userId}::int, ${row.position}::int)`)
  )

  await client.$executeRaw(
    Prisma.sql`
      UPDATE ranking_memberships AS rm
      SET position = src.position
      FROM (VALUES ${values}) AS src(user_id, position)
      WHERE rm.ranking_id = ${rankingId}
        AND rm.user_id = src.user_id
    `
  )
}

const fetchSnapshot = async (
  rankingId: number,
  monthStart: Date,
  type: "start" | "end"
) => {
  const monthKey = monthKeyFromDate(monthStart)
  const rows = await db.ranking_snapshots.findMany({
    where: {
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: type,
    },
    select: { position: true, user_id: true },
    orderBy: { position: "asc" },
  })
  const map: BaselinePositions = {}
  rows.forEach((row) => {
    map[row.position] = row.user_id
  })
  return map
}

const storeSnapshot = async (
  rankingId: number,
  monthStart: Date,
  type: "start" | "end",
  positions: BaselinePositions
) => {
  const monthKey = monthKeyFromDate(monthStart)
  await db.ranking_snapshots.deleteMany({
    where: {
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: type,
    },
  })

  const entries = Object.entries(positions)
  if (!entries.length) return

  const uniqueByUser = new Map<number, number>()
  for (const [position, userId] of entries) {
    const id = Number(userId)
    const pos = Number(position)
    if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(pos) || pos <= 0) {
      continue
    }
    const current = uniqueByUser.get(id)
    if (!current || pos < current) {
      uniqueByUser.set(id, pos)
    }
  }

  if (!uniqueByUser.size) return

  await db.ranking_snapshots.createMany({
    data: Array.from(uniqueByUser.entries()).map(([userId, position]) => ({
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: type,
      user_id: userId,
      position,
    })),
    skipDuplicates: true,
  })
}

const buildBaselineFromHints = async (
  rankingId: number,
  monthStart: Date,
  members: Array<{ user_id: number; position: number | null }>
) => {
  const { start, end } = monthRange(monthStart)
  const hints = await db.challenges.findMany({
    where: {
      ranking_id: rankingId,
      scheduled_for: { gte: start, lt: end },
    },
    select: {
      challenger_id: true,
      challenged_id: true,
      challenger_position_at_challenge: true,
      challenged_position_at_challenge: true,
    },
  })

  const minByUser: Record<number, number> = {}
  for (const hint of hints) {
    const challengerId = hint.challenger_id
    const challengedId = hint.challenged_id
    const challengerPos = hint.challenger_position_at_challenge ?? 0
    const challengedPos = hint.challenged_position_at_challenge ?? 0

    if (challengerId && challengerPos > 0) {
      if (!minByUser[challengerId] || challengerPos < minByUser[challengerId]) {
        minByUser[challengerId] = challengerPos
      }
    }
    if (challengedId && challengedPos > 0) {
      if (!minByUser[challengedId] || challengedPos < minByUser[challengedId]) {
        minByUser[challengedId] = challengedPos
      }
    }
  }

  if (!Object.keys(minByUser).length) {
    return {}
  }

  const fallbackOrder: Record<number, number> = {}
  members.forEach((member, index) => {
    fallbackOrder[member.user_id] = member.position ?? index + 1
  })

  const list = members
    .filter((member) => minByUser[member.user_id])
    .map((member) => ({
      userId: member.user_id,
      hint: minByUser[member.user_id],
      fallback: fallbackOrder[member.user_id] ?? Number.MAX_SAFE_INTEGER,
    }))

  list.sort(
    (a, b) =>
      a.hint - b.hint || a.fallback - b.fallback || a.userId - b.userId
  )

  const assigned: Record<number, boolean> = {}
  const baseline: BaselinePositions = {}
  let position = 1

  for (const item of list) {
    if (assigned[item.userId]) continue
    baseline[position++] = item.userId
    assigned[item.userId] = true
  }

  members.forEach((member) => {
    if (assigned[member.user_id]) return
    baseline[position++] = member.user_id
    assigned[member.user_id] = true
  })

  return baseline
}

const buildFallbackBaseline = (
  members: Array<{ user_id: number }>
): BaselinePositions => {
  const baseline: BaselinePositions = {}
  let position = 1
  members.forEach((member) => {
    baseline[position++] = member.user_id
  })
  return baseline
}

const evaluateBluePoints = async (
  rankingId: number,
  monthStart: Date,
  positions: Record<number, number>
) => {
  const evaluation = await getBluePointEvaluation({
    rankingId,
    monthStart,
    positionsByUser: positions,
  })

  await persistBluePointEvaluation(rankingId, evaluation.items)
}

const buildPositionsFromMembers = (
  members: Array<{ user_id: number; position: number | null }>
): BaselinePositions => {
  const sorted = [...members].sort((a, b) => {
    const posA = a.position ?? Number.MAX_SAFE_INTEGER
    const posB = b.position ?? Number.MAX_SAFE_INTEGER
    if (posA === posB) return a.user_id - b.user_id
    return posA - posB
  })

  const positions: BaselinePositions = {}
  sorted.forEach((member, index) => {
    positions[index + 1] = member.user_id
  })
  return positions
}

const positionByUserFromPositions = (positions: BaselinePositions) => {
  const map = new Map<number, number>()
  Object.entries(positions).forEach(([position, userId]) => {
    const normalizedPosition = Number(position)
    const normalizedUserId = Number(userId)
    if (
      Number.isFinite(normalizedPosition) &&
      normalizedPosition > 0 &&
      Number.isFinite(normalizedUserId) &&
      normalizedUserId > 0
    ) {
      map.set(normalizedUserId, normalizedPosition)
    }
  })
  return map
}

const applyAutomaticPenalties = (
  positions: BaselinePositions,
  penalties: Array<{ userId: number; positionsDown: number }>
) => {
  if (!penalties.length || !Object.keys(positions).length) {
    return {
      positions,
      applied: [] as Array<{
        userId: number
        previousPosition: number
        newPosition: number
        positionsDown: number
      }>,
    }
  }

  const memberCount = Object.keys(positions).length
  const simulator = new RankingSimulator(positions)
  const currentPositions = positionByUserFromPositions(positions)

  const orderedPenalties = penalties
    .map((penalty) => ({
      ...penalty,
      currentPosition:
        currentPositions.get(penalty.userId) ?? Number.MAX_SAFE_INTEGER,
    }))
    .filter((penalty) => penalty.currentPosition !== Number.MAX_SAFE_INTEGER)
    .sort((a, b) => {
      if (a.currentPosition === b.currentPosition) {
        return a.userId - b.userId
      }
      return a.currentPosition - b.currentPosition
    })

  orderedPenalties.forEach((penalty) => {
    simulator.applyPenalty(penalty.userId, penalty.positionsDown, memberCount)
  })

  const result = simulator.result()
  const finalPositionsByUser = positionByUserFromPositions(result)

  return {
    positions: result,
    applied: orderedPenalties.map((penalty) => ({
      userId: penalty.userId,
      previousPosition: penalty.currentPosition,
      newPosition:
        finalPositionsByUser.get(penalty.userId) ?? penalty.currentPosition,
      positionsDown: penalty.positionsDown,
    })),
  }
}

const buildAutomaticPenaltyLogs = (
  penalties: Array<{
    userId: number
    triggerMonths: [string, string]
  }>,
  appliedEntries: Array<{
    userId: number
    previousPosition: number
    newPosition: number
    positionsDown: number
  }>,
  membersById: Map<
    number,
    {
      user_id: number
      position: number | null
      is_access_challenge: boolean
      users: {
        first_name: string | null
        last_name: string | null
        nickname: string | null
      }
    }
  >
) =>
  penalties.map((penalty) => {
    const applied = appliedEntries.find((entry) => entry.userId === penalty.userId)
    const member = membersById.get(penalty.userId)
    const fullName = `${member?.users?.first_name ?? ""} ${member?.users?.last_name ?? ""}`.trim()
    const nickname = member?.users?.nickname?.trim() ?? ""
    const playerName = nickname || fullName || `Jogador ${penalty.userId}`
    const fromLabel = `${formatMonthYearPt(penalty.triggerMonths[0])} e ${formatMonthYearPt(
      penalty.triggerMonths[1]
    )}`
    const newPosition = applied?.newPosition ?? applied?.previousPosition ?? "-"
    return `${playerName} recebeu penalidade automatica de ${WALKOVER_PENALTY_POSITIONS} posicoes por 2 W.O. consecutivos (${fromLabel}); iniciara a proxima rodada na posicao ${newPosition}.`
  })

type SnapshotClient = Pick<typeof db, "ranking_snapshots">

const storeEndSnapshot = async (
  client: SnapshotClient,
  rankingId: number,
  monthStart: Date,
  positions: BaselinePositions
) => {
  const monthKey = monthKeyFromDate(monthStart)
  await client.ranking_snapshots.deleteMany({
    where: {
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: "end",
    },
  })

  if (!Object.keys(positions).length) return

  const uniqueByUser = new Map<number, number>()
  for (const [position, userId] of Object.entries(positions)) {
    const id = Number(userId)
    const pos = Number(position)
    if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(pos) || pos <= 0) {
      continue
    }
    const current = uniqueByUser.get(id)
    if (!current || pos < current) {
      uniqueByUser.set(id, pos)
    }
  }

  if (!uniqueByUser.size) return

  await client.ranking_snapshots.createMany({
    data: Array.from(uniqueByUser.entries()).map(([userId, position]) => ({
      ranking_id: rankingId,
      round_month: monthKey,
      snapshot_type: "end" as const,
      user_id: userId,
      position,
    })),
    skipDuplicates: true,
  })
}

type CloseRoundOptions = {
  manualOverride?: boolean
  preserveCurrentState?: boolean
  ignoreViolations?: boolean
  persistMemberships?: boolean
  recomputeBluePoints?: boolean
  closeStatus?: boolean
  closeGlobal?: boolean
}

export async function closeRound(
  rankingId: number,
  referenceMonth: string,
  actorId: number | null,
  options?: CloseRoundOptions
) {
  const monthStart = toMonthStart(referenceMonth)
  if (Number.isNaN(monthStart.getTime())) {
    throw new Error("Mes invalido.")
  }
  const monthKey = monthKeyFromDate(monthStart)

  const ranking = await db.rankings.findUnique({
    where: { id: rankingId },
    select: { id: true, slug: true },
  })

  if (!ranking) {
    throw new Error("Ranking nao encontrado.")
  }

  const members = await db.ranking_memberships.findMany({
    where: { ranking_id: rankingId },
    orderBy: { position: "asc" },
    select: {
      user_id: true,
      position: true,
      is_access_challenge: true,
      users: {
        select: { first_name: true, last_name: true, nickname: true },
      },
    },
  })

  if (!members.length) {
    return { log: [], violations: [], positions: {} }
  }

  const membersById = new Map(members.map((member) => [member.user_id, member]))
  const accessLimit = getAccessThreshold(ranking.slug) ?? null

  let baseline = await fetchSnapshot(rankingId, monthStart, "start")

  if (!Object.keys(baseline).length) {
    const previous = new Date(monthStart)
    previous.setMonth(previous.getMonth() - 1)
    baseline = await fetchSnapshot(rankingId, previous, "end")
  }

  if (!Object.keys(baseline).length) {
    baseline = await buildBaselineFromHints(
      rankingId,
      monthStart,
      members.map((member) => ({
        user_id: member.user_id,
        position: member.position ?? null,
      }))
    )
  }

  if (!Object.keys(baseline).length) {
    baseline = buildFallbackBaseline(
      members.map((member) => ({ user_id: member.user_id }))
    )
  }

  await storeSnapshot(rankingId, monthStart, "start", baseline)

  const manualOverrideFlag = options?.manualOverride === true
  const preserveCurrentState = options?.preserveCurrentState === true
  const manualOverrideMarker = await db.round_logs.findFirst({
    where: {
      ranking_id: rankingId,
      reference_month: monthKey,
      line_no: MANUAL_ORDER_LOG_LINE,
      message: MANUAL_ORDER_LOG_MESSAGE,
    },
    select: { id: true },
  })
  const ignoreViolations =
    options?.ignoreViolations === true || Boolean(manualOverrideMarker)
  const forceManualClose = manualOverrideFlag || preserveCurrentState
  const persistMemberships = options?.persistMemberships !== false
  const recomputeBluePoints = options?.recomputeBluePoints !== false
  const closeStatus = options?.closeStatus !== false
  const closeGlobal = options?.closeGlobal === true

  if (forceManualClose) {
    const finalPositions = buildPositionsFromMembers(
      members.map((member) => ({
        user_id: member.user_id,
        position: member.position ?? null,
      }))
    )
    const manualAutomaticPenalties = await getAutomaticWalkoverPenaltiesForRound(
      rankingId,
      referenceMonth,
      members.map((member) => member.user_id)
    )
    const manualPenaltyResult = applyAutomaticPenalties(
      finalPositions,
      manualAutomaticPenalties
    )
    const finalPositionsWithPenalties = manualPenaltyResult.positions
    const manualAutomaticPenaltyLogs = buildAutomaticPenaltyLogs(
      manualAutomaticPenalties,
      manualPenaltyResult.applied,
      membersById
    )

    await db.$transaction(async (tx) => {
      if (persistMemberships) {
        await applyMembershipPositions(tx, rankingId, finalPositionsWithPenalties)
      }

      await storeEndSnapshot(tx, rankingId, monthStart, finalPositionsWithPenalties)

      await tx.round_logs.deleteMany({
        where: {
          ranking_id: rankingId,
          reference_month: monthKey,
        },
      })

      await tx.round_logs.createMany({
        data: [
          {
            ranking_id: rankingId,
            reference_month: monthKey,
            line_no: 1,
            message: "Ranking fechado com ordem manual.",
          },
          ...manualAutomaticPenaltyLogs.map((message, index) => ({
            ranking_id: rankingId,
            reference_month: monthKey,
            line_no: index + 2,
            message,
          })),
        ],
      })

      if (closeStatus) {
        await tx.rounds.updateMany({
          where: closeGlobal
            ? {
                reference_month: monthKey,
                OR: [{ ranking_id: rankingId }, { ranking_id: null }],
              }
            : { reference_month: monthKey, ranking_id: rankingId },
          data: { status: "closed", closed_at: new Date() },
        })
      }
    })

    if (persistMemberships && recomputeBluePoints) {
      await evaluateBluePoints(
        rankingId,
        monthStart,
        Object.fromEntries(
          Object.entries(finalPositionsWithPenalties).map(([pos, userId]) => [
            Number(userId),
            Number(pos),
          ])
        )
      )
    }

    return {
      log: ["Ranking fechado com ordem manual.", ...manualAutomaticPenaltyLogs],
      violations: [],
      positions: finalPositionsWithPenalties,
      manualOverride: true,
    }
  }

  const baselineRanking = Object.entries(baseline)
    .map(([pos, userId]) => {
      const member = membersById.get(Number(userId))
      const fullName = `${member?.users?.first_name ?? ""} ${member?.users?.last_name ?? ""}`.trim()
      const nickname = member?.users?.nickname?.trim() ?? ""
      return {
        id: Number(userId),
        pos: Number(pos),
        name: nickname || fullName || `Jogador ${userId}`,
        first_name: member?.users?.first_name ?? null,
        last_name: member?.users?.last_name ?? null,
      }
    })
    .sort((a, b) => a.pos - b.pos)

  const { start, end } = monthRange(monthStart)

  const challenges = await db.challenges.findMany({
    where: {
      ranking_id: rankingId,
      status: "completed",
      ...challengesInPeriod(start, end),
    },
    orderBy: [{ played_at: "asc" }, { scheduled_for: "asc" }, { id: "asc" }],
    select: {
      id: true,
      challenger_id: true,
      challenged_id: true,
      winner: true,
      challenger_games: true,
      challenged_games: true,
      challenger_walkover: true,
      challenged_walkover: true,
      played_at: true,
      scheduled_for: true,
      challenger_position_at_challenge: true,
      challenged_position_at_challenge: true,
    },
  })

  const manualChallengeIds = new Set<number>()
  if (challenges.length) {
    const createdEvents = await db.challenge_events.findMany({
      where: {
        challenge_id: { in: challenges.map((challenge) => challenge.id) },
        event_type: "created",
      },
      select: {
        challenge_id: true,
        users: { select: { role: true } },
      },
    })

    createdEvents.forEach((event) => {
      if (event.users?.role === "admin") {
        manualChallengeIds.add(event.challenge_id)
      }
    })
  }

  const events: RankingRoundEvent[] = challenges.map((challenge, index) => {
    const challengerWo = Boolean(challenge.challenger_walkover)
    const challengedWo = Boolean(challenge.challenged_walkover)
    const resolvedWinner = resolveChallengeWinner({
      winner: challenge.winner,
      challenger_games: challenge.challenger_games,
      challenged_games: challenge.challenged_games,
      challenger_walkover: challenge.challenger_walkover,
      challenged_walkover: challenge.challenged_walkover,
    })
    const result: RankingRoundEvent["result"] =
      challengerWo && challengedWo
        ? "double_wo"
        : resolvedWinner === "challenger"
        ? "challenger_win"
        : resolvedWinner === "challenged"
        ? "challenger_loss"
        : "double_wo"

    const challengerMember = membersById.get(challenge.challenger_id)

    return {
      challengeId: challenge.id,
      challengerId: challenge.challenger_id,
      challengedId: challenge.challenged_id,
      result,
      isAccess: Boolean(challengerMember?.is_access_challenge),
      accessLimit: challengerMember?.is_access_challenge ? accessLimit : null,
      ignoreRules: manualChallengeIds.has(challenge.id),
      challengerSnapshot: challenge.challenger_position_at_challenge ?? null,
      challengedSnapshot: challenge.challenged_position_at_challenge ?? null,
      playedAt: challenge.played_at ?? null,
      sourceIndex: index,
    }
  })

  const resultado = atualizarRanking(
    baselineRanking,
    events,
    rankingConfig.maxPositionsUp
  )

  if (resultado.violacoes.length && !ignoreViolations) {
    return {
      log: resultado.logExplicativo,
      violations: resultado.violacoes,
      positions: baseline,
      manualOverride: false,
    }
  }

  const finalPositions: BaselinePositions = {}
  resultado.rankingAtualizado.forEach((row) => {
    const userId = Number(row.id)
    const position = Number(row.pos)
    if (userId > 0 && position > 0) {
      finalPositions[position] = userId
    }
  })

  const automaticPenalties = await getAutomaticWalkoverPenaltiesForRound(
    rankingId,
    referenceMonth,
    baselineRanking.map((row) => Number(row.id))
  )
  const penaltyResult = applyAutomaticPenalties(finalPositions, automaticPenalties)
  const penalizedPositions = penaltyResult.positions
  const automaticPenaltyLogs = buildAutomaticPenaltyLogs(
    automaticPenalties,
    penaltyResult.applied,
    membersById
  )

  await db.$transaction(async (tx) => {
    if (persistMemberships) {
      await applyMembershipPositions(tx, rankingId, penalizedPositions)
    }

    await storeEndSnapshot(tx, rankingId, monthStart, penalizedPositions)

    await tx.round_logs.deleteMany({
      where: {
        ranking_id: rankingId,
        reference_month: monthKey,
      },
    })

    const logMessages = [...resultado.logExplicativo, ...automaticPenaltyLogs]
    if (logMessages.length) {
      await tx.round_logs.createMany({
        data: logMessages.map((message, index) => ({
          ranking_id: rankingId,
          reference_month: monthKey,
          line_no: index + 1,
          message,
        })),
      })
    }

    if (closeStatus) {
      await tx.rounds.updateMany({
        where: closeGlobal
          ? {
              reference_month: monthKey,
              OR: [{ ranking_id: rankingId }, { ranking_id: null }],
            }
          : { reference_month: monthKey, ranking_id: rankingId },
        data: { status: "closed", closed_at: new Date() },
      })
    }
  })

  if (persistMemberships && recomputeBluePoints) {
    await evaluateBluePoints(
      rankingId,
      monthStart,
      Object.fromEntries(
        Object.entries(penalizedPositions).map(([pos, userId]) => [
          Number(userId),
          Number(pos),
        ])
      )
    )
  }

  return {
    log: [...resultado.logExplicativo, ...automaticPenaltyLogs],
    violations: ignoreViolations ? resultado.violacoes : [],
    positions: penalizedPositions,
    manualOverride: false,
  }
}

type RestoreSnapshotOptions = {
  preferEndSnapshot?: boolean
  persistMemberships?: boolean
}

export async function restoreSnapshot(
  rankingId: number,
  referenceMonth: string,
  options?: RestoreSnapshotOptions
) {
  const monthStart = toMonthStart(referenceMonth)
  if (Number.isNaN(monthStart.getTime())) {
    throw new Error("Mes invalido.")
  }

  let snapshot: BaselinePositions = {}
  let snapshotType: "start" | "end" = "start"

  if (options?.preferEndSnapshot) {
    snapshot = await fetchSnapshot(rankingId, monthStart, "end")
    snapshotType = "end"
  }

  if (!Object.keys(snapshot).length) {
    snapshot = await fetchSnapshot(rankingId, monthStart, "start")
    snapshotType = "start"
  }

  if (!Object.keys(snapshot).length) {
    throw new Error("Snapshot nao encontrado.")
  }

  if (options?.persistMemberships !== false) {
    await db.$transaction(async (tx) => {
      await applyMembershipPositions(tx, rankingId, snapshot)
    })
  }

  return { positions: snapshot, snapshotType }
}

type RolloverOptions = {
  skipRecalculate?: boolean
  targetMonth?: Date
  includeAll?: boolean
}

export async function rolloverRound(
  rankingId: number,
  referenceMonth: string,
  actorId: number | null,
  options?: RolloverOptions
) {
  const monthStart = toMonthStart(referenceMonth)
  if (Number.isNaN(monthStart.getTime())) {
    throw new Error("Mes invalido.")
  }
  const monthKey = monthKeyFromDate(monthStart)
  if (options?.targetMonth) {
    const diff = monthDiff(monthStart, options.targetMonth)
    if (diff < 1) {
      throw new Error("O mes de abertura deve ser posterior ao mes atual.")
    }
  }
  const nextMonth = options?.targetMonth ?? nextActiveMonth(monthStart)
  const monthOffset = Math.max(1, monthDiff(monthStart, nextMonth))
  const nextMonthKey = monthKeyFromDate(nextMonth)

  const targetIds = await rolloverTargetIds(rankingId, options?.includeAll)

  if (!options?.skipRecalculate) {
    const violations: Array<{ rankingId: number; issues: string[] }> = []
    for (const targetRankingId of targetIds) {
      const result = await closeRound(
        targetRankingId,
        referenceMonth,
        actorId,
        {
          manualOverride: true,
          preserveCurrentState: true,
          recomputeBluePoints: false,
        }
      )
      if (result.violations.length) {
        violations.push({
          rankingId: targetRankingId,
          issues: result.violations,
        })
      }
    }

    if (violations.length) {
      const summary = violations
        .map(
          (item) =>
            `Ranking ${item.rankingId}: ${item.issues.join(", ")}`
        )
        .join(" | ")
      throw new Error(`Falha ao recalcular o ranking. ${summary}`)
    }
  }

  const baseNext = new Date(`${referenceMonth}-01T00:00:00`)
  baseNext.setMonth(baseNext.getMonth() + monthOffset)
  const defaultBlueStart = new Date(baseNext)
  defaultBlueStart.setHours(7, 0, 0, 0)
  const defaultBlueEnd = new Date(baseNext)
  defaultBlueEnd.setHours(23, 59, 0, 0)
  const defaultOpenStart = new Date(baseNext)
  defaultOpenStart.setDate(defaultOpenStart.getDate() + 1)
  defaultOpenStart.setHours(7, 0, 0, 0)
  const defaultOpenEnd = new Date(baseNext)
  defaultOpenEnd.setDate(defaultOpenEnd.getDate() + 2)
  defaultOpenEnd.setHours(23, 59, 0, 0)
  const defaultDeadline = new Date(baseNext)
  defaultDeadline.setHours(23, 59, 0, 0)

  for (const targetRankingId of targetIds) {
    const sourceRound =
      (await db.rounds.findFirst({
        where: { ranking_id: targetRankingId, reference_month: monthKey },
      })) ??
      (await db.rounds.findFirst({
        where: { ranking_id: null, reference_month: monthKey },
      }))

    if (sourceRound?.id) {
      const shouldCloseGlobal = options?.includeAll === true
      const shouldClose = sourceRound.ranking_id !== null || shouldCloseGlobal
      if (shouldClose) {
        await db.rounds.update({
          where: { id: sourceRound.id },
          data: { status: "closed", closed_at: new Date() },
        })
      }
    }

    const nextBlueStart =
      shiftMonth(sourceRound?.blue_point_opens_at, monthOffset) ?? defaultBlueStart
    const nextBlueEnd =
      shiftMonth(sourceRound?.blue_point_closes_at, monthOffset) ?? defaultBlueEnd
    const nextOpenStart =
      shiftMonth(sourceRound?.open_challenges_at, monthOffset) ?? defaultOpenStart
    const nextOpenEnd =
      shiftMonth(sourceRound?.open_challenges_end_at, monthOffset) ?? defaultOpenEnd
    const nextDeadline =
      shiftMonth(sourceRound?.matches_deadline, monthOffset) ?? defaultDeadline
    const nextFeaturedMatch =
      shiftMonth(sourceRound?.featured_match_at, monthOffset)
    const nextRoundOpens =
      shiftMonth(sourceRound?.round_opens_at, monthOffset)

    const title =
      sourceRound?.title?.trim() ||
      `Rodada ${baseNext.toLocaleDateString("pt-BR", {
        month: "long",
        year: "numeric",
      })}`

    const existingNext = await db.rounds.findFirst({
      where: { ranking_id: targetRankingId, reference_month: nextMonthKey },
      select: { id: true },
    })

    const data = {
      title,
      reference_month: nextMonthKey,
      ranking_id: targetRankingId,
      round_opens_at: nextRoundOpens ?? null,
      blue_point_opens_at: nextBlueStart,
      blue_point_closes_at: nextBlueEnd,
      open_challenges_at: nextOpenStart,
      open_challenges_end_at: nextOpenEnd,
      matches_deadline: nextDeadline,
      featured_challenger_id: null,
      featured_challenged_id: null,
      featured_match_at: nextFeaturedMatch ?? null,
      featured_result: null,
      updated_by: actorId ?? null,
      status: "open" as const,
      closed_at: null,
    }

    if (existingNext) {
      await db.rounds.update({ where: { id: existingNext.id }, data })
    } else {
      await db.rounds.create({ data })
    }
  }
}

// ---------------------------------------------------------------------------
// Fluxo do mês (confirmado em 02/12/2026):
// Atualizar (prévia, sem gravar) → Salvar → ajustes manuais → Fechar mês.
// Ver docs/superpowers/specs/2026-12-02-ranking-calculo-e-fluxo-design.md
// ---------------------------------------------------------------------------

export class MonthFlowError extends Error {}

const utcMonthValue = (value: Date) =>
  `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`

type NamedUser = {
  first_name: string | null
  last_name: string | null
  nickname: string | null
}

const displayName = (user: NamedUser | null | undefined, userId: number) => {
  const nickname = user?.nickname?.trim() ?? ""
  const fullName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim()
  return nickname || fullName || `Jogador ${userId}`
}

export async function resolveOpenMonthValue(rankingId: number) {
  const openRankingRound = await db.rounds.findFirst({
    where: { status: "open", ranking_id: rankingId },
    select: { reference_month: true },
    orderBy: { reference_month: "desc" },
  })
  const openGlobalRound = openRankingRound
    ? null
    : await db.rounds.findFirst({
        where: { status: "open", ranking_id: null },
        select: { reference_month: true },
        orderBy: { reference_month: "desc" },
      })
  const reference =
    openRankingRound?.reference_month ?? openGlobalRound?.reference_month
  return reference ? utcMonthValue(reference) : null
}

export async function isOpenMonth(rankingId: number, referenceMonth: string) {
  const openMonth = await resolveOpenMonthValue(rankingId)
  return !openMonth || openMonth === referenceMonth
}

export async function isMonthSaved(rankingId: number, monthStart: Date) {
  const count = await db.ranking_snapshots.count({
    where: {
      ranking_id: rankingId,
      round_month: monthKeyFromDate(monthStart),
      snapshot_type: "end",
    },
  })
  return count > 0
}

const parseMonth = (referenceMonth: string) => {
  const monthStart = toMonthStart(referenceMonth)
  if (Number.isNaN(monthStart.getTime())) {
    throw new MonthFlowError("Mes invalido.")
  }
  return { monthStart, monthKey: monthKeyFromDate(monthStart) }
}

const loadMonthCalculation = async (rankingId: number, referenceMonth: string) => {
  const { monthStart, monthKey } = parseMonth(referenceMonth)

  const ranking = await db.rankings.findUnique({
    where: { id: rankingId },
    select: { id: true, slug: true, name: true },
  })
  if (!ranking) {
    throw new MonthFlowError("Ranking nao encontrado.")
  }

  const memberships = await db.ranking_memberships.findMany({
    where: { ranking_id: rankingId },
    select: {
      id: true,
      user_id: true,
      position: true,
      is_suspended: true,
      is_access_challenge: true,
      users: { select: { first_name: true, last_name: true, nickname: true } },
    },
  })

  const startRows = await db.ranking_snapshots.findMany({
    where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "start" },
    select: { user_id: true, position: true },
  })
  const firstEndRow = await db.ranking_snapshots.findFirst({
    where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "end" },
    select: { created_at: true },
    orderBy: { created_at: "asc" },
  })

  const { start, end } = monthRange(monthStart)
  const challenges = await db.challenges.findMany({
    where: {
      ranking_id: rankingId,
      status: { in: ["completed", "scheduled", "accepted"] },
      ...challengesInPeriod(start, end),
    },
    orderBy: [{ played_at: "asc" }, { scheduled_for: "asc" }, { id: "asc" }],
    select: {
      id: true,
      status: true,
      winner: true,
      challenger_id: true,
      challenged_id: true,
      challenger_games: true,
      challenged_games: true,
      challenger_walkover: true,
      challenged_walkover: true,
      challenger_position_at_challenge: true,
      challenged_position_at_challenge: true,
      played_at: true,
      scheduled_for: true,
    },
  })

  const adminCreatedIds = new Set<number>()
  if (challenges.length) {
    const createdEvents = await db.challenge_events.findMany({
      where: {
        challenge_id: { in: challenges.map((challenge) => challenge.id) },
        event_type: "created",
      },
      select: { challenge_id: true, users: { select: { role: true } } },
    })
    createdEvents.forEach((event) => {
      if (event.users?.role === "admin") adminCreatedIds.add(event.challenge_id)
    })
  }

  const { events, autoWalkoverIds } = buildMonthEvents(challenges, {
    accessByUser: new Map(
      memberships.map((member) => [member.user_id, member.is_access_challenge])
    ),
    accessLimit: getAccessThreshold(ranking.slug) ?? null,
    adminCreatedIds,
  })
  const autoWalkoverSet = new Set(autoWalkoverIds)
  const autoChallenges = challenges.filter((challenge) => autoWalkoverSet.has(challenge.id))

  const members: MonthMember[] = memberships.map((member) => ({
    userId: member.user_id,
    membershipId: member.id,
    isSuspended: Boolean(member.is_suspended),
    position: member.position ?? null,
  }))
  const startSnapshot = startRows.map((row) => ({ userId: row.user_id, position: row.position }))

  const penalties = await getAutomaticWalkoverPenaltiesForRound(
    rankingId,
    referenceMonth,
    buildStartOrder(startSnapshot, members),
    walkoversFromChallenges(
      autoChallenges.map((challenge) => ({
        ...challenge,
        challenger_walkover: true,
        challenged_walkover: true,
      }))
    )
  )

  const result = calcularRankingDoMes({
    start: startSnapshot,
    members,
    events,
    penalizedUserIds: penalties.map((penalty) => penalty.userId),
    maxPositionsUp: rankingConfig.maxPositionsUp,
  })

  const userById = new Map(memberships.map((member) => [member.user_id, member.users]))
  const nameOf = (userId: number) => displayName(userById.get(userId), userId)

  return {
    ranking,
    monthStart,
    monthKey,
    hasStartSnapshot: startRows.length > 0,
    saved: Boolean(firstEndRow),
    autoChallenges,
    penalties,
    result,
    order: [...result.active, ...result.suspended],
    nameOf,
  }
}

type MonthCalculation = Awaited<ReturnType<typeof loadMonthCalculation>>

const penaltyReasonText = (
  penalty: MonthCalculation["penalties"][number],
  referenceMonth: string
) =>
  penalty.reasons
    .map((reason) =>
      reason === "consecutive"
        ? `2 W.O. em rodadas seguidas (${formatMonthYearPt(penalty.triggerMonths[0])} e ${formatMonthYearPt(penalty.triggerMonths[1])})`
        : `3 W.O. em ${referenceMonth.slice(0, 4)}`
    )
    .join(" e ")

const monthLogLines = (calc: MonthCalculation, referenceMonth: string) => {
  const positionOf = (userId: number) => calc.result.active.indexOf(userId) + 1
  return [
    ...calc.result.log,
    ...calc.penalties.map(
      (penalty) =>
        `${calc.nameOf(penalty.userId)} perdeu ${WALKOVER_PENALTY_POSITIONS} posicoes por ${penaltyReasonText(penalty, referenceMonth)}; termina o mes na posicao ${positionOf(penalty.userId) || "-"}.`
    ),
    ...calc.autoChallenges.map(
      (challenge) =>
        `Desafio ${challenge.id}: ${calc.nameOf(challenge.challenger_id)} x ${calc.nameOf(challenge.challenged_id)} sem resultado, registrado como W.O. duplo ao salvar o ranking do mes.`
    ),
  ]
}

export type MonthPreview = {
  month: string
  saved: boolean
  rows: Array<{ userId: number; name: string; startPosition: number | null; newPosition: number }>
  suspended: Array<{ userId: number; name: string }>
  autoWalkovers: Array<{ challengeId: number; challengerName: string; challengedName: string }>
  penalties: Array<{ userId: number; name: string; reason: string; newPosition: number | null }>
  log: string[]
  violations: string[]
  order: number[]
}

export async function previewMonth(
  rankingId: number,
  referenceMonth: string
): Promise<MonthPreview> {
  const calc = await loadMonthCalculation(rankingId, referenceMonth)
  const startPosition = new Map(
    calc.result.startOrder.map((userId, index) => [userId, index + 1])
  )
  return {
    month: referenceMonth,
    saved: calc.saved,
    rows: calc.result.active.map((userId, index) => ({
      userId,
      name: calc.nameOf(userId),
      startPosition: startPosition.get(userId) ?? null,
      newPosition: index + 1,
    })),
    suspended: calc.result.suspended.map((userId) => ({ userId, name: calc.nameOf(userId) })),
    autoWalkovers: calc.autoChallenges.map((challenge) => ({
      challengeId: challenge.id,
      challengerName: calc.nameOf(challenge.challenger_id),
      challengedName: calc.nameOf(challenge.challenged_id),
    })),
    penalties: calc.penalties.map((penalty) => ({
      userId: penalty.userId,
      name: calc.nameOf(penalty.userId),
      reason: penaltyReasonText(penalty, referenceMonth),
      newPosition: calc.result.active.indexOf(penalty.userId) + 1 || null,
    })),
    log: monthLogLines(calc, referenceMonth),
    violations: calc.result.violations,
    order: calc.order,
  }
}

const positionsFromOrder = (order: number[]): BaselinePositions =>
  Object.fromEntries(order.map((userId, index) => [index + 1, userId]))

export async function saveMonth(
  rankingId: number,
  referenceMonth: string,
  actorId: number | null,
  expectedOrder: number[]
) {
  if (!(await isOpenMonth(rankingId, referenceMonth))) {
    throw new MonthFlowError("Salvar so esta disponivel para o mes aberto.")
  }
  const calc = await loadMonthCalculation(rankingId, referenceMonth)
  const block = saveBlockReason({
    saved: calc.saved,
    violations: calc.result.violations,
    expectedOrder,
    computedOrder: calc.order,
  })
  if (block) throw new MonthFlowError(block)

  // Mesma hora no fim do mês e nos W.O. automáticos: o Fechar mês compara as
  // alterações dos desafios com esta hora.
  const savedAt = new Date()
  const logLines = monthLogLines(calc, referenceMonth)

  await db.$transaction(
    async (tx) => {
      const alreadySaved = await tx.ranking_snapshots.count({
        where: { ranking_id: rankingId, round_month: calc.monthKey, snapshot_type: "end" },
      })
      if (alreadySaved) {
        throw new MonthFlowError(
          saveBlockReason({ saved: true, violations: [], expectedOrder: [], computedOrder: [] })!
        )
      }

      if (!calc.hasStartSnapshot) {
        await tx.ranking_snapshots.createMany({
          data: calc.result.startOrder.map((userId, index) => ({
            ranking_id: rankingId,
            round_month: calc.monthKey,
            snapshot_type: "start" as const,
            user_id: userId,
            position: index + 1,
          })),
          skipDuplicates: true,
        })
      }

      for (const challenge of calc.autoChallenges) {
        const updated = await tx.challenges.updateMany({
          where: { id: challenge.id, status: { in: ["scheduled", "accepted"] } },
          data: {
            status: "completed",
            winner: null,
            challenger_walkover: true,
            challenged_walkover: true,
            played_at: challenge.scheduled_for,
            result_reported_at: savedAt,
            updated_at: savedAt,
          },
        })
        if (updated.count !== 1) {
          throw new MonthFlowError(
            saveBlockReason({ saved: false, violations: [], expectedOrder: [0], computedOrder: [] })!
          )
        }
        await tx.challenge_events.create({
          data: {
            challenge_id: challenge.id,
            event_type: "updated",
            payload: {
              automatic_double_walkover: true,
              reason: "Sem resultado quando o ranking do mes foi salvo.",
            },
            created_by: actorId,
          },
        })
      }

      await applyMembershipPositions(tx, rankingId, positionsFromOrder(calc.order))

      await tx.ranking_snapshots.createMany({
        data: calc.order.map((userId, index) => ({
          ranking_id: rankingId,
          round_month: calc.monthKey,
          snapshot_type: "end" as const,
          user_id: userId,
          position: index + 1,
          created_at: savedAt,
        })),
      })

      await tx.round_logs.deleteMany({
        where: { ranking_id: rankingId, reference_month: calc.monthKey },
      })
      if (logLines.length) {
        await tx.round_logs.createMany({
          data: logLines.map((message, index) => ({
            ranking_id: rankingId,
            reference_month: calc.monthKey,
            line_no: index + 1,
            message,
          })),
        })
      }
    },
    { timeout: 60_000 }
  )

  await evaluateBluePoints(
    rankingId,
    calc.monthStart,
    Object.fromEntries(calc.order.map((userId, index) => [userId, index + 1]))
  )

  return {
    autoWalkovers: calc.autoChallenges.length,
    penalties: calc.penalties.length,
  }
}

export async function restoreMonth(rankingId: number, referenceMonth: string) {
  if (!(await isOpenMonth(rankingId, referenceMonth))) {
    throw new MonthFlowError("Restaurar so esta disponivel para o mes aberto.")
  }
  const { monthKey } = parseMonth(referenceMonth)

  const memberships = await db.ranking_memberships.findMany({
    where: { ranking_id: rankingId },
    select: { id: true, user_id: true, position: true, is_suspended: true },
  })
  const startRows = await db.ranking_snapshots.findMany({
    where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "start" },
    select: { user_id: true, position: true },
  })
  const result = calcularRankingDoMes({
    start: startRows.map((row) => ({ userId: row.user_id, position: row.position })),
    members: memberships.map((member) => ({
      userId: member.user_id,
      membershipId: member.id,
      isSuspended: Boolean(member.is_suspended),
      position: member.position ?? null,
    })),
    events: [],
    penalizedUserIds: [],
    maxPositionsUp: rankingConfig.maxPositionsUp,
  })

  await db.$transaction(async (tx) => {
    await applyMembershipPositions(
      tx,
      rankingId,
      positionsFromOrder([...result.active, ...result.suspended])
    )
    await tx.ranking_snapshots.deleteMany({
      where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "end" },
    })
    await tx.round_logs.deleteMany({
      where: { ranking_id: rankingId, reference_month: monthKey },
    })
  })
}

const rolloverTargetIds = async (rankingId: number, includeAll?: boolean) => {
  const rankings = await db.rankings.findMany({ select: { id: true, slug: true } })
  const slugMap = new Map(rankings.map((row) => [row.slug, row.id]))
  return Array.from(
    new Set(
      includeAll
        ? [
            rankingId,
            slugMap.get("ranking-masculino"),
            slugMap.get("ranking-feminino"),
            slugMap.get("ranking-master-45"),
          ].filter((value): value is number => typeof value === "number")
        : [rankingId]
    )
  )
}

export async function closeMonth(
  rankingId: number,
  referenceMonth: string,
  actorId: number | null,
  options: { targetMonth?: Date; includeAll?: boolean }
) {
  const { monthStart, monthKey } = parseMonth(referenceMonth)
  const { start, end } = monthRange(monthStart)
  const targetIds = await rolloverTargetIds(rankingId, options.includeAll)

  const problems: string[] = []
  for (const targetId of targetIds) {
    const ranking = await db.rankings.findUnique({
      where: { id: targetId },
      select: { name: true },
    })
    const firstEndRow = await db.ranking_snapshots.findFirst({
      where: { ranking_id: targetId, round_month: monthKey, snapshot_type: "end" },
      select: { created_at: true },
      orderBy: { created_at: "asc" },
    })
    const changedAfterSave = firstEndRow?.created_at
      ? (
          await db.challenges.findMany({
            where: {
              ranking_id: targetId,
              ...challengesInPeriod(start, end),
              updated_at: { gt: firstEndRow.created_at },
            },
            select: { id: true },
            orderBy: { id: "asc" },
          })
        ).map((row) => row.id)
      : []
    const reason = closeBlockReason({
      rankingName: ranking?.name ?? `Ranking ${targetId}`,
      saved: Boolean(firstEndRow),
      changedAfterSave,
    })
    if (reason) problems.push(reason)
  }

  if (problems.length) {
    throw new MonthFlowError(problems.join("\n"))
  }

  await rolloverRound(rankingId, referenceMonth, actorId, {
    skipRecalculate: true,
    targetMonth: options.targetMonth,
    includeAll: options.includeAll,
  })
}
