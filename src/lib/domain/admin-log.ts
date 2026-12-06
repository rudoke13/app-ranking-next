import type { Prisma } from "@prisma/client"

// Histórico de ações da equipe (6.2) e motivo da mudança de posição (1.5).
// Spec: docs/superpowers/specs/2026-12-04-historico-acoes-design.md.
// Cada rota grava o registro na mesma transação da ação: lê as posições antes
// (readPositions), faz a ação, lê de novo e grava o que mudou (diffPositions).

export const ADMIN_ACTIONS = [
  // Jogadores
  "user_created",
  "member_added",
  "member_removed",
  "member_moved",
  "license_on",
  "license_off",
  "license_return_cleared",
  "removal_approved",
  "removal_rejected",
  "blue_point_set",
  "access_set",
  "account_deactivated",
  "account_reactivated",
  "role_changed",
  "collaborator_rankings_changed",
  "temp_password",
  "profile_changed",
  // Desafios
  "challenge_created",
  "challenge_result",
  "challenge_edited",
  "challenge_cancelled",
  "challenge_deleted",
  "pending_unlocked",
  "walkover_justified",
  // Ranking e rodadas
  "manual_order",
  "month_saved",
  "month_closed",
  "month_restored",
  "rounds_programmed",
  "round_edited",
  "round_opened",
  "round_deleted",
  // Configurações
  "category_created",
  "category_edited",
  "settings_changed",
] as const

export type AdminActionCode = (typeof ADMIN_ACTIONS)[number]
export type ActionGroup = "players" | "challenges" | "ranking" | "settings"

const CHALLENGE_ACTIONS = new Set<AdminActionCode>([
  "challenge_created",
  "challenge_result",
  "challenge_edited",
  "challenge_cancelled",
  "challenge_deleted",
  "pending_unlocked",
  "walkover_justified",
])
const RANKING_ACTIONS = new Set<AdminActionCode>([
  "manual_order",
  "month_saved",
  "month_closed",
  "month_restored",
  "rounds_programmed",
  "round_edited",
  "round_opened",
  "round_deleted",
])
const SETTINGS_ACTIONS = new Set<AdminActionCode>(["category_created", "category_edited", "settings_changed"])

export function actionGroup(code: AdminActionCode): ActionGroup {
  if (CHALLENGE_ACTIONS.has(code)) return "challenges"
  if (RANKING_ACTIONS.has(code)) return "ranking"
  if (SETTINGS_ACTIONS.has(code)) return "settings"
  return "players"
}

export function isAdminActionCode(value: unknown): value is AdminActionCode {
  return typeof value === "string" && (ADMIN_ACTIONS as readonly string[]).includes(value)
}

export type PositionRow = { rankingId: number; userId: number; from: number | null; to: number | null }
// Chave `${rankingId}:${userId}`; quem está de licença vale null.
export type PositionMap = Map<string, number | null>

const positionKey = (rankingId: number, userId: number) => `${rankingId}:${userId}`

export function diffPositions(before: PositionMap, after: PositionMap): PositionRow[] {
  const keys = new Set([...before.keys(), ...after.keys()])
  const rows: PositionRow[] = []
  for (const key of keys) {
    const from = before.get(key) ?? null
    const to = after.get(key) ?? null
    if (from === to) continue
    const [rankingId, userId] = key.split(":").map(Number)
    rows.push({ rankingId, userId, from, to })
  }
  return rows.sort(
    (a, b) =>
      a.rankingId - b.rankingId ||
      (a.from ?? a.to ?? 0) - (b.from ?? b.to ?? 0) ||
      a.userId - b.userId
  )
}

// Mês "AAAA-MM" de uma data guardada em UTC (mês de referência da rodada).
export const monthOfDate = (date: Date): string =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`

export const REASON_REQUIRED_MESSAGE = "Escreva o motivo do ajuste (o jogador vai ver)."
export const POSITION_EDIT_REFUSED_MESSAGE = "Para mudar a posição, use a Ordenação manual."
const REASON_MIN = 5
const REASON_MAX = 200

// Motivo da Ordenação manual (R5): limpo nas pontas, de 5 a 200 caracteres.
export function cleanReason(value: unknown): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text.length >= REASON_MIN && text.length <= REASON_MAX ? text : null
}

export async function readPositions(
  client: Prisma.TransactionClient,
  rankingIds: number[]
): Promise<PositionMap> {
  const ids = Array.from(new Set(rankingIds))
  const map: PositionMap = new Map()
  if (!ids.length) return map
  const rows = await client.ranking_memberships.findMany({
    where: { ranking_id: { in: ids } },
    select: { ranking_id: true, user_id: true, position: true, is_suspended: true },
  })
  for (const row of rows) {
    map.set(positionKey(row.ranking_id, row.user_id), row.is_suspended ? null : row.position ?? null)
  }
  return map
}

// A rodada da categoria no momento: a aberta; sem aberta, o último mês salvo.
export async function roundMonthFor(
  client: Prisma.TransactionClient,
  rankingId: number
): Promise<Date | null> {
  const open = await client.rounds.findFirst({
    where: { ranking_id: rankingId, status: "open" },
    orderBy: { reference_month: "desc" },
    select: { reference_month: true },
  })
  if (open) return open.reference_month
  const saved = await client.ranking_snapshots.findFirst({
    where: { ranking_id: rankingId, snapshot_type: "end" },
    orderBy: { round_month: "desc" },
    select: { round_month: true },
  })
  return saved?.round_month ?? null
}

export type LogInput = {
  action: AdminActionCode
  actorId: number | null
  rankingId?: number | null
  rankingIds?: number[]
  targetUserId?: number | null
  challengeId?: number | null
  roundId?: number | null
  reason?: string | null
  details?: Prisma.InputJsonValue
  positions?: PositionRow[]
  undated?: boolean
  roundMonth?: Date | null
  at?: Date
}

export async function logAction(client: Prisma.TransactionClient, input: LogInput): Promise<number> {
  const positions = input.positions ?? []
  const rankingId = input.rankingId ?? null
  const rankingIds = Array.from(
    new Set([
      ...(input.rankingIds ?? []),
      ...(rankingId !== null ? [rankingId] : []),
      ...positions.map((row) => row.rankingId),
    ])
  ).sort((a, b) => a - b)
  const roundMonth =
    input.roundMonth !== undefined
      ? input.roundMonth
      : rankingId !== null
        ? await roundMonthFor(client, rankingId)
        : null
  const created = await client.admin_actions.create({
    data: {
      ...(input.at ? { created_at: input.at } : {}),
      actor_id: input.actorId,
      action: input.action,
      ranking_id: rankingId,
      ranking_ids: rankingIds,
      round_month: roundMonth,
      target_user_id: input.targetUserId ?? null,
      challenge_id: input.challengeId ?? null,
      round_id: input.roundId ?? null,
      reason: input.reason ?? null,
      ...(input.details !== undefined ? { details: input.details } : {}),
      undated: input.undated ?? false,
    },
    select: { id: true },
  })
  if (positions.length) {
    await client.admin_action_positions.createMany({
      data: positions.map((row) => ({
        action_id: created.id,
        ranking_id: row.rankingId,
        user_id: row.userId,
        from_position: row.from,
        to_position: row.to,
      })),
    })
  }
  return created.id
}
