import type {
  CrossedPlayer,
  OwnGame,
  PositionChange,
} from "@/lib/domain/position-change"
import {
  WALKOVER_PENALTY_POSITIONS,
  type WalkoverPenaltyReason,
} from "@/lib/domain/walkover-rules"

// Texto da explicação da mudança de posição (item 4, aprovado em 03/12/2026;
// limite de queda, nome e sobrenome e links das regras no item 2.4, spec
// 2026-12-03-historico-jogador-design.md).
// Sem "você": a janela do Ranking mostra a explicação de outros jogadores.

export type RuleRef = "7.1" | "7.3" | "7.4" | "7.6" | "7.7" | "7.8" | "7.9" | "7.10"
export type ExplanationLine = { text: string; rules: RuleRef[] }

export type PositionChangeText = {
  summary: string
  // > 0 subiu; < 0 caiu; 0 manteve; null entrou no mês
  delta: number | null
  own: ExplanationLine[]
  passedAhead: { items: string[]; more: number }
  fellBehind: { title: string; items: string[]; more: number }
  // "7.1" quando alguém passou à frente vencendo
  passedRule: RuleRef | null
  // Mês calculado pela regra anterior: só os fatos, sem limite nem regra
  legacy: boolean
  // Mudanças registradas antes da foto de início do mês ("Antes de a rodada
  // começar"); só para o próprio jogador (spec 2026-12-04-historico-acoes, R4)
  beforeRound?: string[]
}

// Decisão do usuário (opção A, 03/12/2026): até out/2026 os meses foram
// fechados pela regra antiga do app, e o gravado nem sempre segue a regra de
// hoje (mar/2026: penalidades nunca aplicadas; out/2026: penalidade em dobro;
// quedas além do limite). Novembro/2026 foi recalculado com a regra atual.
export const CURRENT_RULES_FROM = "2026-11"

const MAX_ITEMS = 5

// Nome e sobrenome (há "Marquinho" e "Marquinhos"); sem nome, o apelido.
export const playerFullName = (
  user: { first_name: string | null; last_name: string | null; nickname: string | null } | undefined,
  userId: number
) => {
  const fullName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.replace(/\s+/g, " ").trim()
  return fullName || user?.nickname?.trim() || `Jogador ${userId}`
}

export const ruleHref = (rule: RuleRef) => `/regulamento#item-${rule.replace(".", "-")}`

const withPosition = (name: string, position: number | null) =>
  position === null ? name : `${name} (${position}º)`

const positionsLabel = (count: number) => `${count} ${count === 1 ? "posição" : "posições"}`

type Context = {
  nameOf: (userId: number) => string
  penaltyReasons: WalkoverPenaltyReason[]
  // "2026-11"
  month: string
  // Maior posição de fim do mês (o último lugar)
  lastPosition: number
  // Limite do desafio normal (regulamento 3): acima disso, só desafio de acesso
  maxPositionsUp: number
  // Mudanças registradas no período do mês (só quando o próprio jogador olha)
  logged?: { beforeRound: string[]; duringRound: string[] }
}

const isChallengerLoss = (game: OwnGame) =>
  game.role === "challenger" && (game.outcome === "lost" || game.outcome === "walkover_given")

// Limite de queda (regulamento 7.4): início + distância; no W.O. duplo, início + 1.
const fallLimit = (game: OwnGame, start: number | null) => {
  if (start === null) return null
  if (game.outcome === "double_walkover") return start + 1
  if (!isChallengerLoss(game) || game.opponentStart === null) return null
  return start + (start - game.opponentStart)
}

// Desafio de acesso perdido (regulamento 7.1): pela marca gravada no desafio.
// Desafio antigo, sem a marca: distância acima do limite normal só no acesso;
// ou terminou no último lugar, além do limite de queda, sem penalidade.
const lostAccess = (game: OwnGame, change: PositionChange, context: Context, limit: number | null) => {
  if (!isChallengerLoss(game)) return false
  if (game.access !== null) return game.access
  const start = change.startPosition
  if (start !== null && game.opponentStart !== null && start - game.opponentStart > context.maxPositionsUp) {
    return true
  }
  return (
    limit !== null &&
    context.penaltyReasons.length === 0 &&
    change.endPosition === context.lastPosition &&
    change.endPosition > limit + 1
  )
}

const legacyLine = (game: OwnGame, nameOf: (userId: number) => string): string => {
  const opponent = nameOf(game.opponentId)
  const who = withPosition(opponent, game.opponentStart)
  const lost = game.retired ? "perdeu por desistência" : "perdeu"
  switch (game.outcome) {
    case "walkover_given":
      return `Não compareceu contra ${opponent} (W.O.).`
    case "walkover_received":
      return `${who} não compareceu (vitória por W.O.).`
    case "double_walkover":
      return `W.O. duplo com ${opponent}.`
    default: {
      const verb = game.outcome === "won" ? "venceu" : lost
      return game.role === "challenger"
        ? `Desafiou ${who} e ${verb}.`
        : `Defendeu a posição contra ${who} e ${verb}.`
    }
  }
}

