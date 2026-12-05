import type { ChallengePhase, ChallengeTarget } from "@/lib/domain/challenge-eligibility"
import {
  chartPoints,
  gameOutcomeFor,
  headToHead,
  type GameOutcome,
  type GameRow,
  type HistoryMonthPositions,
} from "@/lib/domain/player-history"
import type { ReturnMode } from "@/lib/domain/license-return"

// Dashboard do jogador (spec 2026-12-03-dashboard-jogador-design.md), sem banco:
// o estado do "O que fazer agora", as estatísticas, a sequência e as sugestões.
// As contas de jogo são as do histórico (gameOutcomeFor).

export type RoundGame = {
  id: number
  opponentName: string
  opponentPosition: number | null
  opponentPhone: string | null
  scheduledFor: string
  dateToBeAgreed: boolean
  isChallenger: boolean
  outcome: GameOutcome
  // Jogo de volta da licença (spec 2026-12-04-volta-licenca-design.md, Telas)
  licenseReturn?: boolean
  // B5: quando o resultado pode ser lançado (criação + 5 minutos de cancelar)
  resultOpensAt: string
}

export type NextActionInput = {
  suspended: boolean
  monthSaved: boolean
  roundMonth: string | null
  roundGame: RoundGame | null
  phase: ChallengePhase | null
  windows: {
    roundStart: string
    blueStart: string
    blueEnd: string | null
    openStart: string
    openEnd: string | null
  } | null
  matchesDeadline: string | null
  isBlue: boolean
  challengeableCount: number
  // Rodadas independentes (spec 2026-12-04): nome da rodada do mês e, sem
  // rodada aberta, a próxima programada.
  roundLabel?: string | null
  nextRound?: { label: string; opensAt: string } | null
  // Volta da licença (spec 2026-12-04-volta-licenca-design.md): de onde saiu,
  // a volta marcada, se há rodada aberta agora e quantos jogadores estão na
  // lista hoje (a volta entra no máximo no fim da lista).
  licenseReturn?: { licensePosition: number | null; mode: ReturnMode | null; roundOpen: boolean; activeCount?: number }
}

export type NextAction =
  | {
      kind: "suspended"
      licensePosition: number | null
      // Onde a volta entra com a lista de hoje: 1 abaixo de onde saiu, no
      // máximo no fim da lista (R4). Pode mudar até a abertura.
      returnPosition: number | null
      returnMode: ReturnMode | null
      roundOpen: boolean
      nextRound: { label: string; opensAt: string } | null
    }
  | { kind: "saved"; month: string | null; label?: string }
  | { kind: "game_done"; game: RoundGame; matchesDeadline: string | null }
  | { kind: "game_pending"; game: RoundGame; matchesDeadline: string | null }
  | {
      kind: "before_round"
      month: string | null
      label?: string
      opensAt: string
      blueUntil: string
      openFrom: string
    }
  | { kind: "blue_self"; until: string }
  | { kind: "blue_other"; until: string; openFrom: string }
  | { kind: "waiting_open"; openFrom: string }
  | { kind: "open"; count: number; until: string | null }
  | { kind: "closed" }
  | { kind: "no_round"; next?: { label: string; opensAt: string } | null }

// O primeiro estado que valer, na ordem da tabela do spec.
export function nextAction(input: NextActionInput): NextAction {
  if (input.suspended) {
    const from = input.licenseReturn?.licensePosition ?? null
    const activeCount = input.licenseReturn?.activeCount
    return {
      kind: "suspended",
      licensePosition: from,
      returnPosition: from === null ? null : activeCount === undefined ? from + 1 : Math.min(from + 1, activeCount + 1),
      returnMode: input.licenseReturn?.mode ?? null,
      roundOpen: input.licenseReturn?.roundOpen ?? false,
      nextRound: input.nextRound ?? null,
    }
  }
  const label = input.roundLabel ? { label: input.roundLabel } : {}
  if (input.monthSaved) return { kind: "saved", month: input.roundMonth, ...label }
  if (input.roundGame) {
    return {
      kind: input.roundGame.outcome.result === "pending" ? "game_pending" : "game_done",
      game: input.roundGame,
      matchesDeadline: input.matchesDeadline,
    }
  }
  const windows = input.windows
  if (!windows || !input.phase) {
    return input.nextRound === undefined ? { kind: "no_round" } : { kind: "no_round", next: input.nextRound }
  }
  const blueUntil = windows.blueEnd ?? windows.openStart
  switch (input.phase) {
    case "before":
    case "waiting_blue":
      return {
        kind: "before_round",
        month: input.roundMonth,
        ...label,
        opensAt: input.phase === "before" ? windows.roundStart : windows.blueStart,
        blueUntil,
        openFrom: windows.openStart,
      }
    case "blue":
      return input.isBlue
        ? { kind: "blue_self", until: blueUntil }
        : { kind: "blue_other", until: blueUntil, openFrom: windows.openStart }
    case "waiting_open":
      return { kind: "waiting_open", openFrom: windows.openStart }
    case "open":
      return input.challengeableCount > 0
        ? { kind: "open", count: input.challengeableCount, until: windows.openEnd }
        : { kind: "closed" }
    default:
      return { kind: "closed" }
  }
}

