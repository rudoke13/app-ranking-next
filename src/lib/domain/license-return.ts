import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { diffPositions, logAction, readPositions } from "@/lib/domain/admin-log"
import { licenseReturnFromCreatedEvent } from "@/lib/domain/month-flow"
import { notifyLicenseReturnChallenge } from "@/lib/domain/notifications"
import { ensureBaselineSnapshot } from "@/lib/domain/ranking"

// Volta da licença pelo próprio jogador (spec 2026-12-04-volta-licenca-design.md).
// O jogador marca a volta (R1, R2); a abertura da próxima rodada da categoria
// aplica, na mesma transação, antes de qualquer jogo (R3).

export type ReturnMode = "below" | "challenge"
export type ReturnFallback = "no_one_above" | "opponent_returning" | "opponent_busy"

export const isReturnMode = (value: unknown): value is ReturnMode => value === "below" || value === "challenge"

export type ReturnPlacement = {
  userId: number
  mode: ReturnMode
  position: number
  // Ordem dos ativos logo depois desta volta
  orderAfter: number[]
  opponentId: number | null
  fallback: ReturnFallback | null
}

type Returner = { userId: number; licensePosition: number; mode: ReturnMode; requestedAt: Date }

// R4 e R5, sem banco. Ordem: posição de onde saiu e, no empate, quem marcou
// antes. Cada um entra 1 abaixo de onde saiu (no máximo no fim da lista); se o
// lugar ficou com uma volta anterior desta abertura, entra logo abaixo dela.
// Como os alvos nunca diminuem, uma volta não mexe na posição das anteriores.
export function planLicenseReturns(input: {
  active: number[]
  returners: Returner[]
  busy: Set<number>
}): { order: number[]; placements: ReturnPlacement[] } {
  const order = [...input.active]
  const returning = new Set(input.returners.map((item) => item.userId))
  const sorted = [...input.returners].sort(
    (a, b) =>
      a.licensePosition - b.licensePosition ||
      a.requestedAt.getTime() - b.requestedAt.getTime() ||
      a.userId - b.userId
  )
  const placements: ReturnPlacement[] = []
  let previous = 0
  for (const item of sorted) {
    const position = Math.min(Math.max(item.licensePosition + 1, previous + 1), order.length + 1)
    order.splice(position - 1, 0, item.userId)
    previous = position
    placements.push({
      userId: item.userId,
      mode: item.mode,
      position,
      orderAfter: [...order],
      opponentId: null,
      fallback: null,
    })
  }
  for (const placement of placements) {
    if (placement.mode !== "challenge") continue
    // Quem ficou logo acima depois de todas as voltas; as de baixo não mexem nisso.
    const above = order[placement.position - 2]
    if (above === undefined) placement.fallback = "no_one_above"
    else if (returning.has(above)) placement.fallback = "opponent_returning"
    else if (input.busy.has(above)) placement.fallback = "opponent_busy"
    else placement.opponentId = above
  }
  return { order, placements }
}

// R1: só quem está em licença na categoria marca ou desiste da volta.
export function licenseReturnProblem(
  membership: { is_suspended: boolean | null; license_position: number | null } | null
): string | null {
  if (!membership) return "Você não está nesta categoria."
  if (!membership.is_suspended || membership.license_position === null) {
    return "Você não está em licença nesta categoria."
  }
  return null
}

export type AppliedLicenseReturn = {
  userId: number
  position: number
  challengeId: number | null
  opponentId: number | null
}

