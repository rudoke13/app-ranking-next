import { formatMonthYearPt, monthKeyFromDate } from "@/lib/date"
import { closeAllProblem, monthLabel } from "@/lib/domain/round-schedule"
import { findOpenRound, isOpenMonthValue, openDueRounds } from "@/lib/domain/round-lifecycle"
import { db } from "@/lib/db"
import { Prisma } from "@prisma/client"
import {
  evaluateBluePointAfterRound,
  persistBluePointEvaluation,
  type BluePointEvaluationItem,
} from "@/lib/domain/blue-point"
import { withoutManualChanges } from "@/lib/domain/blue-point-rule"
import { restoreRoundBluePoints } from "@/lib/domain/blue-point-record"
import { autoWalkoverChallengeIds, undoAutoWalkoverData } from "@/lib/domain/auto-walkover"
import {
  rankingConfig,
  getAccessThreshold,
} from "@/lib/domain/ranking"
import { diffPositions, logAction, readPositions } from "@/lib/domain/admin-log"
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import {
  accessFromCreatedEvent,
  buildMonthEvents,
  licenseReturnFromCreatedEvent,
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

// Quem teve o ponto azul dado ou tirado à mão depois do Salvar da rodada
// (ação blue_point_set depois da foto de fim). Modo edição e Fechar mantêm a
// escolha do admin (spec 2026-12-04-blocos-6-7, A1 e A2).
const manualBlueAfterSave = async (rankingId: number, monthKey: Date): Promise<Set<number>> => {
  const firstEndRow = await db.ranking_snapshots.findFirst({
    where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "end" },
    select: { created_at: true },
    orderBy: { created_at: "asc" },
  })
  const savedAt = firstEndRow?.created_at
  if (!savedAt) return new Set()
  const rows = await db.admin_actions.findMany({
    where: { action: "blue_point_set", ranking_id: rankingId, created_at: { gt: savedAt } },
    select: { target_user_id: true },
  })
  return new Set(rows.map((row) => row.target_user_id).filter((id): id is number => id !== null))
}

const evaluateBluePoints = async (
  rankingId: number,
  monthStart: Date,
  positions: Record<number, number>
) => {
  // A rodada salva conta para os 2 seguidos (spec 2026-12-04-blocos-6-7, A1).
  const evaluation = await evaluateBluePointAfterRound({
    rankingId,
    roundMonth: monthStart,
    endPositions: positions,
  })

  await persistBluePointEvaluation(rankingId, evaluation.items)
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
  const openRound = await findOpenRound(rankingId)
  return openRound ? utcMonthValue(openRound.referenceMonth) : null
}

// Sem rodada aberta, nenhum mês está aberto (spec 2026-12-04, R9).
export async function isOpenMonth(rankingId: number, referenceMonth: string) {
  return isOpenMonthValue(await resolveOpenMonthValue(rankingId), referenceMonth)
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
    throw new MonthFlowError("Mês inválido.")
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
    throw new MonthFlowError("Ranking não encontrado.")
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
      rounds: { select: { reference_month: true } },
    },
  })

  const adminCreatedIds = new Set<number>()
  const accessByChallenge = new Map<number, boolean>()
  const licenseReturnIds = new Set<number>()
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
      if (licenseReturnFromCreatedEvent(event.payload)) licenseReturnIds.add(event.challenge_id)
    })
  }

  const { events, autoWalkoverIds } = buildMonthEvents(challenges, {
    accessByUser: new Map(
      memberships.map((member) => [member.user_id, member.is_access_challenge])
    ),
    accessByChallenge,
    accessLimit: getAccessThreshold(ranking.slug) ?? null,
    adminCreatedIds,
    licenseReturnIds,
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
        `${calc.nameOf(penalty.userId)} perdeu ${WALKOVER_PENALTY_POSITIONS} posições por ${penaltyReasonText(penalty, referenceMonth)}; termina o mês na posição ${positionOf(penalty.userId) || "-"}.`
    ),
    ...calc.autoChallenges.map(
      (challenge) =>
        `Desafio ${challenge.id}: ${calc.nameOf(challenge.challenger_id)} x ${calc.nameOf(challenge.challenged_id)} sem resultado, registrado como W.O. duplo ao salvar o ranking do mês.`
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
    throw new MonthFlowError("Salvar só está disponível para o mês aberto.")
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
              reason: "Sem resultado quando o ranking do mês foi salvo.",
            },
            created_by: actorId,
          },
        })
      }

      const positionsBefore = await readPositions(tx, [rankingId])
      await applyMembershipPositions(tx, rankingId, positionsFromOrder(calc.order))
      // Registro (spec 2026-12-04-historico-acoes): o Salvar e as posições do
      // resultado; o jogador não vê como "fora do fechamento".
      await logAction(tx, {
        action: "month_saved",
        actorId,
        rankingId,
        roundMonth: calc.monthKey,
        details: { month: referenceMonth, autoWalkovers: calc.autoChallenges.map((challenge) => challenge.id) },
        positions: diffPositions(positionsBefore, await readPositions(tx, [rankingId])),
      })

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

