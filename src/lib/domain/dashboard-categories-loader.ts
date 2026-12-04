import { db } from "@/lib/db"
import type { CategorySummary } from "@/lib/domain/dashboard-categories"
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import { dashboardMonthRange, openRoundQuery } from "@/lib/domain/dashboard-round"
import { roundLabelsFor } from "@/lib/domain/round-lifecycle"

// Item 1.1: uma linha por categoria ativa, com a rodada aberta de cada uma.
// "Jogos sem resultado" segue a mesma conta do card do jogador: pendentes da
// rodada aberta; sem rodada aberta, das rodadas do mês do calendário.
export async function loadCategorySummaries(now: Date): Promise<CategorySummary[]> {
  const rankings = await db.rankings.findMany({
    where: { is_active: true },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  })
  return Promise.all(
    rankings.map(async (ranking) => {
      const round = await db.rounds.findFirst({
        ...openRoundQuery(ranking.id),
        select: { id: true, reference_month: true },
      })
      const { start, end } = dashboardMonthRange(round?.reference_month ?? null, now)
      const [activePlayers, pendingCount] = await Promise.all([
        db.ranking_memberships.count({
          where: { ranking_id: ranking.id, is_suspended: false },
        }),
        db.challenges.count({
          where: {
            ranking_id: ranking.id,
            status: { in: ["scheduled", "accepted"] },
            ...(round ? { round_id: round.id } : challengesInPeriod(start, end)),
          },
        }),
      ])
      const roundMonth = round ? round.reference_month.toISOString().slice(0, 7) : null
      return {
        id: ranking.id,
        name: ranking.name,
        roundMonth,
        roundLabel: roundMonth ? (await roundLabelsFor(ranking.id)).get(roundMonth) ?? null : null,
        activePlayers,
        pendingCount,
      }
    })
  )
}
