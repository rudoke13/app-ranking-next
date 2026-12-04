import { resolveChallengeStatus, resolveChallengeWinner } from "@/lib/challenges/result"
import { shiftMonthValue } from "@/lib/date"

// Histórico do jogador (itens 2.1 e 2.2, spec 2026-12-03-historico-jogador-design.md).
// Sem banco: decide os meses (recesso, em andamento, fechado, fora do ranking),
// o resultado de cada jogo para um jogador, o resumo do ano, o gráfico e o
// confronto direto. Meses no formato "2026-11".

export type HistoryMonthKind = "recess" | "in_progress" | "closed" | "out"

export type HistoryMonthPositions = {
  month: string
  kind: HistoryMonthKind
  startPosition: number | null
  endPosition: number | null
  // Sem foto de fim (set a nov/2025): posição de início do mês seguinte
  endEstimated: boolean
  // Foto de fim gravada (Salvar) e a rodada ainda aberta
  awaitingClose: boolean
}

export type GameRow = {
  id: number
  challengerId: number
  challengedId: number
  status: string
  winner: "challenger" | "challenged" | null
  challengerGames: number | null
  challengedGames: number | null
  challengerTiebreak: number | null
  challengedTiebreak: number | null
  challengerWalkover: boolean
  challengedWalkover: boolean
  challengerRetired: boolean
  challengedRetired: boolean
}

export type GameOutcome = {
  role: "challenger" | "challenged"
  opponentId: number
  result: "win" | "loss" | "double_wo" | "pending"
  // Do ponto de vista do jogador: "6/4", "7/6 (7/5)"; null em W.O. ou sem placar
  score: string | null
  walkoverGiven: boolean
  walkoverReceived: boolean
  retired: boolean
}

export type YearSummary = {
  games: number
  wins: number
  losses: number
  // Vezes que o jogador não compareceu (inclui W.O. duplo)
  walkovers: number
  retirements: number
  best: { position: number; month: string } | null
  worst: { position: number; month: string } | null
}

export type HeadToHeadItem = {
  id: number
  month: string
  viewerRole: "challenger" | "challenged"
  result: GameOutcome["result"]
  score: string | null
  walkover: boolean
  retired: boolean
}

export type HeadToHead = { wins: number; losses: number; items: HeadToHeadItem[] }

export function monthRange(first: string, last: string): string[] {
  const months: string[] = []
  for (let month = first; month <= last; month = shiftMonthValue(month, 1)) {
    months.push(month)
  }
  return months
}

export function classifyHistoryMonths(input: {
  months: string[]
  roundMonths: Set<string>
  openMonth: string | null
  starts: Map<string, number>
  ends: Map<string, number>
  nextStartOf: (month: string) => number | null
  gameMonths: Set<string>
}): HistoryMonthPositions[] {
  return input.months.map((month) => {
    const empty = { month, startPosition: null, endPosition: null, endEstimated: false, awaitingClose: false }
    if (!input.roundMonths.has(month)) return { ...empty, kind: "recess" }

    const startPosition = input.starts.get(month) ?? null
    const savedEnd = input.ends.get(month)
    if (month === input.openMonth && savedEnd === undefined) {
      return { ...empty, kind: "in_progress", startPosition }
    }
    if (startPosition === null && savedEnd === undefined && !input.gameMonths.has(month)) {
      return { ...empty, kind: "out" }
    }
    const estimated = savedEnd === undefined ? input.nextStartOf(month) : null
    return {
      month,
      kind: "closed",
      startPosition,
      endPosition: savedEnd ?? estimated,
      endEstimated: savedEnd === undefined && estimated !== null,
      awaitingClose: month === input.openMonth && savedEnd !== undefined,
    }
  })
}