export async function restoreMonth(rankingId: number, referenceMonth: string, actorId: number | null = null) {
  if (!(await isOpenMonth(rankingId, referenceMonth))) {
    throw new MonthFlowError("Restaurar só está disponível para o mês aberto.")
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
  const { start, end } = monthRange(monthKey)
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
    // Mesma trava do Salvar: dois Restaurar (ou Restaurar e Salvar) da categoria
    // ao mesmo tempo rodam um depois do outro.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(CAST(${MONTH_SAVE_LOCK_NAMESPACE} AS integer), CAST(${rankingId} AS integer))`
    const positionsBefore = await readPositions(tx, [rankingId])
    await applyMembershipPositions(
      tx,
      rankingId,
      positionsFromOrder([...result.active, ...result.suspended])
    )
    const positions = diffPositions(positionsBefore, await readPositions(tx, [rankingId]))
    const removedEnds = await tx.ranking_snapshots.deleteMany({
      where: { ranking_id: rankingId, round_month: monthKey, snapshot_type: "end" },
    })
    await tx.round_logs.deleteMany({
      where: { ranking_id: rankingId, reference_month: monthKey },
    })
    // O Salvar trocou o ponto azul pelo da próxima rodada: volta o desta rodada,
    // lido do registro da abertura (spec 2026-12-04-blocos-6-7, A1).
    await restoreRoundBluePoints(tx, rankingId, monthKey)
    // W.O. automáticos do Salvar voltam a "sem resultado" (6.9).
    const doubleWalkovers = await tx.challenges.findMany({
      where: {
        ranking_id: rankingId,
        status: "completed",
        challenger_walkover: true,
        challenged_walkover: true,
        ...challengesInPeriod(start, end),
      },
      select: { id: true },
    })
    const automatic = await autoWalkoverChallengeIds(tx, doubleWalkovers.map((row) => row.id))
    const undoneAt = new Date()
    const autoWalkoversUndone: number[] = []
    for (const challengeId of [...automatic].sort((a, b) => a - b)) {
      const undone = await tx.challenges.updateMany({
        where: { id: challengeId, status: "completed", challenger_walkover: true, challenged_walkover: true },
        data: undoAutoWalkoverData(undoneAt),
      })
      if (!undone.count) continue
      await tx.challenge_events.create({
        data: {
          challenge_id: challengeId,
          event_type: "updated",
          payload: { automatic_double_walkover_undone: true, reason: "Restaurar desfez o W.O. automático." },
          created_by: actorId,
        },
      })
      autoWalkoversUndone.push(challengeId)
    }
    // Sem posição mudada, sem Salvar desfeito (segundo clique) e sem W.O.
    // desfeito, nada a registrar.
    if (positions.length || removedEnds.count || autoWalkoversUndone.length) {
      await logAction(tx, {
        action: "month_restored",
        actorId,
        rankingId,
        roundMonth: monthKey,
        details: { month: referenceMonth, autoWalkoversUndone },
        positions,
      })
    }
  }, { timeout: 60_000 })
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

