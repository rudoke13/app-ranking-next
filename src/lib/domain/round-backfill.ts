import { appMonthOf } from "@/lib/app-month"

// Migração em produção, passo 1 (spec 2026-12-04-rodadas-independentes-design.md):
// liga cada desafio antigo a uma rodada. Único lugar que olha a data marcada para
// achar o mês: os jogos de antes do round_id contavam no mês da data.
//   1. rodada da categoria do mês da data (Brasília) — "month";
//   2. sem ela, a rodada geral desse mês — "general";
//   3. sem nenhuma, a rodada da categoria que estava aberta e não salva quando
//      o desafio foi criado (R2; jogo criado em dezembro para fevereiro) —
//      "open_at_creation";
//   4. senão fica vazio e vai para a lista do usuário — "none".
// Rodada programada nunca recebe jogo.

export type BackfillChallenge = {
  id: number
  rankingId: number
  scheduledFor: Date
  createdAt: Date
}

export type BackfillRound = {
  id: number
  rankingId: number | null
  referenceMonth: string
  status: string
  openedAt: Date | null
  closedAt: Date | null
  saved: boolean
}

export type BackfillReason = "month" | "general" | "open_at_creation" | "none"

export function assignRounds(
  challenges: BackfillChallenge[],
  rounds: BackfillRound[]
): Array<{ challengeId: number; roundId: number | null; reason: BackfillReason }> {
  const usable = rounds.filter((round) => round.status !== "draft")
  return challenges.map((challenge) => {
    const month = appMonthOf(challenge.scheduledFor)
    const category = usable.find(
      (round) => round.rankingId === challenge.rankingId && round.referenceMonth === month
    )
    if (category) return { challengeId: challenge.id, roundId: category.id, reason: "month" }
    const general = usable.find((round) => round.rankingId === null && round.referenceMonth === month)
    if (general) return { challengeId: challenge.id, roundId: general.id, reason: "general" }
    const created = challenge.createdAt.getTime()
    const openThen = usable
      .filter(
        (round) =>
          round.rankingId === challenge.rankingId &&
          !round.saved &&
          round.openedAt !== null &&
          round.openedAt.getTime() <= created &&
          // Sem data de fechamento só vale a que ainda está aberta: as antigas
          // importadas estão fechadas e sem closed_at.
          (round.closedAt === null ? round.status === "open" : created < round.closedAt.getTime())
      )
      .sort((a, b) => (b.openedAt as Date).getTime() - (a.openedAt as Date).getTime())[0]
    if (openThen) return { challengeId: challenge.id, roundId: openThen.id, reason: "open_at_creation" }
    return { challengeId: challenge.id, roundId: null, reason: "none" }
  })
}
