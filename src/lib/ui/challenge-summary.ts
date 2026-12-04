import { resolveChallengeWinner } from "@/lib/challenges/result"
import { gameOutcomeFor } from "@/lib/domain/player-history"

// Item 4.1 (spec 2026-12-03-bloco4-design.md): cartões de resumo dos Desafios.
// Jogador: os números dele (vitória e derrota como no Meu histórico: W.O. duplo
// é jogo, não derrota). Admin: o clube, com nomes que dizem o que é.

export type SummaryChallenge = {
  status: string
  winner: "challenger" | "challenged" | null
  isViewerChallenge: boolean
  viewerRole: "challenger" | "challenged" | null
  challenger: { id: number }
  challenged: { id: number }
  challengerGames: number | null
  challengedGames: number | null
  challengerTiebreak: number | null
  challengedTiebreak: number | null
  challengerWalkover: boolean
  challengedWalkover: boolean
  challengerRetired: boolean
  challengedRetired: boolean
}

export type SummaryCard = {
  key: "games" | "pending" | "wins" | "losses"
  label: string
  value: number
  hint: string
}

const isPending = (item: SummaryChallenge) =>
  item.status === "scheduled" || item.status === "accepted"

const mineCards = (items: SummaryChallenge[]): SummaryCard[] => {
  let games = 0
  let pending = 0
  let wins = 0
  let losses = 0
  for (const item of items) {
    if (!item.isViewerChallenge || !item.viewerRole) continue
    if (isPending(item)) pending += 1
    if (item.status !== "completed") continue
    games += 1
    const viewerId = item.viewerRole === "challenger" ? item.challenger.id : item.challenged.id
    const outcome = gameOutcomeFor(viewerId, {
      id: 0,
      challengerId: item.challenger.id,
      challengedId: item.challenged.id,
      status: item.status,
      winner: item.winner,
      challengerGames: item.challengerGames,
      challengedGames: item.challengedGames,
      challengerTiebreak: item.challengerTiebreak,
      challengedTiebreak: item.challengedTiebreak,
      challengerWalkover: item.challengerWalkover,
      challengedWalkover: item.challengedWalkover,
      challengerRetired: item.challengerRetired,
      challengedRetired: item.challengedRetired,
    })
    if (outcome.result === "win") wins += 1
    if (outcome.result === "loss") losses += 1
  }
  return [
    { key: "games", label: "Meus jogos", value: games, hint: "Seus jogos concluídos" },
    { key: "pending", label: "Pendentes", value: pending, hint: "Seus desafios marcados" },
    { key: "wins", label: "Vitórias", value: wins, hint: "Seus resultados" },
    { key: "losses", label: "Derrotas", value: losses, hint: "Seus resultados" },
  ]
}

const clubCards = (items: SummaryChallenge[]): SummaryCard[] => {
  let games = 0
  let pending = 0
  let challengerWins = 0
  let challengedWins = 0
  for (const item of items) {
    if (isPending(item)) pending += 1
    if (item.status !== "completed") continue
    games += 1
    const winner = resolveChallengeWinner(item)
    if (winner === "challenger") challengerWins += 1
    if (winner === "challenged") challengedWins += 1
  }
  return [
    { key: "games", label: "Jogos", value: games, hint: "Concluídos no filtro" },
    { key: "pending", label: "Pendentes", value: pending, hint: "Desafios marcados" },
    { key: "wins", label: "Desafiante venceu", value: challengerWins, hint: "Resultados confirmados" },
    { key: "losses", label: "Desafiado venceu", value: challengedWins, hint: "Resultados confirmados" },
  ]
}

export function summaryCards(items: SummaryChallenge[], mode: "mine" | "club"): SummaryCard[] {
  return mode === "mine" ? mineCards(items) : clubCards(items)
}

export function visibleChallenges<T extends { isViewerChallenge: boolean }>(
  items: T[],
  onlyMine: boolean
): T[] {
  return onlyMine ? items.filter((item) => item.isViewerChallenge) : items
}

// Quem está vendo: equipe (admin ou colaborador) vê o clube, sem "Só os meus";
// jogador vê os números dele e o botão. `null` = a tela ainda não sabe (carregando).
export function desafiosView(
  isStaff: boolean | null,
  onlyMine: boolean
): { cards: "mine" | "club"; showSwitch: boolean; onlyMine: boolean } {
  if (isStaff !== false) return { cards: "club", showSwitch: false, onlyMine: false }
  return { cards: "mine", showSwitch: true, onlyMine }
}

// "Você não tem desafio em <mês>" só é verdade sem filtro de status: com
// "Concluídos", por exemplo, ele pode ter um pendente no mês.
export function onlyMineEmptyApplies(input: {
  onlyMine: boolean
  total: number
  statusFilter: string
}): boolean {
  return input.onlyMine && input.total > 0 && input.statusFilter === "all"
}

export function onlyMineEmptyText(monthLabel: string): { title: string; description: string } {
  return {
    title: `Você não tem desafio em ${monthLabel}`,
    description: 'Toque em "Todos" para ver os jogos da sua categoria.',
  }
}
