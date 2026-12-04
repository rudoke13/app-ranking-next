// Lista da tela Admin → Rodadas (GET /api/admin/rounds). A lista e quem está
// vendo vão juntos dentro de `data`, que é a parte que o apiGet entrega à tela.

export type AdminRoundsViewer = {
  role: string
  allowedRankingIds: number[] | null
}

export type AdminRoundItem = {
  id: number
  title: string
  status: string
  referenceMonth: string
  referenceLabel: string
  ranking: { id: number; name: string } | null
  openChallengesAt: string
  matchesDeadline: string
}

export type AdminRoundsListData = {
  rounds: AdminRoundItem[]
  viewer: AdminRoundsViewer
}

type RoundRow = {
  id: number
  title: string
  status: string
  reference_month: Date
  open_challenges_at: Date
  matches_deadline: Date
  rankings: { id: number; name: string } | null
}

// reference_month é uma data sem hora (meia-noite UTC): formata em UTC para não
// cair no mês anterior num servidor fora do UTC.
const monthLabel = (value: Date) =>
  value.toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })

export function adminRoundsListData(
  rounds: RoundRow[],
  viewer: AdminRoundsViewer
): AdminRoundsListData {
  return {
    rounds: rounds.map((round) => ({
      id: round.id,
      title: round.title,
      status: round.status,
      referenceMonth: round.reference_month.toISOString().slice(0, 7),
      referenceLabel: monthLabel(round.reference_month),
      ranking: round.rankings ? { id: round.rankings.id, name: round.rankings.name } : null,
      openChallengesAt: round.open_challenges_at.toISOString(),
      matchesDeadline: round.matches_deadline.toISOString(),
    })),
    viewer,
  }
}
