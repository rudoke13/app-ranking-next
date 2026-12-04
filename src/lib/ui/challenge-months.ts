import { roundLabel, roundNumber, roundShortLabel } from "@/lib/domain/round-schedule"

// Mês em que a tela Desafios abre (decidido em 03/12/2026, opção B): a rodada
// aberta, se ela já tem desafio; senão, o último mês com jogos; senão, a rodada
// aberta mesmo vazia; senão, o mês mais recente da lista.
export function pickDefaultChallengeMonth(input: {
  months: string[]
  currentMonth: string | null
  monthsWithChallenges: string[]
}): string | null {
  const withChallenges = new Set(input.monthsWithChallenges)
  if (input.currentMonth && withChallenges.has(input.currentMonth)) return input.currentMonth
  const latestWithChallenges = [...withChallenges].sort().at(-1)
  if (latestWithChallenges) return latestWithChallenges
  return input.currentMonth ?? input.months[0] ?? null
}

// Item 4.1 (spec 2026-12-03-bloco4-design.md): mês da rodada aberta para quem
// está vendo. Jogador: só as rodadas das categorias dele ou uma rodada geral
// (sem categoria); staff (rankingIds null): todas. O mais recente vence.
export function viewerOpenMonth(
  openRounds: Array<{ rankingId: number | null; referenceMonth: string }>,
  rankingIds: number[] | null
): string | null {
  const months = openRounds
    .filter(
      (round) =>
        rankingIds === null || round.rankingId === null || rankingIds.includes(round.rankingId)
    )
    .map((round) => round.referenceMonth)
    .sort()
  return months.at(-1) ?? null
}

// Rodadas independentes (spec 2026-12-04, R11): nome curto de cada mês da lista
// que é mês de rodada ("1ª/2027 · fev"); o número sai dos meses de rodada de
// quem vê (categorias dele e rodadas gerais).
export function challengeMonthLabels(roundMonths: string[], months: string[]): Record<string, string> {
  const rounds = new Set(roundMonths)
  return Object.fromEntries(
    months
      .filter((month) => rounds.has(month))
      .map((month) => [month, roundShortLabel(roundNumber(roundMonths, month), month)])
  )
}

// R9: sem rodada aberta, a próxima programada das categorias de quem vê (staff:
// de todas), a que abre primeiro.
export function viewerNextRound(
  drafts: Array<{ rankingId: number | null; referenceMonth: string; opensAt: Date }>,
  rankingIds: number[] | null,
  roundMonths: string[]
): { label: string; opensAt: string } | null {
  const next = drafts
    .filter(
      (round) =>
        rankingIds === null || (round.rankingId !== null && rankingIds.includes(round.rankingId))
    )
    .sort((a, b) => a.opensAt.getTime() - b.opensAt.getTime())[0]
  if (!next) return null
  return {
    label: roundLabel(roundNumber(roundMonths, next.referenceMonth), next.referenceMonth),
    opensAt: next.opensAt.toISOString(),
  }
}
