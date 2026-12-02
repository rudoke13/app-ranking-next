import { resolveChallengeWinner } from "@/lib/challenges/result"
import type { RankingRoundEvent } from "@/lib/domain/ranking-round-processor"

// Regras do fluxo do mês (confirmadas em 02/12/2026), sem acesso a banco:
// Atualizar (prévia) → Salvar → ajustes manuais → Fechar mês.

export type MonthChallengeRow = {
  id: number
  status: string
  winner: "challenger" | "challenged" | null
  challenger_id: number
  challenged_id: number
  challenger_games: number | null
  challenged_games: number | null
  challenger_walkover: boolean | null
  challenged_walkover: boolean | null
  challenger_position_at_challenge: number | null
  challenged_position_at_challenge: number | null
  played_at: Date | null
}

const PENDING_STATUSES = new Set(["scheduled", "accepted"])

export const isPendingChallengeStatus = (status: string) => PENDING_STATUSES.has(status)

// R7: desafio do mês ainda sem resultado (agendado ou aceito) vira W.O. duplo
// quando o admin salva o mês. Cancelados e recusados ficam de fora.
// R9: o desafio guarda, no evento de criação, se era de acesso.
export function accessFromCreatedEvent(payload: unknown): boolean | null {
  if (!payload || typeof payload !== "object") return null
  const value = (payload as { access?: unknown }).access
  return typeof value === "boolean" ? value : null
}

export function buildMonthEvents(
  rows: MonthChallengeRow[],
  options: {
    accessByUser: Map<number, boolean>
    // O que o desafio guardou ao ser criado; desafio antigo cai no cadastro.
    accessByChallenge?: Map<number, boolean>
    accessLimit: number | null
    adminCreatedIds: Set<number>
  }
): { events: RankingRoundEvent[]; autoWalkoverIds: number[] } {
  const events: RankingRoundEvent[] = []
  const autoWalkoverIds: number[] = []

  for (const row of rows) {
    const pending = isPendingChallengeStatus(row.status)
    if (!pending && row.status !== "completed") continue
    if (pending) autoWalkoverIds.push(row.id)

    const winner = pending ? null : resolveChallengeWinner(row)
    const bothWalkover = Boolean(row.challenger_walkover && row.challenged_walkover)
    const result: RankingRoundEvent["result"] =
      pending || bothWalkover
        ? "double_wo"
        : winner === "challenger"
        ? "challenger_win"
        : winner === "challenged"
        ? "challenger_loss"
        : "double_wo"
    const isAccess = Boolean(
      options.accessByChallenge?.get(row.id) ?? options.accessByUser.get(row.challenger_id)
    )

    events.push({
      challengeId: row.id,
      challengerId: row.challenger_id,
      challengedId: row.challenged_id,
      result,
      isAccess,
      accessLimit: isAccess ? options.accessLimit : null,
      ignoreRules: options.adminCreatedIds.has(row.id),
      challengerSnapshot: row.challenger_position_at_challenge ?? null,
      challengedSnapshot: row.challenged_position_at_challenge ?? null,
      playedAt: row.played_at ?? null,
      sourceIndex: events.length,
    })
  }

  return { events, autoWalkoverIds }
}

export function saveBlockReason(input: {
  saved: boolean
  violations: string[]
  expectedOrder: number[]
  computedOrder: number[]
}): string | null {
  if (input.saved) {
    return "O ranking deste mes ja foi salvo. Para refazer, use Restaurar e depois Atualizar."
  }
  if (input.violations.length) {
    return `Ha desafios fora da regra. Corrija ou cancele antes de salvar: ${input.violations.join(" | ")}`
  }
  const sameOrder =
    input.expectedOrder.length === input.computedOrder.length &&
    input.expectedOrder.every((userId, index) => userId === input.computedOrder[index])
  if (!sameOrder) {
    return "O resultado mudou desde a previa (algum resultado foi lancado ou alterado). Atualize de novo antes de salvar."
  }
  return null
}

export type PreviewRow = {
  userId: number
  name: string
  startPosition: number | null
  newPosition: number
}

// Prévia na tela do admin: primeiro quem mudou de posição, o resto recolhido.
// delta > 0 = subiu; null = entrou no ranking neste mês.
export function splitPreviewRows<T extends PreviewRow>(rows: T[]) {
  const changed: Array<T & { delta: number | null }> = []
  const unchanged: T[] = []
  for (const row of rows) {
    if (row.startPosition === row.newPosition) {
      unchanged.push(row)
      continue
    }
    changed.push({
      ...row,
      delta: row.startPosition === null ? null : row.startPosition - row.newPosition,
    })
  }
  return { changed, unchanged }
}

export function closeBlockReason(input: {
  rankingName: string
  saved: boolean
  changedAfterSave: number[]
}): string | null {
  if (!input.saved) {
    return `${input.rankingName}: o ranking do mes ainda nao foi salvo. Use Atualizar e Salvar antes de fechar.`
  }
  if (input.changedAfterSave.length) {
    const ids = input.changedAfterSave.map((id) => `#${id}`).join(", ")
    return `${input.rankingName}: resultado alterado depois do Salvar (desafios ${ids}). Use Restaurar, Atualizar e Salvar de novo antes de fechar.`
  }
  return null
}
