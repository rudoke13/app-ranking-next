import type { AdminActionCode } from "@/lib/domain/admin-log"
import { monthLabel } from "@/lib/domain/round-schedule"
import { formatDateInAppTz } from "@/lib/timezone-client"

// O que o jogador vê das mudanças da própria posição fora do resultado do mês
// (spec 2026-12-04-historico-acoes-design.md, R4). Sempre sem nomes.

export type LoggedChange = {
  at: Date
  undated: boolean
  action: AdminActionCode
  isTarget: boolean
  from: number | null
  to: number | null
  reason: string | null
  // "2026-11": ordenação manual depois do Salvar e Restaurar pertencem a esse mês
  ownMonth: string | null
  // Volta da licença sem o jogo de volta: por quê (spec 2026-12-04-volta-licenca, R5)
  returnNote?: "no_one_above" | "opponent_returning" | "opponent_busy" | null
}

// Hora do Salvar de um mês: a da foto de fim.
export type SaveMark = { month: string; savedAt: Date }

// O resultado do mês já é explicado pelo "Por que mudou?"; o Restaurar só desfaz um Salvar.
const HIDDEN = new Set<AdminActionCode>(["month_saved", "month_closed", "month_restored"])
const LEAVING = new Set<AdminActionCode>(["member_removed", "removal_approved", "member_moved"])
const ENTERING = new Set<AdminActionCode>(["member_added", "user_created", "member_moved"])

const place = (value: number) => `${value}º`
// Por que a volta da licença ficou sem o jogo de volta (também no histórico da equipe).
export const RETURN_NOTE: Record<NonNullable<LoggedChange["returnNote"]>, string> = {
  no_one_above: "não havia ninguém acima",
  opponent_returning: "quem estava acima também voltou da licença",
  opponent_busy: "quem estava acima já tinha jogo na rodada",
}
const shortMonth = (month: string) => monthLabel(month).split(" de ")[0]

const movement = (from: number | null, to: number | null): string | null => {
  if (from === null || to === null || from === to) return null
  const delta = from - to
  return `${delta > 0 ? "subiu" : "desceu"} ${Math.abs(delta)} (${place(from)} → ${place(to)})`
}

const adminReason = (reason: string | null) =>
  reason ? `ajuste da administração: ${reason}` : "ajuste da administração"

// O texto do próprio alvo; null = ele não vê.
function targetText(change: LoggedChange): string | null {
  const { action, from, to } = change
  if (action === "license_on") return from !== null ? `Você entrou em licença (estava em ${place(from)})` : "Você entrou em licença"
  if (action === "license_off") {
    const back = to !== null ? `Você voltou da licença (em ${place(to)})` : "Você voltou da licença"
    return change.returnNote ? `${back}, sem o jogo de volta: ${RETURN_NOTE[change.returnNote]}` : back
  }
  if (action === "account_reactivated") return to !== null ? `Sua conta foi reativada (em ${place(to)})` : "Sua conta foi reativada"
  if (action === "account_deactivated") return null
  if (ENTERING.has(action) && from === null && to !== null) return `Você entrou no ranking em ${place(to)}`
  // Saiu da categoria: não está mais nela.
  if (LEAVING.has(action)) return null
  return null
}

// O motivo para quem foi afetado.
function otherReason(change: LoggedChange): string {
  const { action } = change
  if (action === "license_on") return "licença de um jogador acima de você"
  if (action === "license_off") return "volta da licença de um jogador"
  if (LEAVING.has(action)) return "saída de um jogador acima de você"
  if (action === "account_deactivated") return "um jogador acima de você ficou inativo"
  if (action === "account_reactivated") return "volta de um jogador inativo"
  return adminReason(change.reason)
}

