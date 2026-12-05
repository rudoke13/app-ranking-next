import { formatMonthYearPt } from "@/lib/date"
import { formatDateInAppTz, formatTimeInAppTz } from "@/lib/timezone-client"

// Frases do ponto azul no histórico do jogador (spec 2026-12-04-blocos-6-7, A3).

export type BlueReason = "consecutive_challenges" | "no_reachable_opponent" | "manual"

export type BlueSituation = {
  hasBlue: boolean
  position: number | null
  // this_round: rodada aberta e ainda não salva (a marcação é desta rodada).
  // next_round: depois do Salvar ou sem rodada aberta (vale para a próxima).
  scope: "this_round" | "next_round"
  reason: BlueReason | null
  consecutiveMonths: string[]
  streakCount: number
  lastUnusedMonth: string | null
  // Rodada que decidiu a marcação (a última salva ou fechada).
  decidingMonth: string | null
  // Próxima rodada que ainda conta para a sequência.
  nextMonth: string | null
  blueWindow: { start: string; end: string } | null
  // Rodadas seguidas para ganhar (configuração; 2 hoje).
  threshold?: number
}

const monthWord = (value: string) => formatMonthYearPt(value).split(" ")[0].toLowerCase()

const monthList = (months: string[]) => {
  const words = months.map(monthWord)
  if (words.length <= 1) return words.join("")
  return `${words.slice(0, -1).join(", ")} e ${words[words.length - 1]}`
}

export function bluePointSituationText(s: BlueSituation, now: Date): string {
  if (s.hasBlue) {
    if (s.scope === "this_round") {
      const window = s.blueWindow
      if (window && now.getTime() < new Date(window.end).getTime()) {
        return `Ponto azul nesta rodada: sim. Use na janela do ponto azul: ${formatDateInAppTz(window.start)}, das ${formatTimeInAppTz(window.start)} às ${formatTimeInAppTz(window.end)}.`
      }
      return "Ponto azul nesta rodada: sim."
    }
    if (s.reason === "consecutive_challenges" && s.consecutiveMonths.length) {
      return `Ponto azul na próxima rodada: sim. Você foi desafiado em ${monthList(s.consecutiveMonths)} (${s.consecutiveMonths.length} rodadas seguidas).`
    }
    if (s.reason === "no_reachable_opponent" && s.decidingMonth) {
      return `Ponto azul na próxima rodada: sim. Na rodada de ${monthWord(s.decidingMonth)} você não tinha nenhum adversário possível.`
    }
    if (s.reason === "manual") return "Ponto azul na próxima rodada: sim, dado pela administração."
    return "Ponto azul na próxima rodada: sim."
  }
  if (s.position === 1) return "Ponto azul: não. O 1º colocado não ganha ponto azul."
  if (s.lastUnusedMonth && s.lastUnusedMonth === s.decidingMonth) {
    return `Ponto azul: não. Você tinha o ponto azul em ${monthWord(s.lastUnusedMonth)} e não usou, então a contagem recomeçou.`
  }
  const threshold = s.threshold ?? 2
  if (s.streakCount > 0 && s.streakCount < threshold && s.consecutiveMonths.length) {
    const count = `Ponto azul: não. Você foi desafiado em ${monthList(s.consecutiveMonths)} (${s.streakCount} de ${threshold}).`
    if (s.nextMonth && s.streakCount === threshold - 1) {
      return `${count} Se for desafiado de novo em ${monthWord(s.nextMonth)}, ganha o ponto azul na rodada seguinte.`
    }
    return count
  }
  return "Ponto azul: não."
}

// Usou o ponto azul? null = ainda não usou, mas a janela não terminou (não diz "não usou").
export function blueUseState(used: boolean, windowEnd: Date | null, now: Date): boolean | null {
  if (used) return true
  if (windowEnd && now.getTime() < windowEnd.getTime()) return null
  return false
}

export function bluePointRoundLine(input: { reason: BlueReason; previousMonths: string[]; used: boolean | null }): string {
  const use = input.used === null ? "" : input.used ? " · usou" : " · não usou"
  if (input.reason === "manual") return `Tinha o ponto azul: dado pela administração${use}`
  if (!input.previousMonths.length) return `Tinha o ponto azul${use}`
  if (input.reason === "no_reachable_opponent") {
    return `Tinha o ponto azul: sem adversário possível em ${monthWord(input.previousMonths[input.previousMonths.length - 1])}${use}`
  }
  return `Tinha o ponto azul: desafiado em ${monthList(input.previousMonths)}${use}`
}
