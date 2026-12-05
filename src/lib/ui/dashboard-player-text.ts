import { scheduledDateLabel } from "@/lib/domain/challenge-schedule"
import type { NextAction, PlayerStats, RoundGame, Suggestion } from "@/lib/domain/dashboard-player"
import type { ReturnMode } from "@/lib/domain/license-return"
import type { GameOutcome } from "@/lib/domain/player-history"
import type { HistorySituation } from "@/lib/domain/player-history-loader"
import { monthSlashYear } from "@/lib/domain/ranking-past-months"
import { noRoundText } from "@/lib/ui/no-round-text"
import { formatDateInAppTz, formatDateTimeInAppTz, formatTimeInAppTz } from "@/lib/timezone-client"

// Textos do Dashboard do jogador (spec 2026-12-03-dashboard-jogador-design.md).
// Datas no horário de Brasília; ano só quando não é o de hoje.

const SHORT_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

const yearOf = (value: string | Date) => formatDateInAppTz(value, { year: "numeric" }).slice(-4)

const withYear = (value: string, now: Date) => yearOf(value) !== yearOf(now)

export function shortDate(value: string, now: Date): string {
  return formatDateInAppTz(value, withYear(value, now) ? { year: "numeric" } : {})
}

export function shortDateTime(value: string, now: Date): string {
  const time = formatDateTimeInAppTz(value, { day: undefined, month: undefined })
  return `${shortDate(value, now)} às ${time}`
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

const RESULT_LABEL: Record<GameOutcome["result"], string> = {
  win: "Vitória",
  loss: "Derrota",
  double_wo: "W.O. duplo",
  pending: "Pendente",
}

// "Vitória 6/4 contra X", "Vitória por W.O. contra X", "W.O. duplo contra X"
export function gameResultSentence(outcome: GameOutcome, opponentName: string): string {
  const label = RESULT_LABEL[outcome.result]
  const detail =
    outcome.result === "double_wo"
      ? null
      : outcome.walkoverGiven || outcome.walkoverReceived
        ? "por W.O."
        : outcome.retired
          ? outcome.score
            ? `${outcome.score} (desistência)`
            : "por desistência"
          : outcome.score
  return `${label}${detail ? ` ${detail}` : ""} contra ${opponentName}`
}

const gameLine = (game: RoundGame, now: Date) => ({
  opponent: `${game.opponentName}${game.opponentPosition ? ` (${game.opponentPosition}º)` : ""}`,
  date: scheduledDateLabel({
    status: "scheduled",
    dateToBeAgreed: game.dateToBeAgreed,
    formatted: shortDateTime(game.scheduledFor, now),
  }),
})

// Desafio sem resultado em outra categoria do jogador (o Dashboard mostra uma só).
export function otherGameText(
  input: { rankingName: string; game: RoundGame },
  now: Date
): { text: string; detail: string } {
  const game = gameLine(input.game, now)
  return { text: `${input.rankingName}: desafio marcado com ${game.opponent}`, detail: `Jogo: ${game.date}` }
}

type OnLeave = Extract<NextAction, { kind: "suspended" }>

// A próxima rodada ainda vai abrir (data no futuro)?
const opensLater = (next: OnLeave["nextRound"], now: Date) =>
  next !== null && new Date(next.opensAt).getTime() > now.getTime()

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, Telas).
function onLeaveText(action: OnLeave, now: Date): string {
  const from = action.licensePosition
  if (from === null) return "Você está em licença neste ranking."
  if (!action.returnMode) return `Você está em licença neste ranking (saiu em ${from}º).`
  const when =
    action.roundOpen || !action.nextRound
      ? "quando a próxima rodada abrir"
      : opensLater(action.nextRound, now)
        ? `quando a rodada abrir (${shortDate(action.nextRound.opensAt, now)})`
        : "quando a rodada abrir"
  const at = action.returnPosition ?? from + 1
  const game = action.returnMode === "challenge" && at > 1 ? `, com desafio contra quem estiver em ${at - 1}º` : ""
  return `Volta marcada: você entra em ${at}º ${when}${game}.`
}