const ownLines = (
  game: OwnGame,
  change: PositionChange,
  context: Context
): ExplanationLine[] => {
  const { nameOf } = context
  const opponent = nameOf(game.opponentId)
  const who = withPosition(opponent, game.opponentStart)
  const start = change.startPosition
  const end = change.endPosition
  const penalized = context.penaltyReasons.length > 0
  const limit = fallLimit(game, start)

  if (game.outcome === "won") {
    return [
      game.role === "challenger"
        ? { text: `Desafiou ${who} e venceu.`, rules: ["7.1"] }
        : { text: `Defendeu a posição contra ${who} e venceu.`, rules: [] },
    ]
  }
  if (game.outcome === "walkover_received") {
    return [
      { text: `${who} não compareceu (vitória por W.O.).`, rules: game.role === "challenger" ? ["7.1"] : [] },
    ]
  }
  if (game.role === "challenged" && game.outcome !== "double_walkover") {
    const text =
      game.outcome === "walkover_given"
        ? `Não compareceu contra ${opponent} (W.O.): fica atrás de quem o venceu.`
        : `Defendeu a posição contra ${who} e ${game.retired ? "perdeu por desistência" : "perdeu"}: fica atrás de quem o venceu.`
    return [{ text, rules: ["7.7"] }]
  }
  // Desafio de volta da licença perdido: quem voltou não cai pelo jogo; no
  // W.O. duplo, o adversário também não (regulamento 7.10).
  if (game.licenseReturn && (game.role === "challenger" || game.outcome === "double_walkover")) {
    const text =
      game.outcome === "double_walkover"
        ? `W.O. duplo com ${opponent} no desafio de volta da licença: não cai por esse jogo.`
        : game.outcome === "walkover_given"
          ? `Não compareceu contra ${who} no desafio de volta da licença (W.O.): não cai por essa derrota.`
          : `Desafiou ${who} no desafio de volta da licença e ${game.retired ? "perdeu por desistência" : "perdeu"}: não cai por essa derrota.`
    return [{ text, rules: ["7.10"] }]
  }
  // Desafio de acesso perdido: vai para o último lugar (regulamento 7.1).
  if (lostAccess(game, change, context, limit)) {
    const text =
      game.outcome === "walkover_given"
        ? `Não compareceu contra ${who} num desafio de acesso (W.O.): foi para o último lugar.`
        : `Desafiou ${who} num desafio de acesso e ${game.retired ? "perdeu por desistência" : "perdeu"}: foi para o último lugar.`
    return [{ text, rules: ["7.1"] }]
  }
  // Sem posição de início (entrou no meio do mês): sem limite de queda, só o fato.
  if (limit === null || start === null) {
    return [{ text: legacyLine(game, nameOf), rules: [] }]
  }

  const fellLess = !penalized && end < limit && end > start
  const main: ExplanationLine = {
    text:
      game.outcome === "double_walkover"
        ? `W.O. duplo com ${opponent}: podia cair até o ${limit}º.`
        : game.outcome === "walkover_given"
          ? `Não compareceu contra ${who}, ${positionsLabel(start - (game.opponentStart ?? start))} acima (W.O.): podia cair até o ${limit}º (limite de queda).`
          : `Desafiou ${who}, ${positionsLabel(start - (game.opponentStart ?? start))} acima, e ${game.retired ? "perdeu por desistência" : "perdeu"}: podia cair até o ${limit}º (limite de queda).`,
    rules: fellLess ? ["7.4", "7.3"] : ["7.4"],
  }
  const lines = [main]
  if (!penalized && end === limit + 1) {
    lines.push({
      text: "Terminou 1 abaixo do limite: outro jogador que perdeu tinha ranking melhor.",
      rules: ["7.4"],
    })
  }
  if (end < start) {
    lines.push({
      text: "Subiu junto com a fila: quem caiu para trás tinha ranking pior e quem venceu não podia passá-lo.",
      rules: ["7.6"],
    })
  }
  return lines
}

const penaltyLine = (reasons: WalkoverPenaltyReason[]): ExplanationLine => {
  const label = reasons
    .map((reason) => (reason === "consecutive" ? "2 seguidos" : "3 no ano"))
    .join(" e ")
  return {
    text: `Perdeu ${WALKOVER_PENALTY_POSITIONS} posições pela penalidade de W.O. (${label}).`,
    rules: ["7.8"],
  }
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
  context: Context
): PositionChangeText {
  const legacy = context.month < CURRENT_RULES_FROM
  const own: ExplanationLine[] = legacy
    ? change.ownGames.map((game) => ({ text: legacyLine(game, context.nameOf), rules: [] }))
    : change.ownGames.flatMap((game) => ownLines(game, change, context))
  if (!legacy && context.penaltyReasons.length) own.push(penaltyLine(context.penaltyReasons))
  const logged = context.logged ?? { beforeRound: [], duringRound: [] }
  own.push(...logged.duringRound.map((text) => ({ text, rules: [] as RuleRef[] })))
  const hasLogged = logged.beforeRound.length + logged.duringRound.length > 0

  const start = change.startPosition
  const fellLessThanLimit =
    !legacy &&
    !context.penaltyReasons.length &&
    start !== null &&
    change.ownGames.some((game) => {
      const limit = fallLimit(game, start)
      return limit !== null && change.endPosition < limit && change.endPosition > start
    })

  return {
    summary: summaryOf(change),
    delta: start === null ? null : start - change.endPosition,
    own: own.length
      ? own
      : change.movedWithoutGame
        ? // O texto genérico só aparece quando o período não tem nenhum registro.
          hasLogged
          ? []
          : [
              {
                text: "Mudança sem jogo no mês (licença ou ajuste da administração).",
                rules: legacy ? [] : ["7.9"],
              },
            ]
        : [{ text: "Não jogou neste mês.", rules: [] }],
    passedAhead: limited(change.passedAhead, context.nameOf),
    fellBehind: {
      title: fellLessThanLimit ? "Caiu menos que o limite porque ficaram atrás:" : "Caíram para trás:",
      ...limited(change.fellBehind, context.nameOf),
    },
    passedRule:
      !legacy && change.passedAhead.some((player) => player.reason.kind === "won") ? "7.1" : null,
    legacy,
    ...(logged.beforeRound.length ? { beforeRound: logged.beforeRound } : {}),
  }
}
