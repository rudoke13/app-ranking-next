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
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import {
  accessFromCreatedEvent,
  buildMonthEvents,
  closeBlockReason,
  describeMonthGames,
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

// Fecha a rodada do mês e abre a próxima, sem recalcular (o cálculo é feito
// no Salvar; ver closeMonth).
type RolloverOptions = {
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

// Mês salvo e ainda aberto: só nele existe Restaurar.
export async function isSavedOpenMonth(rankingId: number, monthStart: Date) {
  const [saved, open] = await Promise.all([
    isMonthSaved(rankingId, monthStart),
    isOpenMonth(rankingId, utcMonthValue(monthStart)),
  ])
  return { monthSaved: saved, monthOpen: open }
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
  const accessByChallenge = new Map<number, boolean>()
  if (challenges.length) {
    const createdEvents = await db.challenge_events.findMany({
      where: {
        challenge_id: { in: challenges.map((challenge) => challenge.id) },
        event_type: "created",
      },
      select: { challenge_id: true, payload: true, users: { select: { role: true } } },
    })
    createdEvents.forEach((event) => {
      if (event.users?.role === "admin") adminCreatedIds.add(event.challenge_id)
      const access = accessFromCreatedEvent(event.payload)
      if (access !== null) accessByChallenge.set(event.challenge_id, access)
    })
  }

  const { events, autoWalkoverIds } = buildMonthEvents(challenges, {
    accessByUser: new Map(
      memberships.map((member) => [member.user_id, member.is_access_challenge])
    ),
    accessByChallenge,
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

  const userById = new Map(memberships.map((member) => [member.user_id, member.users]))
  const nameOf = (userId: number) => displayName(userById.get(userId), userId)

  const result = calcularRankingDoMes({
    start: startSnapshot,
    members,
    events,
    penalizedUserIds: penalties.map((penalty) => penalty.userId),
    maxPositionsUp: rankingConfig.maxPositionsUp,
    names: new Map(memberships.map((member) => [member.user_id, nameOf(member.user_id)])),
  })

  return {
    ranking,
    monthStart,
    monthKey,
    hasStartSnapshot: startRows.length > 0,
    saved: Boolean(firstEndRow),
    autoChallenges,
    events,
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
    ...describeMonthGames(calc.events, { finalPosition: (userId) => positionOf(userId) || null, nameOf: calc.nameOf }),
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

// Chave do advisory lock do Salvar; os desafios usam (rankingId, userId) e
// (-rankingId, userId), que nunca chegam neste número.
const MONTH_SAVE_LOCK_NAMESPACE = -2_100_000_000

export async function saveMonth(
  rankingId: number,
  referenceMonth: string,
  actorId: number | null,
  expectedOrder: number[]
) {
  if (!(await isOpenMonth(rankingId, referenceMonth))) {
    throw new MonthFlowError("Salvar so esta disponivel para o mes aberto.")
  }
  // Hora do Salvar ANTES de ler os desafios: o que mudar durante a leitura
  // fica com updated_at depois desta hora e o Fechar mês percebe.
  const savedAt = new Date()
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
  const logLines = monthLogLines(calc, referenceMonth)

  await db.$transaction(
    async (tx) => {
      // Um Salvar por ranking de cada vez: no clique duplo, o segundo espera o
      // primeiro terminar e recusa com "ja foi salvo".
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(CAST(${MONTH_SAVE_LOCK_NAMESPACE} AS integer), CAST(${rankingId} AS integer))`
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
            // Alterado ou criado depois do Salvar, ou ainda sem resultado
            // (o Salvar converte os pendentes; pendente agora e novo no mes).
            where: {
              ranking_id: targetId,
              ...challengesInPeriod(start, end),
              OR: [
                { updated_at: { gt: firstEndRow.created_at } },
                { created_at: { gt: firstEndRow.created_at } },
                { status: { in: ["scheduled", "accepted"] } },
              ],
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

  // R9 (02/12/2026): o desafio de acesso vale só na rodada em que o jogador
  // entrou; com a rodada fechada, quem estava nela (foto do Salvar) perde o
  // acesso. Quem entrou depois do Salvar leva o acesso para a rodada seguinte.
  const inMonth = await db.ranking_snapshots.findMany({
    where: { ranking_id: { in: targetIds }, round_month: monthKey, snapshot_type: "end" },
    select: { ranking_id: true, user_id: true },
  })

  await rolloverRound(rankingId, referenceMonth, actorId, {
    targetMonth: options.targetMonth,
    includeAll: options.includeAll,
  })

  const clear = targetIds
    .map((targetId) => ({
      ranking_id: targetId,
      user_id: { in: inMonth.filter((row) => row.ranking_id === targetId).map((row) => row.user_id) },
    }))
    .filter((condition) => condition.user_id.in.length)
  if (clear.length) {
    await db.ranking_memberships.updateMany({
      where: { is_access_challenge: true, OR: clear },
      data: { is_access_challenge: false },
    })
  }
}

// Modo edição depois do Salvar: muda o resultado do mês (foto de fim) no lugar,
// sem apagar e recriar, para manter a hora do Salvar (usada pelo Fechar mês).
export async function updateSavedMonthOrder(
  rankingId: number,
  monthStart: Date,
  order: number[]
) {
  if (!order.length) return
  const monthKey = monthKeyFromDate(monthStart)
  const values = Prisma.join(
    order.map((userId, index) => Prisma.sql`(${userId}::int, ${index + 1}::int)`)
  )
  await db.$transaction(async (tx) => {
    await tx.$executeRaw(
      Prisma.sql`
        UPDATE ranking_snapshots AS rs
        SET position = src.position
        FROM (VALUES ${values}) AS src(user_id, position)
        WHERE rs.ranking_id = ${rankingId}
          AND rs.round_month = ${monthKey}
          AND rs.snapshot_type = 'end'
          AND rs.user_id = src.user_id
      `
    )
    await tx.ranking_snapshots.createMany({
      data: order.map((userId, index) => ({
        ranking_id: rankingId,
        round_month: monthKey,
        snapshot_type: "end" as const,
        user_id: userId,
        position: index + 1,
      })),
      skipDuplicates: true,
    })
  })
  await evaluateBluePoints(
    rankingId,
    monthStart,
    Object.fromEntries(order.map((userId, index) => [userId, index + 1]))
  )
}