// Opções da janela "Voltar da licença", com os números da lista de hoje: se a
// lista encolheu, a volta entra no fim dela e o desafio é contra o último.
export function licenseReturnOptions(
  action: OnLeave
): Array<{ value: ReturnMode; title: string; detail: string | null }> {
  const from = action.licensePosition ?? 0
  const at = action.returnPosition ?? from + 1
  const below = {
    value: "below" as const,
    title: `Voltar em ${at}º (${at === from + 1 ? "1 abaixo de onde saiu" : "fim da lista"})`,
    detail: null,
  }
  if (at <= 1) return [below]
  return [
    below,
    {
      value: "challenge" as const,
      title: `Desafiar quem estiver em ${at - 1}º na abertura`,
      detail: `Ganhou: fica em ${at - 1}º. Perdeu: fica em ${at}º.`,
    },
  ]
}

// Cabeçalho da janela "Voltar da licença".
export function licenseReturnWhenText(action: OnLeave, now: Date): string {
  if (action.roundOpen) return "Vale a partir da próxima rodada, depois desta."
  if (!action.nextRound) return "Vale a partir da próxima rodada (ainda sem data)."
  const opens = opensLater(action.nextRound, now) ? `abre em ${shortDate(action.nextRound.opensAt, now)}` : "abre em breve"
  return `Vale a partir da ${action.nextRound.label} (${opens}).`
}

export function nextActionText(action: NextAction, now: Date): { text: string; detail: string | null } {
  const at = (value: string) => shortDateTime(value, now)
  const day = (value: string) => shortDate(value, now)
  switch (action.kind) {
    case "suspended":
      return { text: onLeaveText(action, now), detail: null }
    case "saved":
      return {
        text: action.label
          ? `Ranking da ${action.label} salvo. Aguardando o fechamento.`
          : action.month
            ? `Ranking de ${monthSlashYear(action.month)} salvo. Aguardando o fechamento.`
            : "Ranking do mês salvo. Aguardando o fechamento.",
        detail: null,
      }
    case "game_done": {
      const deadline = action.matchesDeadline ? ` (${day(action.matchesDeadline)})` : ""
      return {
        text: `${gameResultSentence(action.game.outcome, action.game.opponentName)}. O ranking do mês sai depois do prazo dos jogos${deadline}.`,
        detail: null,
      }
    }
    case "game_pending": {
      const game = gameLine(action.game, now)
      const deadline = action.matchesDeadline ? ` · prazo dos jogos: ${day(action.matchesDeadline)}` : ""
      const title = action.game.licenseReturn ? "Desafio de volta" : "Desafio marcado"
      return { text: `${title} com ${game.opponent}`, detail: `Jogo: ${game.date}${deadline}` }
    }
    case "before_round":
      return {
        text: `${action.label ?? (action.month ? `Rodada de ${monthSlashYear(action.month)}` : "A rodada")} abre em ${day(action.opensAt)}. Ponto azul até ${at(action.blueUntil)}; desafios livres a partir de ${at(action.openFrom)}.`,
        detail: null,
      }
    case "blue_self":
      return { text: `Você é ponto azul: pode desafiar até ${at(action.until)}.`, detail: null }
    case "blue_other":
      return {
        text: `Janela do ponto azul até ${at(action.until)}. Desafios livres a partir de ${at(action.openFrom)}.`,
        detail: null,
      }
    case "waiting_open":
      return { text: `Desafios livres a partir de ${at(action.openFrom)}.`, detail: null }
    case "open":
      return {
        text: `Você pode desafiar ${plural(action.count, "jogador", "jogadores")}${action.until ? ` até ${at(action.until)}` : ""}.`,
        detail: null,
      }
    case "closed":
      return { text: "Você não tem jogo nesta rodada.", detail: null }
    case "no_round": {
      const notice = noRoundText(action.next ?? null, now)
      return { text: `${notice.title}.`, detail: notice.description }
    }
  }
}

