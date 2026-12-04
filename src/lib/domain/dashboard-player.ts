import type { ChallengePhase, ChallengeTarget } from "@/lib/domain/challenge-eligibility"
import type { GameOutcome } from "@/lib/domain/player-history"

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
}

export type NextAction =
  | { kind: "suspended" }
  | { kind: "saved"; month: string | null }
  | { kind: "game_done"; game: RoundGame; matchesDeadline: string | null }
  | { kind: "game_pending"; game: RoundGame; matchesDeadline: string | null }
  | { kind: "before_round"; month: string | null; opensAt: string; blueUntil: string; openFrom: string }
  | { kind: "blue_self"; until: string }
  | { kind: "blue_other"; until: string; openFrom: string }
  | { kind: "waiting_open"; openFrom: string }
  | { kind: "open"; count: number; until: string | null }
  | { kind: "closed" }
  | { kind: "no_round" }

// O primeiro estado que valer, na ordem da tabela do spec.
export function nextAction(input: NextActionInput): NextAction {
  if (input.suspended) return { kind: "suspended" }
  if (input.monthSaved) return { kind: "saved", month: input.roundMonth }
  if (input.roundGame) {
    return {
      kind: input.roundGame.outcome.result === "pending" ? "game_pending" : "game_done",
      game: input.roundGame,
      matchesDeadline: input.matchesDeadline,
    }
  }
  const windows = input.windows
  if (!windows || !input.phase) return { kind: "no_round" }
  const blueUntil = windows.blueEnd ?? windows.openStart
  switch (input.phase) {
    case "before":
    case "waiting_blue":
      return {
        kind: "before_round",
        month: input.roundMonth,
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

export function pickSuggestions(input: {
  viewerPosition: number
  isAccess: boolean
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
        : `Se perder, você cai até ${input.viewerPosition + distance}º`,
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
    const matches = items
      .filter((item) => !picked.includes(item))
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
