// Item 1.1 (aprovado em 03/12/2026): quem não tem categoria (o admin) vê no
// Dashboard uma linha por categoria, com a rodada atual de cada uma. Sem banco
// aqui: a tela também usa estas funções.

export type CategorySummary = {
  id: number
  name: string
  roundMonth: string | null
  // "1ª rodada de 2027 · fevereiro" (rodadas independentes, R11).
  roundLabel?: string | null
  activePlayers: number
  pendingCount: number
}

const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" })

const monthSlashYear = (value: string) => {
  const [year, month] = value.split("-").map(Number)
  return `${monthName.format(new Date(Date.UTC(year, month - 1, 1)))}/${year}`
}

export function categorySummaryText(input: {
  roundMonth: string | null
  roundLabel?: string | null
  activePlayers: number
  pendingCount: number
}): string {
  const round = input.roundMonth
    ? `${input.roundLabel ?? monthSlashYear(input.roundMonth)} · aberta`
    : "sem rodada aberta"
  const players = `${input.activePlayers} ${input.activePlayers === 1 ? "jogador" : "jogadores"}`
  const pending =
    input.pendingCount === 0
      ? "nenhum jogo sem resultado"
      : `${input.pendingCount} ${input.pendingCount === 1 ? "jogo" : "jogos"} sem resultado`
  return `${round} · ${players} · ${pending}`
}

// Ranking aberto pelo link do Dashboard (/ranking?categoria=<id>).
export function pickInitialRankingId(input: {
  current: string
  fromLink: string | null
  available: string[]
}): string {
  if (input.current && input.available.includes(input.current)) return input.current
  if (input.fromLink && input.available.includes(input.fromLink)) return input.fromLink
  return input.available[0] ?? ""
}
