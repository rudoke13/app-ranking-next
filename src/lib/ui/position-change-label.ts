import { formatMonthYearPt } from "@/lib/date"

// Variação do último mês salvo no quadro "Sua posição" do Dashboard (item 4).

export type LastMonthChange = {
  month: string // "YYYY-MM"
  startPosition: number | null // null = entrou no ranking naquele mês
  endPosition: number
}

// Linha da consulta do Dashboard. Sem posição de início gravada no mês (has_start
// falso), não dá para dizer quanto mudou: nada aparece (spec).
export type LastMonthChangeRow = {
  month: string | null
  has_start: unknown
  start_position: unknown
  end_position: unknown
}

export function lastMonthChangeFromRow(row: LastMonthChangeRow | undefined): LastMonthChange | null {
  if (!row?.month || !row.has_start || row.end_position === null || row.end_position === undefined) {
    return null
  }
  return {
    month: row.month,
    startPosition:
      row.start_position === null || row.start_position === undefined ? null : Number(row.start_position),
    endPosition: Number(row.end_position),
  }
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