const percent = (value: number | null) => (value === null ? "—" : `${value}%`)
const short = (value: { wins: number; losses: number }) => `${value.wins}V ${value.losses}D`

export function statsLines(stats: PlayerStats, year: number) {
  return {
    year: `${year}: ${plural(stats.year.wins, "vitória", "vitórias")}, ${plural(stats.year.losses, "derrota", "derrotas")} (${percent(stats.year.percent)}) · Total: ${short(stats.total)} (${percent(stats.total.percent)})`,
    byRole: `Como desafiante ${short(stats.asChallenger)} · Como desafiado ${short(stats.asChallenged)}`,
    walkovers: `W.O.: deu ${stats.walkoversGiven}, recebeu ${stats.walkoversReceived} · Desistências: ${stats.retirements}`,
    streak: stats.streak
      ? `Sequência: ${
          stats.streak.kind === "win"
            ? stats.streak.count === 1
              ? "1 vitória"
              : `${stats.streak.count} vitórias seguidas`
            : stats.streak.count === 1
              ? "1 derrota"
              : `${stats.streak.count} derrotas seguidas`
        }`
      : null,
  }
}

export function suggestionsHeader(count: number): string {
  return `Você pode desafiar ${plural(count, "jogador", "jogadores")}. É sugestão, não previsão.`
}

const letter = (result: "win" | "loss") => (result === "win" ? "V" : "D")

export function suggestionLines(item: Suggestion) {
  const h2h = item.headToHead
  const record = h2h.wins + h2h.losses > 0 ? `Confronto ${h2h.wins}V ${h2h.losses}D` : "Confronto: nenhum"
  const recent = item.recent.length ? item.recent.map(letter).join(" ") : "nenhum"
  return {
    title: `${item.target.position}º ${item.name} · ${
      item.distance > 0 ? `${item.distance} acima` : `${-item.distance} abaixo`
    }`,
    reason: item.reason,
    // "Últimos jogos", não "dele": há categorias femininas
    record: `${record} · Últimos jogos: ${recent}`,
    risk: item.riskText,
  }
}

export function situationText(situation: HistorySituation): string {
  const year =
    situation.yearCount === null
      ? `0/${situation.yearTrigger} no ano (vale a partir de ${situation.yearRuleStart.slice(0, 4)})`
      : `${situation.yearCount}/${situation.yearTrigger} no ano`
  return `Ponto azul: ${situation.bluePoint ? "sim" : "não"} · W.O.: ${situation.consecutive}/${situation.consecutiveTrigger} seguidos · ${year}`
}

export function lastResultLine(
  item: { month: string; outcome: GameOutcome; opponentName: string },
  now: Date
): string {
  const monthYear = item.month.slice(0, 4)
  const month = `${SHORT_MONTHS[Number(item.month.slice(5, 7)) - 1] ?? item.month}${monthYear !== yearOf(now) ? `/${monthYear}` : ""}`
  return `${month} · ${gameResultSentence(item.outcome, item.opponentName)}`
}

// Partes de uma linha separadas por " · ": a tela quebra a linha só entre elas
// ("Como desafiado 3V 1D" não se parte no meio).
export function textParts(text: string): string[] {
  return text.split(" · ")
}

// B5 (spec 2026-12-04-blocos-6-7): o resultado só pode ser lançado depois dos 5
// minutos de cancelar. Antes disso, "Resultado liberado às 07:05"; depois, null.
export function resultOpensText(resultOpensAt: string, now: Date): string | null {
  const opens = new Date(resultOpensAt)
  if (Number.isNaN(opens.getTime()) || now.getTime() >= opens.getTime()) return null
  return `Resultado liberado às ${formatTimeInAppTz(opens)}`
}
