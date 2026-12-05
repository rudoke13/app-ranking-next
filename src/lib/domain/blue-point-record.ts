import type { Prisma } from "@prisma/client"

import { monthKeyFromValue } from "@/lib/date"
import { db } from "@/lib/db"
import { monthOfDate } from "@/lib/domain/admin-log"
import { getBluePointEvaluation } from "@/lib/domain/blue-point"
import { BLUE_RECORD_FROM } from "@/lib/domain/blue-point-rule"

// Registro do ponto azul de cada rodada (spec 2026-12-04-blocos-6-7, A1 e A2):
// quem tem o ponto azul quando a rodada abre fica gravado em blue_point_history
// (uma linha por jogador e mês), com o motivo. É o que o app lê depois para
// "tinha o ponto azul e não usou", para o histórico do jogador e para o Restaurar.
// Vale a partir de fevereiro/2027; antes disso só existe a contagem.

export type BlueRecordReason = "consecutive_challenges" | "no_reachable_opponent" | "manual"

type EvaluationFlags = { enabled: boolean; locked: boolean }

export function blueRecordReason(item: EvaluationFlags | undefined): BlueRecordReason {
  if (!item || !item.enabled) return "manual"
  return item.locked ? "no_reachable_opponent" : "consecutive_challenges"
}

export function blueRecordRows(input: {
  flaggedUserIds: number[]
  items: Array<EvaluationFlags & { userId: number }>
  existingUserIds: Set<number>
}): Array<{ user_id: number; reason: BlueRecordReason }> {
  const byUser = new Map(input.items.map((item) => [item.userId, item]))
  return input.flaggedUserIds
    .filter((userId) => !input.existingUserIds.has(userId))
    .map((userId) => ({ user_id: userId, reason: blueRecordReason(byUser.get(userId)) }))
}

// Admin dando ou tirando o ponto azul: só mexe no registro da rodada aberta
// antes do Salvar. Depois do Salvar a marcação já é a da próxima rodada, que
// fica gravada quando ela abrir.
export function manualRecordAction(input: {
  before: boolean
  after: boolean
  roundMonth: string | null
  saved: boolean
}): "create" | "delete" | null {
  if (input.before === input.after) return null
  if (!input.roundMonth || input.roundMonth < BLUE_RECORD_FROM || input.saved) return null
  return input.after ? "create" : "delete"
}

export function restoredBlueFlags(
  userIds: number[],
  rows: Array<{ user_id: number; reason: BlueRecordReason }>
): Map<number, { is_blue_point: boolean; is_locked: boolean }> {
  const byUser = new Map(rows.map((row) => [row.user_id, row.reason]))
  return new Map(
    userIds.map((userId) => {
      const reason = byUser.get(userId)
      return [userId, { is_blue_point: Boolean(reason), is_locked: reason === "no_reachable_opponent" }]
    })
  )
}

const notSuspended = { OR: [{ is_suspended: false }, { is_suspended: null }] }

// Abertura da rodada: grava quem tem o ponto azul nela. Falha aqui não pode
// derrubar a abertura (a rodada já está aberta): só registra no log.
export async function recordRoundBluePoints(input: { rankingId: number; roundMonth: Date }): Promise<number> {
  const month = monthOfDate(input.roundMonth)
  if (month < BLUE_RECORD_FROM) return 0
  const monthKey = monthKeyFromValue(month)
  try {
    const [members, existing] = await Promise.all([
      db.ranking_memberships.findMany({
        where: { ranking_id: input.rankingId, is_blue_point: true, ...notSuspended },
        select: { user_id: true },
      }),
      db.blue_point_history.findMany({
        where: { ranking_id: input.rankingId, month_key: monthKey },
        select: { user_id: true },
      }),
    ])
    if (!members.length) return 0
    const evaluation = await getBluePointEvaluation({ rankingId: input.rankingId, monthStart: monthKey })
    const rows = blueRecordRows({
      flaggedUserIds: members.map((member) => member.user_id),
      items: evaluation.items,
      existingUserIds: new Set(existing.map((row) => row.user_id)),
    })
    if (!rows.length) return 0
    const created = await db.blue_point_history.createMany({
      data: rows.map((row) => ({
        ranking_id: input.rankingId,
        user_id: row.user_id,
        month_key: monthKey,
        reason: row.reason,
      })),
      skipDuplicates: true,
    })
    return created.count
  } catch (error) {
    console.error("[ponto-azul] não gravou o registro da rodada", { rankingId: input.rankingId, month }, error)
    return 0
  }
}

// Restaurar (A1): devolve a marcação do ponto azul da rodada, lida do registro
// da abertura. Sem registro no mês (rodadas antigas, ou a gravação falhou),
// deixa como está. Jogador de licença não é tocado (não entra no registro).
export async function restoreRoundBluePoints(
  tx: Prisma.TransactionClient,
  rankingId: number,
  roundMonth: Date
): Promise<void> {
  const month = monthOfDate(roundMonth)
  if (month < BLUE_RECORD_FROM) return
  const monthKey = monthKeyFromValue(month)
  const rows = await tx.blue_point_history.findMany({
    where: { ranking_id: rankingId, month_key: monthKey },
    select: { user_id: true, reason: true },
  })
  if (!rows.length) return
  const members = await tx.ranking_memberships.findMany({
    where: { ranking_id: rankingId, ...notSuspended },
    select: { user_id: true, is_blue_point: true, is_locked: true },
  })
  const flags = restoredBlueFlags(
    members.map((member) => member.user_id),
    rows
  )
  for (const member of members) {
    const next = flags.get(member.user_id)
    if (!next) continue
    if (Boolean(member.is_blue_point) === next.is_blue_point && Boolean(member.is_locked) === next.is_locked) continue
    await tx.ranking_memberships.updateMany({
      where: { ranking_id: rankingId, user_id: member.user_id },
      data: next,
    })
  }
}

// Admin deu ou tirou o ponto azul (tela de usuários), na mesma transação.
export async function syncManualBlueRecord(
  tx: Prisma.TransactionClient,
  input: { rankingId: number; userId: number; before: boolean; after: boolean }
): Promise<void> {
  if (input.before === input.after) return
  const round = await tx.rounds.findFirst({
    where: { ranking_id: input.rankingId, status: "open" },
    select: { reference_month: true },
  })
  const roundMonth = round ? monthOfDate(round.reference_month) : null
  const monthKey = roundMonth ? monthKeyFromValue(roundMonth) : null
  const saved = monthKey
    ? Boolean(
        await tx.ranking_snapshots.findFirst({
          where: { ranking_id: input.rankingId, round_month: monthKey, snapshot_type: "end" },
          select: { id: true },
        })
      )
    : false
  const action = manualRecordAction({ before: input.before, after: input.after, roundMonth, saved })
  if (!action || !monthKey) return
  if (action === "delete") {
    await tx.blue_point_history.deleteMany({
      where: { ranking_id: input.rankingId, user_id: input.userId, month_key: monthKey },
    })
    return
  }
  const existing = await tx.blue_point_history.findFirst({
    where: { ranking_id: input.rankingId, user_id: input.userId, month_key: monthKey },
    select: { id: true },
  })
  if (existing) return
  await tx.blue_point_history.createMany({
    data: [{ ranking_id: input.rankingId, user_id: input.userId, month_key: monthKey, reason: "manual" }],
    skipDuplicates: true,
  })
}