// "05/12 · subiu 1 (19º → 18º) · licença de um jogador acima de você"; null = não aparece.
export function changeLineText(change: LoggedChange): string | null {
  if (HIDDEN.has(change.action)) return null
  let text: string | null
  if (change.action === "manual_order") {
    text = [movement(change.from, change.to), adminReason(change.reason)].filter(Boolean).join(" · ")
  } else if (change.isTarget) {
    text = targetText(change)
  } else {
    text = [movement(change.from, change.to), otherReason(change)].filter(Boolean).join(" · ")
  }
  if (!text) return null
  return change.undated ? text : `${formatDateInAppTz(change.at)} · ${text}`
}

// O período do mês M vai do Salvar anterior até o Salvar de M (incluído).
// Depois do último Salvar o período está aberto (null).
export function periodMonthOf(change: LoggedChange, saves: SaveMark[]): string | null {
  if (change.ownMonth) return change.ownMonth
  const ordered = [...saves].sort((a, b) => a.savedAt.getTime() - b.savedAt.getTime())
  const save = ordered.find((item) => change.at.getTime() <= item.savedAt.getTime())
  return save ? save.month : null
}

const byTime = (a: LoggedChange, b: LoggedChange) => a.at.getTime() - b.at.getTime()

const visibleLines = (changes: LoggedChange[]) =>
  [...changes]
    .sort(byTime)
    .map((change) => ({ change, text: changeLineText(change) }))
    .filter((item): item is { change: LoggedChange; text: string } => item.text !== null)

export const OTHER_CHANGE_LINE = "Outra mudança sem registro"

// Dashboard: "Depois de <mês>: subiu N (19º → 18º)" com as mudanças do período aberto.
export function openPeriodBlock(input: {
  lastSave: { month: string; endPosition: number | null } | null
  current: number | null
  changes: LoggedChange[]
  saves: SaveMark[]
}): { title: string; lines: string[] } | null {
  const open = visibleLines(input.changes.filter((change) => periodMonthOf(change, input.saves) === null))
  const lines = open.map((item) => item.text)

  if (!input.lastSave) {
    return lines.length ? { title: "Mudanças na sua posição", lines } : null
  }

  // O Salvar grava os ativos e, no fim da foto, quem estava de licença: se a
  // primeira mudança do período parte de fora da lista, a posição do fim não vale.
  const end = open.length && open[0].change.from === null ? null : input.lastSave.endPosition
  const current = input.current
  // De licença e sem nada registrado depois do Salvar: nada a explicar.
  if (current === null && !lines.length) return null
  const month = shortMonth(input.lastSave.month)
  let summary: string
  if (current === null) summary = "em licença"
  else if (end === null) summary = `agora em ${place(current)}`
  else summary = movement(end, current) ?? `mesma posição (${place(current)})`

  const realChanged = end !== current
  if (!lines.length && !realChanged) return null

  // O bloco não inventa motivo: as linhas precisam formar a sequência do fim do
  // mês até a posição de hoje; se não formam, avisa.
  let running: number | null = end
  let missing = false
  for (const item of open) {
    if (item.change.from !== running) {
      missing = true
      break
    }
    running = item.change.to
  }
  if (running !== current) missing = true
  return { title: `Depois de ${month}: ${summary}`, lines: missing ? [...lines, OTHER_CHANGE_LINE] : lines }
}

// "Por que mudou?" de um mês: as mudanças do período dele, separando as de
// antes da foto de início. A ordenação manual antes do Salvar muda o ranking
// de início do mês, então fica antes da rodada.
export function monthPeriodLines(input: {
  month: string
  startPhotoAt: Date | null
  changes: LoggedChange[]
  saves: SaveMark[]
}): { beforeRound: string[]; duringRound: string[] } {
  const beforeRound: string[] = []
  const duringRound: string[] = []
  for (const item of visibleLines(input.changes.filter((change) => periodMonthOf(change, input.saves) === input.month))) {
    const startingOrder = item.change.action === "manual_order" && item.change.ownMonth === null
    const beforePhoto = input.startPhotoAt !== null && item.change.at.getTime() < input.startPhotoAt.getTime()
    if (startingOrder || beforePhoto) beforeRound.push(item.text)
    else duringRound.push(item.text)
  }
  return { beforeRound, duringRound }
}
