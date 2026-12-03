import { shiftMonthValue } from "@/lib/date"

// O mês do ranking vira à meia-noite de Brasília (decisão do usuário em
// 03/12/2026). Antes virava à meia-noite UTC, que é 21h do último dia em
// Brasília. Estas funções não dependem do fuso do servidor.
export const APP_MONTH_TIME_ZONE = "America/Sao_Paulo"

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_MONTH_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
})

const wallParts = (instant: Date) => {
  const parts: Record<string, number> = {}
  for (const part of partsFormatter.formatToParts(instant)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value)
  }
  return parts
}

// "YYYY-MM" do instante, no horário de Brasília. Data inválida: "".
export function appMonthOf(instant: Date): string {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) return ""
  const { year, month } = wallParts(instant)
  return `${year}-${String(month).padStart(2, "0")}`
}

// Instante em que o relógio de Brasília marca a data e a hora pedidas.
export function appWallTime(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
  if (Number.isNaN(asUtc)) return new Date(Number.NaN)
  // Diferença entre o relógio de Brasília e o UTC nesse momento (2 passos
  // cobrem uma eventual mudança de horário).
  let instant = asUtc
  for (let step = 0; step < 2; step++) {
    const wall = wallParts(new Date(instant))
    const wallAsUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)
    instant += asUtc - wallAsUtc
  }
  return new Date(instant)
}

const parseMonth = (value: string) => {
  const [yearRaw, monthRaw] = value.split("-")
  const year = Number(yearRaw)
  const month = Number(monthRaw)
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null
  return { year, month }
}

// Meia-noite de Brasília do dia 1 do mês "YYYY-MM".
export function appMonthStart(value: string): Date {
  const parsed = parseMonth(value)
  return parsed ? appWallTime(parsed.year, parsed.month, 1) : new Date(Number.NaN)
}

// Do dia 1 à meia-noite (inclusive) até o dia 1 do mês seguinte (exclusive).
export function appMonthRange(value: string) {
  return { start: appMonthStart(value), end: appMonthStart(shiftMonthValue(value, 1)) }
}
