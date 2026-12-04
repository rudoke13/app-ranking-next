// "Meus desafios" no Dashboard mostra os desafios do mês da rodada atual e os
// de meses antigos que ainda estão sem resultado. O mês do desafio é o da
// rodada em que ele foi criado (spec 2026-12-04, R2), que a API manda.
const PENDING_STATUSES = new Set(["scheduled", "accepted"])

export function isCurrentOrPending(
  challenge: { status: string; roundMonth: string | null },
  roundMonth: string | null
): boolean {
  if (challenge.status === "cancelled") return false
  if (PENDING_STATUSES.has(challenge.status)) return true
  return roundMonth !== null && challenge.roundMonth === roundMonth
}