// Os meses do histórico a partir do que está gravado: do primeiro mês com dado
// até o último (para quem está na categoria, até o mês da rodada aberta). Usado
// pelo histórico e pelo Dashboard, para as posições finais serem as mesmas.
export function historyMonthsFrom(input: {
  starts: Map<string, number>
  ends: Map<string, number>
  gameMonths: Set<string>
  roundMonths: Set<string>
  // Meses da categoria com foto de início
  categoryStartMonths: string[]
  openMonth: string | null
  isMember: boolean
}): HistoryMonthPositions[] {
  const dataMonths = [...input.starts.keys(), ...input.ends.keys(), ...input.gameMonths].sort()
  const firstMonth = dataMonths[0] ?? null
  const lastDataMonth = dataMonths[dataMonths.length - 1] ?? null
  const lastMonth =
    input.isMember && input.openMonth && (!lastDataMonth || input.openMonth > lastDataMonth)
      ? input.openMonth
      : lastDataMonth
  const startMonths = [...input.categoryStartMonths].sort()
  return classifyHistoryMonths({
    months: firstMonth && lastMonth ? monthRange(firstMonth, lastMonth) : [],
    roundMonths: input.roundMonths,
    openMonth: input.openMonth,
    starts: input.starts,
    ends: input.ends,
    nextStartOf: (month) => {
      const next = startMonths.find((value) => value > month)
      return next ? (input.starts.get(next) ?? null) : null
    },
    gameMonths: input.gameMonths,
  })
}

const scoreFor = (mine: number | null, theirs: number | null, tbMine: number | null, tbTheirs: number | null) => {
  if (mine === null || theirs === null) return null
  const tiebreak = tbMine !== null && tbTheirs !== null ? ` (${tbMine}/${tbTheirs})` : ""
  return `${mine}/${theirs}${tiebreak}`
}

export function gameOutcomeFor(userId: number, row: GameRow): GameOutcome {
  const isChallenger = row.challengerId === userId
  const mineWalkover = isChallenger ? row.challengerWalkover : row.challengedWalkover
  const theirWalkover = isChallenger ? row.challengedWalkover : row.challengerWalkover
  const source = {
    status: row.status as Parameters<typeof resolveChallengeStatus>[0]["status"],
    winner: row.winner,
    challenger_games: row.challengerGames,
    challenged_games: row.challengedGames,
    challenger_walkover: row.challengerWalkover,
    challenged_walkover: row.challengedWalkover,
    challenger_retired: row.challengerRetired,
    challenged_retired: row.challengedRetired,
  }
  const completed = resolveChallengeStatus(source) === "completed"
  const winner = completed ? resolveChallengeWinner(source) : null
  const result: GameOutcome["result"] =
    !completed
      ? "pending"
      : row.challengerWalkover && row.challengedWalkover
        ? "double_wo"
        : winner === null
          ? "pending"
          : (winner === "challenger") === isChallenger
            ? "win"
            : "loss"
  const walkover = row.challengerWalkover || row.challengedWalkover
  return {
    role: isChallenger ? "challenger" : "challenged",
    opponentId: isChallenger ? row.challengedId : row.challengerId,
    result,
    score: walkover
      ? null
      : isChallenger
        ? scoreFor(row.challengerGames, row.challengedGames, row.challengerTiebreak, row.challengedTiebreak)
        : scoreFor(row.challengedGames, row.challengerGames, row.challengedTiebreak, row.challengerTiebreak),
    walkoverGiven: mineWalkover,
    walkoverReceived: theirWalkover && !mineWalkover,
    retired: isChallenger ? row.challengerRetired : row.challengedRetired,
  }
}

const finalPositions = (months: HistoryMonthPositions[]) =>
  months
    .filter((item): item is HistoryMonthPositions & { endPosition: number } =>
      item.kind === "closed" && item.endPosition !== null
    )
    .sort((a, b) => a.month.localeCompare(b.month))

