// Rodada do Dashboard: a rodada aberta do ranking (ou a geral), a mais recente,
// sem olhar o mês do calendário — como nas telas Ranking e Desafios. Entre o
// Fechar mês e o início da rodada seguinte (ex.: dez/2026 com fev/2027 aberta),
// o calendário não tem rodada.
export function openRoundQuery(rankingId: number | null) {
  return {
    where: { status: "open" as const, ranking_id: rankingId },
    orderBy: [{ reference_month: "desc" as const }, { id: "desc" as const }],
  }
}

// Período dos números do mês (desafios do mês, pendentes): o mês da rodada
// aberta; sem rodada aberta, o mês do calendário. Em UTC, como o cálculo.
export function dashboardMonthRange(openRoundMonth: Date | null, now: Date) {
  const base = openRoundMonth ?? now
  const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1))
  const end = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 1))
  return { start, end }
}
