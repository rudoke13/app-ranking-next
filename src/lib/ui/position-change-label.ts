import { formatMonthYearPt } from "@/lib/date"

// Variação do último mês salvo no quadro "Sua posição" do Dashboard (item 4).

export type LastMonthChange = {
  month: string // "YYYY-MM"
  startPosition: number | null // null = entrou no ranking naquele mês
  endPosition: number
}

export function lastMonthChangeLabel(
  change: LastMonthChange | null
): { text: string; tone: "success" | "danger" | "neutral"; canExplain: boolean } | null {
  if (!change) return null
  const monthName = formatMonthYearPt(change.month).split(" ")[0].toLowerCase()
  if (change.startPosition === null) {
    return { text: `entrou no ranking em ${monthName}`, tone: "neutral", canExplain: false }
  }
  const delta = change.startPosition - change.endPosition
  if (delta === 0) {
    return { text: `manteve a posição em ${monthName}`, tone: "neutral", canExplain: false }
  }
  return delta > 0
    ? { text: `subiu ${delta} em ${monthName}`, tone: "success", canExplain: true }
    : { text: `caiu ${-delta} em ${monthName}`, tone: "danger", canExplain: true }
}