export function summarizeYear(months: HistoryMonthPositions[], outcomes: GameOutcome[]): YearSummary {
  const played = outcomes.filter((outcome) => outcome.result !== "pending")
  let best: YearSummary["best"] = null
  let worst: YearSummary["worst"] = null
  // Empate: fica o mês mais recente.
  for (const item of finalPositions(months)) {
    if (!best || item.endPosition <= best.position) best = { position: item.endPosition, month: item.month }
    if (!worst || item.endPosition >= worst.position) worst = { position: item.endPosition, month: item.month }
  }
  return {
    games: played.length,
    wins: played.filter((outcome) => outcome.result === "win").length,
    losses: played.filter((outcome) => outcome.result === "loss").length,
    walkovers: played.filter((outcome) => outcome.walkoverGiven).length,
    retirements: played.filter((outcome) => outcome.retired).length,
    best,
    worst,
  }
}

export function chartPoints(months: HistoryMonthPositions[]): Array<{ month: string; position: number }> {
  return finalPositions(months).map((item) => ({ month: item.month, position: item.endPosition }))
}

export function headToHead(viewerId: number, rows: Array<GameRow & { month: string }>): HeadToHead {
  const items = rows
    .map((row) => ({ row, outcome: gameOutcomeFor(viewerId, row) }))
    .filter(({ outcome }) => outcome.result !== "pending")
    .sort((a, b) => b.row.month.localeCompare(a.row.month) || b.row.id - a.row.id)
    .map(({ row, outcome }) => ({
      id: row.id,
      month: row.month,
      viewerRole: outcome.role,
      result: outcome.result,
      score: outcome.score,
      walkover: outcome.walkoverGiven || outcome.walkoverReceived,
      retired: row.challengerRetired || row.challengedRetired,
    }))
  return {
    wins: items.filter((item) => item.result === "win").length,
    losses: items.filter((item) => item.result === "loss").length,
    items,
  }
}

// Confronto direto: "você desafiou" ou o primeiro nome do adversário (há
// categorias femininas; "ele desafiou" ficaria errado).
export function headToHeadRoleLabel(viewerRole: HeadToHeadItem["viewerRole"], opponentName: string): string {
  if (viewerRole === "challenger") return "você desafiou"
  const firstName = /^Jogador \d+$/.test(opponentName) ? opponentName : opponentName.split(" ")[0]
  return `${firstName} desafiou`
}

// Posição do mês no cabeçalho do cartão: "19º → 18º"; sem início, entrou no mês.
export function monthPositionLabel(start: number | null, end: number | null): string {
  return `${start === null ? "Entrou no ranking" : `${start}º`} → ${end === null ? "—" : `${end}º`}`
}

const yearOf = (month: string) => Number(month.slice(0, 4))

// Anos do seletor: os que têm mês fechado (o mês em andamento fica fora do ano).
export function availableYears(months: HistoryMonthPositions[]): number[] {
  const years = new Set(months.filter((item) => item.kind === "closed").map((item) => yearOf(item.month)))
  return [...years].sort((a, b) => b - a)
}

export function defaultYear(months: HistoryMonthPositions[], todayYear: number): number {
  const withEnd = finalPositions(months)
  if (withEnd.length) return yearOf(withEnd[withEnd.length - 1].month)
  const visible = months.filter((item) => item.kind !== "recess").map((item) => item.month).sort()
  return visible.length ? yearOf(visible[visible.length - 1]) : todayYear
}

// Quem pode ver o histórico (spec, "Quem pode ver"): o próprio jogador vê
// qualquer categoria em que tem histórico, mesmo que tenha saído dela ou que
// ela seja só para inscritos. Pelo olhinho, as regras de hoje.
export function canViewHistory(input: {
  isSelf: boolean
  canManage: boolean
  hasHistory: boolean
  targetIsMember: boolean
  onlyEnrolled: boolean
  viewerIsMember: boolean
  rankingActive: boolean
}): "ok" | "forbidden" | "not_found" {
  const visibleTarget = input.targetIsMember || input.hasHistory
  if (input.isSelf) return visibleTarget ? "ok" : "not_found"
  if (input.canManage) return visibleTarget ? "ok" : "not_found"
  // Na ordem da rota antiga: categoria inativa, só para inscritos, jogador fora.
  if (!input.rankingActive) return "not_found"
  if (input.onlyEnrolled && !input.viewerIsMember) return "forbidden"
  if (!input.targetIsMember) return "not_found"
  return "ok"
}