type WinLoss = { wins: number; losses: number }
type Streak = { kind: "win" | "loss"; count: number }

export type PlayerStats = {
  year: WinLoss & { percent: number | null }
  total: WinLoss & { percent: number | null }
  asChallenger: WinLoss
  asChallenged: WinLoss
  walkoversGiven: number
  walkoversReceived: number
  retirements: number
  streak: Streak | null
}

const winLoss = (outcomes: GameOutcome[]): WinLoss => ({
  wins: outcomes.filter((outcome) => outcome.result === "win").length,
  losses: outcomes.filter((outcome) => outcome.result === "loss").length,
})

const withPercent = (value: WinLoss) => ({
  ...value,
  percent:
    value.wins + value.losses > 0 ? Math.round((value.wins * 100) / (value.wins + value.losses)) : null,
})

// `games` do mais novo para o mais velho, só a categoria atual.
export function playerStats(
  games: Array<{ month: string; outcome: GameOutcome }>,
  year: number
): PlayerStats {
  const played = games.filter((game) => game.outcome.result !== "pending")
  const thisYear = played.filter((game) => game.month.startsWith(`${year}-`)).map((game) => game.outcome)
  const all = played.map((game) => game.outcome)

  let streak: Streak | null = null
  for (const outcome of all) {
    if (outcome.result !== "win" && outcome.result !== "loss") break
    if (!streak) streak = { kind: outcome.result, count: 1 }
    else if (streak.kind === outcome.result) streak.count += 1
    else break
  }

  return {
    year: withPercent(winLoss(thisYear)),
    total: withPercent(winLoss(all)),
    asChallenger: winLoss(thisYear.filter((outcome) => outcome.role === "challenger")),
    asChallenged: winLoss(thisYear.filter((outcome) => outcome.role === "challenged")),
    walkoversGiven: thisYear.filter((outcome) => outcome.walkoverGiven).length,
    walkoversReceived: thisYear.filter((outcome) => outcome.walkoverReceived).length,
    retirements: thisYear.filter((outcome) => outcome.retired).length,
    streak,
  }
}

export function streakText(streak: Streak | null): string | null {
  if (!streak) return null
  if (streak.kind === "win") return streak.count === 1 ? "1 vitória" : `${streak.count} vitórias seguidas`
  return streak.count === 1 ? "1 derrota" : `${streak.count} derrotas seguidas`
}

export type SuggestionInput = {
  target: ChallengeTarget
  name: string
  // Confronto direto comigo; lastResults do meu ponto de vista, do mais novo ao mais velho
  headToHead: { wins: number; losses: number; lastResults: Array<"win" | "loss"> }
  // Últimos jogos dele (qualquer adversário, na categoria), do mais novo ao mais velho
  recent: Array<"win" | "loss">
}

export type Suggestion = SuggestionInput & { distance: number; reason: string | null; riskText: string }

const MAX_SUGGESTIONS = 3

const leadingRun = (results: Array<"win" | "loss">, kind: "win" | "loss") => {
  let count = 0
  for (const result of results) {
    if (result !== kind) break
    count += 1
  }
  return count
}

const headToHeadReason = (h2h: SuggestionInput["headToHead"]) => {
  if (h2h.wins <= h2h.losses) return null
  const run = leadingRun(h2h.lastResults, "win")
  if (run >= 2) return `Você venceu os ${run} últimos confrontos`
  const total = h2h.wins + h2h.losses
  return `Você venceu ${h2h.wins} de ${total} ${total === 1 ? "confronto" : "confrontos"}`
}

const badFormReason = (recent: SuggestionInput["recent"]) => {
  const lastThree = recent.slice(0, 3)
  if (lastThree.filter((result) => result === "loss").length < 2) return null
  const run = leadingRun(lastThree, "loss")
  return run >= 2 ? `Perdeu os últimos ${run} jogos` : "Perdeu 2 dos últimos 3 jogos"
}

const BALANCED_REASON = "Maior ganho de posições com retrospecto equilibrado"

// Risco da derrota: cai a mesma distância, sem passar do último lugar da lista.
const riskText = (viewerPosition: number, distance: number, lastPosition: number) => {
  const fallsTo = Math.min(viewerPosition + distance, Math.max(lastPosition, viewerPosition))
  return fallsTo === viewerPosition
    ? `Se perder, você continua em ${viewerPosition}º`
    : `Se perder, você cai até ${fallsTo}º`
}

