import { appMonthOf, appMonthRange } from "@/lib/app-month"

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
// openRoundMonth vem de reference_month (dia 1, meia-noite UTC). Os limites são
// à meia-noite de Brasília (03/12/2026).
export function dashboardMonthRange(openRoundMonth: Date | null, now: Date) {
  const month = openRoundMonth
    ? `${openRoundMonth.getUTCFullYear()}-${String(openRoundMonth.getUTCMonth() + 1).padStart(2, "0")}`
    : appMonthOf(now)
  return appMonthRange(month)
}
