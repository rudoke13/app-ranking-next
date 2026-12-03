import type {
  CrossedPlayer,
  OwnGame,
  PositionChange,
} from "@/lib/domain/position-change"
import {
  WALKOVER_PENALTY_POSITIONS,
  type WalkoverPenaltyReason,
} from "@/lib/domain/walkover-rules"

// Texto da explicação da mudança de posição (item 4, aprovado em 03/12/2026).
// Sem "você": a janela do Ranking mostra a explicação de outros jogadores.

export type PositionChangeText = {
  summary: string
  // > 0 subiu; < 0 caiu; 0 manteve; null entrou no mês
  delta: number | null
  own: string[]
  passedAhead: { items: string[]; more: number }
  fellBehind: { items: string[]; more: number }
  showRule: boolean
}

export const POSITION_RULE_TEXT =
  "Quem vence como desafiante fica com a posição do desafiado, e quem estava entre os dois desce uma."

const MAX_ITEMS = 5

// Como no "Como foi calculado" do admin: apelido, senão nome e sobrenome.
export const shortPlayerName = (
  user: { first_name: string | null; last_name: string | null; nickname: string | null } | undefined,
  userId: number
) => {
  const nickname = user?.nickname?.trim() ?? ""
  const fullName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.replace(/\s+/g, " ").trim()
  return nickname || fullName || `Jogador ${userId}`
}

const withPosition = (name: string, position: number | null) =>
  position === null ? name : `${name} (${position}º)`

const ownLine = (game: OwnGame, nameOf: (userId: number) => string) => {
  const opponent = nameOf(game.opponentId)
  switch (game.outcome) {
    case "walkover_given":
      return `Não compareceu contra ${opponent} (W.O.).`
    case "walkover_received":
      return `${withPosition(opponent, game.opponentStart)} não compareceu (vitória por W.O.).`
    case "double_walkover":
      return `W.O. duplo com ${opponent}.`
    default: {
      const verb = game.outcome === "won" ? "venceu" : "perdeu"
      const who = withPosition(opponent, game.opponentStart)
      return game.role === "challenger"
        ? `Desafiou ${who} e ${verb}.`
        : `Defendeu a posição contra ${who} e ${verb}.`
    }
  }
}

const penaltyLine = (reasons: WalkoverPenaltyReason[]) => {
  const label = reasons
    .map((reason) => (reason === "consecutive" ? "2 seguidos" : "3 no ano"))
    .join(" e ")
  return `Perdeu ${WALKOVER_PENALTY_POSITIONS} posições pela penalidade de W.O. (${label}).`
}

const crossedLine = (player: CrossedPlayer, nameOf: (userId: number) => string) => {
  const name = nameOf(player.userId)
  const who = player.startPosition === null ? name : `${name} (era ${player.startPosition}º)`
  const reason = player.reason
  switch (reason.kind) {
    case "won":
      return `${who} venceu ${withPosition(nameOf(reason.opponentId), reason.opponentStart)}`
    case "lost_challenge":
      return `${who} desafiou ${nameOf(reason.opponentId)} e perdeu`
    case "lost_defense":
      return `${who} perdeu a posição para ${nameOf(reason.opponentId)}`
    case "walkover":
      return `${who} não compareceu (W.O.)`
    case "double_walkover":
      return `${who} teve W.O. duplo`
    case "entered":
      return `${name} entrou no ranking`
    case "left":
      return `${who} saiu do ranking`
    case "other":
      return `${who}: sem jogo no mês (licença ou ajuste da administração)`
  }
}

const limited = (players: CrossedPlayer[], nameOf: (userId: number) => string) => ({
  items: players.slice(0, MAX_ITEMS).map((player) => crossedLine(player, nameOf)),
  more: Math.max(0, players.length - MAX_ITEMS),
})

const summaryOf = (change: PositionChange) => {
  const { startPosition: start, endPosition: end } = change
  if (start === null) return `Entrou no ranking neste mês, em ${end}º`
  if (start === end) return `Manteve a posição: ${start}º`
  const delta = start - end
  const label = delta > 0 ? `subiu ${delta}` : `caiu ${-delta}`
  return `Começou em ${start}º e terminou em ${end}º (${label})`
}

export function describePositionChange(
  change: PositionChange,
  context: { nameOf: (userId: number) => string; penaltyReasons: WalkoverPenaltyReason[] }
): PositionChangeText {
  const own = change.ownGames.map((game) => ownLine(game, context.nameOf))
  if (context.penaltyReasons.length) own.push(penaltyLine(context.penaltyReasons))
  return {
    summary: summaryOf(change),
    delta: change.startPosition === null ? null : change.startPosition - change.endPosition,
    own: own.length
      ? own
      : [
          change.movedWithoutGame
            ? "Mudança sem jogo no mês (licença ou ajuste da administração)."
            : "Não jogou neste mês.",
        ],
    passedAhead: limited(change.passedAhead, context.nameOf),
    fellBehind: limited(change.fellBehind, context.nameOf),
    showRule: change.passedAhead.some((player) => player.reason.kind === "won"),
  }
}
