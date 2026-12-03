// "Meus desafios" no Dashboard mostra os desafios do mês da rodada atual e os
// de meses antigos que ainda estão sem resultado. O mês do desafio é o do
// agendamento (regulamento, item 2.2), lido em UTC como no cálculo.
const PENDING_STATUSES = new Set(["scheduled", "accepted"])

export function isCurrentOrPending(
  challenge: { status: string; scheduledFor: string },
  roundMonth: string | null
): boolean {
  if (challenge.status === "cancelled") return false
  if (PENDING_STATUSES.has(challenge.status)) return true
  return roundMonth !== null && challenge.scheduledFor.slice(0, 7) === roundMonth
}
