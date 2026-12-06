import { challengeRoundMonthValue } from "@/lib/domain/challenge-month"

// Regras de penalidade de W.O. (confirmadas em 02/12/2026), sem acesso a banco:
// - perde 10 posições quem levar W.O. no mês e na rodada anterior do ranking
//   (rodadas seguidas; meses sem rodada não quebram a sequência);
// - ou quem chegar a 3 W.O. no ano civil (jan–dez, pelo mês da rodada do jogo); ao ser
//   penalizado por esta regra, a conta do ano volta a zero. Vale a partir de
//   janeiro de 2027 (decidido em 02/12/2026: os W.O. de 2026 não contam para ela);
// - as duas no mesmo mês = uma penalidade só;
// - W.O. duplo conta para os dois; W.O. justificado (atestado aprovado) não conta.

export const WALKOVERS_PER_YEAR_TRIGGER = 3
export const WALKOVER_PENALTY_POSITIONS = 10
export const WALKOVER_YEAR_RULE_START = "2027-01"

const yearRuleApplies = (month: string) => month >= WALKOVER_YEAR_RULE_START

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
  // W.O. justificado (atestado, 6.9): não conta para a penalidade.
  challenger_walkover_justified?: boolean | null
  challenged_walkover_justified?: boolean | null
  // Mês do W.O. = mês da rodada do jogo (spec 2026-12-04, R2).
  rounds: { reference_month: Date } | null
}

export function walkoversFromChallenges(rows: WalkoverChallenge[]): WalkoverEntry[] {
  const entries: WalkoverEntry[] = []
  for (const row of rows) {
    const month = challengeRoundMonthValue(row)
    if (!month) continue
    if (row.challenger_walkover && !row.challenger_walkover_justified) entries.push({ userId: row.challenger_id, month })
    if (row.challenged_walkover && !row.challenged_walkover_justified) entries.push({ userId: row.challenged_id, month })
  }
  return entries
}

// W.O. no ano até o mês, recomeçando depois de cada mês em que a conta chegou a 3.
// Chega a 3 só no mês em que a regra dos 3 no ano penaliza.
const yearCountUpTo = (month: string, months: string[]) => {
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
      if (value === month) return WALKOVERS_PER_YEAR_TRIGGER
      count = 0
    }
  }
  return count
}

const yearRuleTriggersIn = (month: string, months: string[]) =>
  yearCountUpTo(month, months) >= WALKOVERS_PER_YEAR_TRIGGER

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
    if (yearRuleApplies(input.month) && yearRuleTriggersIn(input.month, months)) {
      reasons.push("year")
    }
    if (reasons.length) decisions.push({ userId, reasons, previousRoundMonth })
  }

  return decisions.sort((a, b) => a.userId - b.userId)
}

// A penalidade só acontece quando o admin salva o mês (regulamento, seção 9).
// "applied": mês salvo, já perdeu; "pending": mês com rodada ainda não salvo,
// vai perder no Salvar; null: sem penalidade, ou mês sem rodada (o cálculo do
// mês nunca roda).
export type WalkoverPenaltyStatus = "applied" | "pending"

export function walkoverPenaltyStatus(input: {
  penaltyReasons: WalkoverPenaltyReason[]
  monthSaved: boolean
  roundExists: boolean
}): WalkoverPenaltyStatus | null {
  if (!input.penaltyReasons.length) return null
  if (input.monthSaved) return "applied"
  return input.roundExists ? "pending" : null
}

export type PlayerWalkoverMonth = {
  month: string
  walkoverCount: number
  penaltyReasons: WalkoverPenaltyReason[]
}

export type PlayerWalkoverSummary = {
  // Rodadas com W.O. entre o mês mais recente e a rodada anterior a ele (0 a 2).
  consecutive: number
  // W.O. no ano até o mês mais recente (0 a 3; recomeça depois da penalidade).
  // null antes de a regra dos 3 no ano valer (2026).
  yearCount: number | null
  months: PlayerWalkoverMonth[]
}

// Resumo do perfil: W.O. que o jogador deu em cada mês mostrado (mais recente
// primeiro) e a penalidade de cada um, pela mesma regra do cálculo do mês.
export function playerWalkoverSummary(input: {
  userId: number
  months: Array<{ month: string; previousRoundMonth: string | null }>
  walkovers: WalkoverEntry[]
}): PlayerWalkoverSummary {
  const own = input.walkovers.filter(
    (entry) => entry.userId === input.userId && !entry.justified
  )
  const ownMonths = own.map((entry) => entry.month)
  const countIn = (month: string) => ownMonths.filter((value) => value === month).length

  const months = input.months.map(({ month, previousRoundMonth }) => ({
    month,
    walkoverCount: countIn(month),
    penaltyReasons:
      walkoverPenaltiesForMonth({
        month,
        roundMonths: previousRoundMonth ? [previousRoundMonth, month] : [month],
        walkovers: own,
      })[0]?.reasons ?? [],
  }))

  const latest = input.months[0]
  if (!latest) return { consecutive: 0, yearCount: null, months }
  return {
    consecutive: [latest.month, latest.previousRoundMonth].filter(
      (month) => month !== null && countIn(month) > 0
    ).length,
    yearCount: yearRuleApplies(latest.month) ? yearCountUpTo(latest.month, ownMonths) : null,
    months,
  }
}