export function pickSuggestions(input: {
  viewerPosition: number
  isAccess: boolean
  // Última posição da lista (quem não está de licença)
  lastPosition: number
  candidates: SuggestionInput[]
}): Suggestion[] {
  const items = input.candidates.map((candidate) => {
    const distance = input.viewerPosition - candidate.target.position
    return {
      ...candidate,
      distance,
      reason: null as string | null,
      riskText: input.isAccess
        ? "Se perder, você vai para o último lugar"
        : riskText(input.viewerPosition, distance, input.lastPosition),
    }
  })
  const byGain = (a: Suggestion, b: Suggestion) => b.distance - a.distance || a.target.position - b.target.position
  const picked: Suggestion[] = []
  const criteria: Array<(item: Suggestion) => string | null> = [
    (item) => headToHeadReason(item.headToHead),
    (item) => badFormReason(item.recent),
    (item) => (item.headToHead.wins === item.headToHead.losses ? BALANCED_REASON : null),
  ]
  for (const reasonOf of criteria) {
    // Só quem está acima é sugestão; o de acesso pode desafiar quem está logo
    // abaixo (outro de acesso), mas isso nunca é ganho.
    const matches = items
      .filter((item) => !picked.includes(item) && item.distance > 0)
      .map((item) => ({ item, reason: reasonOf(item) }))
      .filter((entry) => entry.reason !== null)
      .sort((a, b) => byGain(a.item, b.item))
    for (const { item, reason } of matches) {
      if (picked.length >= MAX_SUGGESTIONS) break
      item.reason = reason
      picked.push(item)
    }
  }
  const rest = items.filter((item) => !picked.includes(item)).sort((a, b) => a.target.position - b.target.position)
  return [...picked, ...rest]
}

// O cartão de sugestões nunca contradiz o "O que fazer agora": com licença,
// mês salvo (o admin ainda pode desafiar) ou jogo na rodada, não aparece.
export function suggestionsVisible(action: NextAction, count: number): boolean {
  const blocked: Array<NextAction["kind"]> = ["suspended", "saved", "game_pending", "game_done"]
  return count > 0 && !blocked.includes(action.kind)
}

// Jogo da rodada (lista do mais novo ao mais velho): o pendente primeiro, que é
// o que pede ação; senão o mais recente.
export function pickRoundGame<T extends { outcome: GameOutcome }>(games: T[]): T | null {
  return games.find((game) => game.outcome.result === "pending") ?? games[0] ?? null
}

// Mini-gráfico: as últimas posições finais (pula recesso), sem o mês da rodada
// aberta, como o gráfico do histórico.
export function recentChart(
  months: HistoryMonthPositions[],
  openMonth: string | null,
  limit = 6
): Array<{ month: string; position: number }> {
  return chartPoints(months.filter((item) => item.month !== openMonth)).slice(-limit)
}

type DatedGame = GameRow & { month: string }

const newestFirst = (a: DatedGame, b: DatedGame) => b.month.localeCompare(a.month) || b.id - a.id

const decided = (result: GameOutcome["result"]): result is "win" | "loss" =>
  result === "win" || result === "loss"

// Confronto direto com cada adversário, do meu ponto de vista (contas do
// histórico); W.O. duplo e jogo sem resultado ficam fora.
export function headToHeadByOpponent(
  viewerId: number,
  rows: DatedGame[]
): Map<number, SuggestionInput["headToHead"]> {
  const byOpponent = new Map<number, DatedGame[]>()
  for (const row of rows) {
    const opponentId = row.challengerId === viewerId ? row.challengedId : row.challengerId
    byOpponent.set(opponentId, [...(byOpponent.get(opponentId) ?? []), row])
  }
  return new Map(
    [...byOpponent].map(([opponentId, games]) => {
      const result = headToHead(viewerId, games)
      return [
        opponentId,
        {
          wins: result.wins,
          losses: result.losses,
          lastResults: result.items.map((item) => item.result).filter(decided),
        },
      ]
    })
  )
}

// Últimos resultados de cada jogador, contra qualquer adversário, do mais novo
// ao mais velho; W.O. duplo e jogo sem resultado ficam fora.
export function recentResultsByPlayer(
  playerIds: number[],
  rows: DatedGame[],
  limit = 3
): Map<number, Array<"win" | "loss">> {
  const sorted = [...rows].sort(newestFirst)
  return new Map(
    playerIds.map((playerId) => [
      playerId,
      sorted
        .filter((row) => row.challengerId === playerId || row.challengedId === playerId)
        .map((row) => gameOutcomeFor(playerId, row).result)
        .filter(decided)
        .slice(0, limit),
    ])
  )
}

// Quem está suspenso na categoria: com posição de licença está "em licença";
// sem ela, "inativo" (como no Dashboard antigo). Ordem: posição de licença,
// depois posição; sem número vai para o fim.
export function leaveLists<T extends { isSuspended: boolean; licensePosition: number | null; position: number | null }>(
  members: T[]
): { onLeave: T[]; inactive: T[] } {
  const orderOf = (value: number | null) => value ?? Number.MAX_SAFE_INTEGER
  const suspended = members
    .filter((member) => member.isSuspended)
    .sort(
      (a, b) =>
        orderOf(a.licensePosition) - orderOf(b.licensePosition) || orderOf(a.position) - orderOf(b.position)
    )
  return {
    onLeave: suspended.filter((member) => member.licensePosition !== null),
    inactive: suspended.filter((member) => member.licensePosition === null),
  }
}
