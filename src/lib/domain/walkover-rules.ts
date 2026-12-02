import { challengeReferenceDate } from "@/lib/domain/challenge-month"

// Regras de penalidade de W.O. (confirmadas em 02/12/2026), sem acesso a banco:
// - perde 10 posições quem levar W.O. no mês e na rodada anterior do ranking
//   (rodadas seguidas; meses sem rodada não quebram a sequência);
// - ou quem chegar a 3 W.O. no ano civil (jan–dez, pelo mês do desafio); ao ser
//   penalizado por esta regra, a conta do ano volta a zero;
// - as duas no mesmo mês = uma penalidade só;
// - W.O. duplo conta para os dois; W.O. justificado (atestado aprovado) não conta.

export const WALKOVERS_PER_YEAR_TRIGGER = 3
export const WALKOVER_PENALTY_POSITIONS = 10

export type WalkoverEntry = {
  userId: number
  month: string
  justified?: boolean
}

export type WalkoverPenaltyReason = "consecutive" | "year"

export type WalkoverPenaltyDecision = {
  userId: number
  reasons: WalkoverPenaltyReason[]
  previousRoundMonth: string | null
}

type WalkoverChallenge = {
  challenger_id: number
  challenged_id: number
  challenger_walkover: boolean | null
  challenged_walkover: boolean | null
  scheduled_for: Date
}

const monthValue = (value: Date) =>
  `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`

export function walkoversFromChallenges(rows: WalkoverChallenge[]): WalkoverEntry[] {
  const entries: WalkoverEntry[] = []
  for (const row of rows) {
    const month = monthValue(challengeReferenceDate(row))
    if (row.challenger_walkover) entries.push({ userId: row.challenger_id, month })
    if (row.challenged_walkover) entries.push({ userId: row.challenged_id, month })
  }
  return entries
}

const yearRuleTriggersIn = (month: string, months: string[]) => {
  const year = month.slice(0, 4)
  const countByMonth = new Map<string, number>()
  for (const value of months) {
    if (value.slice(0, 4) !== year || value > month) continue
    countByMonth.set(value, (countByMonth.get(value) ?? 0) + 1)
  }

  let count = 0
  for (const value of Array.from(countByMonth.keys()).sort()) {
    count += countByMonth.get(value) ?? 0
    if (count >= WALKOVERS_PER_YEAR_TRIGGER) {
      if (value === month) return true
      count = 0
    }
  }
  return false
}

export function walkoverPenaltiesForMonth(input: {
  month: string
  roundMonths: string[]
  walkovers: WalkoverEntry[]
}): WalkoverPenaltyDecision[] {
  const previousRoundMonth =
    input.roundMonths
      .filter((value) => value < input.month)
      .sort()
      .at(-1) ?? null

  const monthsByUser = new Map<number, string[]>()
  for (const entry of input.walkovers) {
    if (entry.justified) continue
    const list = monthsByUser.get(entry.userId) ?? []
    list.push(entry.month)
    monthsByUser.set(entry.userId, list)
  }

  const decisions: WalkoverPenaltyDecision[] = []
  for (const [userId, months] of monthsByUser) {
    if (!months.includes(input.month)) continue
    const reasons: WalkoverPenaltyReason[] = []
    if (previousRoundMonth && months.includes(previousRoundMonth)) {
      reasons.push("consecutive")
    }
    if (yearRuleTriggersIn(input.month, months)) {
      reasons.push("year")
    }
    if (reasons.length) decisions.push({ userId, reasons, previousRoundMonth })
  }

  return decisions.sort((a, b) => a.userId - b.userId)
}