// Fechar rodada (spec 2026-12-04, R7): Atualizar → Salvar → Fechar rodada. Fecha
// só a rodada aberta (da categoria, ou de todas as categorias de hoje juntas);
// limpa o acesso de quem estava nela; depois abre a próxima programada só se a
// data dela já chegou (R5). Não cria rodada nenhuma.
export async function closeRound(
  rankingId: number,
  referenceMonth: string,
  actorId: number | null,
  options: { includeAll?: boolean }
): Promise<{ opened: number[]; waiting: number[]; late: number[] }> {
  const { monthStart, monthKey } = parseMonth(referenceMonth)
  const { start, end } = monthRange(monthStart)
  const targetIds = await rolloverTargetIds(rankingId, options.includeAll)

  const targets = await Promise.all(
    targetIds.map(async (targetId) => {
      const [ranking, openRound, firstEndRow] = await Promise.all([
        db.rankings.findUnique({ where: { id: targetId }, select: { name: true } }),
        findOpenRound(targetId),
        db.ranking_snapshots.findFirst({
          where: { ranking_id: targetId, round_month: monthKey, snapshot_type: "end" },
          select: { created_at: true },
          orderBy: { created_at: "asc" },
        }),
      ])
      return {
        targetId,
        name: ranking?.name ?? `Ranking ${targetId}`,
        openRound,
        openMonth: openRound ? utcMonthValue(openRound.referenceMonth) : null,
        firstEndRow,
      }
    })
  )

  if (options.includeAll) {
    const problem = closeAllProblem(
      targets.map((target) => ({
        name: target.name,
        openMonth: target.openMonth,
        saved: Boolean(target.firstEndRow),
      }))
    )
    if (problem) throw new MonthFlowError(problem)
  }

  const problems: string[] = []
  for (const target of targets) {
    if (!target.openRound) {
      problems.push(`${target.name}: não há rodada aberta nesta categoria.`)
      continue
    }
    if (target.openMonth !== referenceMonth) {
      problems.push(
        `${target.name}: a rodada aberta é a de ${monthLabel(target.openMonth as string)}, não a de ${monthLabel(referenceMonth)}.`
      )
      continue
    }
    // Rodada antiga sem categoria vale para todas: só fecha com "todas as categorias".
    if (target.openRound.rankingId === null && !options.includeAll) {
      problems.push(
        `${target.name}: a rodada aberta vale para todas as categorias. Use "Fechar todas as categorias".`
      )
      continue
    }
    const changedAfterSave = target.firstEndRow?.created_at
      ? (
          await db.challenges.findMany({
            // Alterado ou criado depois do Salvar, ou ainda sem resultado
            // (o Salvar converte os pendentes; pendente agora e novo na rodada).
            where: {
              ranking_id: target.targetId,
              ...challengesInPeriod(start, end),
              OR: [
                { updated_at: { gt: target.firstEndRow.created_at } },
                { created_at: { gt: target.firstEndRow.created_at } },
                { status: { in: ["scheduled", "accepted"] } },
              ],
            },
            select: { id: true },
            orderBy: { id: "asc" },
          })
        ).map((row) => row.id)
      : []
    const reason = closeBlockReason({
      rankingName: target.name,
      saved: Boolean(target.firstEndRow),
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

  const roundIds = Array.from(
    new Set(targets.map((target) => target.openRound?.id).filter((id): id is number => typeof id === "number"))
  )
  const closedAt = new Date()
  const clear = targetIds
    .map((targetId) => ({
      ranking_id: targetId,
      user_id: { in: inMonth.filter((row) => row.ranking_id === targetId).map((row) => row.user_id) },
    }))
    .filter((condition) => condition.user_id.in.length)

  // Ponto azul (spec 2026-12-04-blocos-6-7, A2): avaliado com as posições
  // finais antes de fechar (o acesso de quem estava na rodada ainda está
  // marcado) e gravado depois, antes de abrir a próxima. Quem teve o ponto azul
  // dado ou tirado à mão depois do Salvar fica como o admin deixou.
  const blueByTarget = new Map<number, BluePointEvaluationItem[]>()
  for (const target of targets) {
    if (!target.openRound || !target.firstEndRow) continue
    const endRows = await db.ranking_snapshots.findMany({
      where: { ranking_id: target.targetId, round_month: monthKey, snapshot_type: "end" },
      select: { user_id: true, position: true },
    })
    const evaluation = await evaluateBluePointAfterRound({
      rankingId: target.targetId,
      roundMonth: monthKey,
      endPositions: Object.fromEntries(endRows.map((row) => [row.user_id, row.position])),
    })
    const manual = await manualBlueAfterSave(target.targetId, monthKey)
    blueByTarget.set(target.targetId, withoutManualChanges(evaluation.items, manual))
  }

  // Fechar, limpar o acesso e registrar numa transação só (spec 2026-12-04-historico-acoes).
  const closedRoundIds = await db.$transaction(async (tx) => {
    // Um update por rodada, só se ainda aberta: num clique duplo, o segundo
    // espera o primeiro e não acha mais nada aberto.
    const closedRoundIds = new Set<number>()
    for (const roundId of roundIds) {
      const closed = await tx.rounds.updateMany({
        where: { id: roundId, status: "open" },
        data: { status: "closed", closed_at: closedAt, updated_at: closedAt, updated_by: actorId ?? null },
      })
      if (closed.count) closedRoundIds.add(roundId)
    }
    if (!closedRoundIds.size) return closedRoundIds
    if (clear.length) {
      await tx.ranking_memberships.updateMany({
        where: { is_access_challenge: true, OR: clear },
        data: { is_access_challenge: false },
      })
    }
    for (const target of targets) {
      if (!target.openRound || !closedRoundIds.has(target.openRound.id)) continue
      await logAction(tx, {
        action: "month_closed",
        actorId,
        rankingId: target.targetId,
        roundId: target.openRound?.id ?? null,
        roundMonth: monthKey,
        details: { month: referenceMonth, includeAll: Boolean(options.includeAll) },
      })
    }
    return closedRoundIds
  })

  for (const target of targets) {
    const items = blueByTarget.get(target.targetId)
    if (!items || !target.openRound || !closedRoundIds.has(target.openRound.id)) continue
    await persistBluePointEvaluation(target.targetId, items)
  }

  return openDueRounds(new Date(), targetIds)
}

// Modo edição depois do Salvar: muda o resultado do mês (foto de fim) no lugar,
// sem apagar e recriar, para manter a hora do Salvar (usada pelo Fechar mês).
export async function updateSavedMonthOrder(
  rankingId: number,
  monthStart: Date,
  order: number[]
) {
  if (!order.length) return
  await db.$transaction((tx) => writeSavedMonthOrder(tx, rankingId, monthStart, order))
  await reevaluateSavedMonthBluePoints(rankingId, monthStart, order)
}

// A parte de banco do Modo edição, para rodar dentro de outra transação (a
// Ordenação manual grava o registro junto; spec 2026-12-04-historico-acoes).
export async function writeSavedMonthOrder(
  tx: Prisma.TransactionClient,
  rankingId: number,
  monthStart: Date,
  order: number[]
) {
  if (!order.length) return
  const monthKey = monthKeyFromDate(monthStart)
  const values = Prisma.join(
    order.map((userId, index) => Prisma.sql`(${userId}::int, ${index + 1}::int)`)
  )
  {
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
  }
}

export async function reevaluateSavedMonthBluePoints(rankingId: number, monthStart: Date, order: number[]) {
  if (!order.length) return
  const evaluation = await evaluateBluePointAfterRound({
    rankingId,
    roundMonth: monthStart,
    endPositions: Object.fromEntries(order.map((userId, index) => [userId, index + 1])),
  })
  const manual = await manualBlueAfterSave(rankingId, monthStart)
  await persistBluePointEvaluation(rankingId, withoutManualChanges(evaluation.items, manual))
}