// Chamada pela abertura da rodada, dentro da transação dela e depois da trava
// da categoria, só quando o update abriu a rodada de fato.
export async function applyLicenseReturns(
  tx: Prisma.TransactionClient,
  input: { rankingId: number; roundId: number; now: Date }
): Promise<AppliedLicenseReturn[]> {
  const { rankingId, roundId, now } = input
  const marked = await tx.ranking_memberships.count({
    where: { ranking_id: rankingId, is_suspended: true, return_mode: { not: null }, license_position: { not: null } },
  })
  if (!marked) return []

  // Trava as inscrições da categoria: a equipe tirando a licença na mão ao
  // mesmo tempo espera esta transação, ou já terminou e a leitura abaixo vê.
  await tx.$queryRaw`SELECT id FROM ranking_memberships WHERE ranking_id = ${rankingId} FOR UPDATE`
  const members = await tx.ranking_memberships.findMany({
    where: { ranking_id: rankingId },
    select: {
      user_id: true,
      position: true,
      is_suspended: true,
      license_position: true,
      return_mode: true,
      return_requested_at: true,
    },
  })
  const active = members
    .filter((member) => !member.is_suspended)
    .sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) || a.user_id - b.user_id)
    .map((member) => member.user_id)
  const returners: Returner[] = members.flatMap((member) =>
    member.is_suspended && member.license_position !== null && isReturnMode(member.return_mode)
      ? [
          {
            userId: member.user_id,
            licensePosition: member.license_position,
            mode: member.return_mode,
            requestedAt: member.return_requested_at ?? new Date(0),
          },
        ]
      : []
  )
  if (!returners.length) return []

  const games = await tx.challenges.findMany({
    where: { round_id: roundId, status: { in: ["scheduled", "accepted", "completed"] } },
    select: { challenger_id: true, challenged_id: true },
  })
  const busy = new Set(games.flatMap((game) => [game.challenger_id, game.challenged_id]))
  const { placements } = planLicenseReturns({ active, returners, busy })
  const requestedAtOf = new Map(returners.map((item) => [item.userId, item.requestedAt]))

  const applied: AppliedLicenseReturn[] = []
  for (const placement of placements) {
    const before = await readPositions(tx, [rankingId])
    // Numeração 1..N na ordem planejada: uma consulta só, e a posição gravada
    // é a mesma que decidiu o adversário.
    const positions = placement.orderAfter.map((_, index) => index + 1)
    await tx.$executeRaw`
      UPDATE ranking_memberships AS m
      SET position = v.position
      FROM unnest(${placement.orderAfter}::int[], ${positions}::int[]) AS v(user_id, position)
      WHERE m.ranking_id = ${rankingId} AND m.user_id = v.user_id AND m.position IS DISTINCT FROM v.position`
    await tx.ranking_memberships.updateMany({
      where: { ranking_id: rankingId, user_id: placement.userId },
      data: {
        is_suspended: false,
        position: placement.position,
        license_position: null,
        return_mode: null,
        return_requested_at: null,
      },
    })

    let challengeId: number | null = null
    if (placement.opponentId !== null) {
      const challengerPosition = placement.position
      const challengedPosition = placement.position - 1
      const challenge = await tx.challenges.create({
        data: {
          ranking_id: rankingId,
          round_id: roundId,
          challenger_id: placement.userId,
          challenged_id: placement.opponentId,
          // Data igual à criação: a tela mostra "A combinar".
          created_at: now,
          scheduled_for: now,
          challenger_position_at_challenge: challengerPosition,
          challenged_position_at_challenge: challengedPosition,
          status: "scheduled",
          winner: null,
        },
        select: { id: true },
      })
      challengeId = challenge.id
      await tx.challenge_events.create({
        data: {
          challenge_id: challenge.id,
          event_type: "created",
          payload: {
            ranking_id: rankingId,
            challenger_id: placement.userId,
            challenged_id: placement.opponentId,
            scheduled_for: now.toISOString(),
            challenger_position_at_challenge: challengerPosition,
            challenged_position_at_challenge: challengedPosition,
            status: "scheduled",
            access: false,
            license_return: true,
          },
          created_by: placement.userId,
        },
      })
    }

    const after = await readPositions(tx, [rankingId])
    await logAction(tx, {
      action: "license_off",
      actorId: placement.userId,
      targetUserId: placement.userId,
      rankingId,
      roundId,
      challengeId,
      details: {
        to: placement.position,
        byPlayer: true,
        mode: placement.mode,
        requestedAt: (requestedAtOf.get(placement.userId) ?? now).toISOString(),
        challengeId,
        fallback: placement.fallback,
      },
      positions: diffPositions(before, after),
    })
    applied.push({ userId: placement.userId, position: placement.position, challengeId, opponentId: placement.opponentId })
  }
  return applied
}

// Depois do commit da abertura: a foto de início (com hora depois do registro
// da volta, para o "Por que mudou?" mostrar a volta antes da rodada) e o aviso
// a quem foi desafiado. Só quando algum jogo de volta foi criado (B2 do spec
// 2026-12-04-blocos-6-7). Falha aqui não desfaz a abertura.
export async function afterLicenseReturns(input: {
  rankingId: number
  roundMonth: Date
  applied: AppliedLicenseReturn[]
}): Promise<void> {
  const games = input.applied.filter((item) => item.challengeId !== null && item.opponentId !== null)
  if (!games.length) return
  try {
    await ensureBaselineSnapshot(input.rankingId, input.roundMonth)
  } catch (error) {
    console.error("Volta da licença: falha na foto de início", error)
  }
  const ranking = await db.rankings
    .findUnique({ where: { id: input.rankingId }, select: { name: true } })
    .catch(() => null)
  for (const game of games) {
    try {
      await notifyLicenseReturnChallenge({
        challengeId: game.challengeId as number,
        rankingId: input.rankingId,
        rankingName: ranking?.name ?? "",
        challengerId: game.userId,
        challengedId: game.opponentId as number,
      })
    } catch (error) {
      console.error("Volta da licença: falha ao avisar o adversário", error)
    }
  }
}

// Quais destes desafios são jogo de volta da licença (marca do evento de
// criação). Lê o evento e confere no app: no banco real a coluna payload é
// texto, e a busca dentro do JSON (payload: { path }) quebra lá.
export async function licenseReturnChallengeIds(challengeIds: number[]): Promise<Set<number>> {
  if (!challengeIds.length) return new Set()
  const events = await db.challenge_events.findMany({
    where: { challenge_id: { in: challengeIds }, event_type: "created" },
    select: { challenge_id: true, payload: true },
  })
  return new Set(
    events.filter((event) => licenseReturnFromCreatedEvent(event.payload)).map((event) => event.challenge_id)
  )
}
