import { formatMonthYearInAppTz } from "@/lib/timezone-client"

// Rótulo do mês da rodada a partir do "AAAA-MM" do valor gravado (dia 1 às 00:00
// UTC). Usa o meio do mês para o fuso do app não puxar para o mês anterior.
export function roundMonthLabel(referenceMonth: string, fallback = "-") {
  const month = referenceMonth.slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) return fallback
  return formatMonthYearInAppTz(new Date(`${month}-15T12:00:00Z`), fallback)
}
