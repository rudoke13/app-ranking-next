import type { Prisma } from "@prisma/client"

// Regra do clube (confirmada em 02/12/2026): o desafio pertence ao mês em que
// está agendado em Desafios (scheduled_for). Lançar o resultado no mês seguinte
// não muda o mês do desafio; a data do resultado (played_at) nunca decide o mês.

export function challengeReferenceDate(challenge: { scheduled_for: Date }) {
  return challenge.scheduled_for
}

export function challengesInPeriod(
  start: Date,
  end: Date
): Prisma.challengesWhereInput {
  return { scheduled_for: { gte: start, lt: end } }
}
