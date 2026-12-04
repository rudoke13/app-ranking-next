// Ranking de meses anteriores (item 2.3, spec 2026-12-03-ranking-meses-anteriores-design.md).
// Sem banco: quais meses o jogador pode escolher, as posições de um mês passado
// com a variação de cada um e o ponto azul daquele mês. Meses no formato "2026-11".

export type PastMonthOption = { value: string; estimated: boolean }

export type PastMonthRow = {
  userId: number
  position: number
  startPosition: number | null
  // > 0 subiu; < 0 caiu; null entrou no mês
  delta: number | null
  isNew: boolean
}

// Set a nov/2025 não têm foto de fim: as posições vêm do início do próximo mês
// que tem foto de início (o recesso fica no meio).
export function estimatedSourceMonth(month: string, startMonths: string[]): string | null {
  const later = startMonths.filter((value) => value > month).sort()
  return later[0] ?? null
}

// Qual mês o Ranking mostra. "live" é o de agora: o da rodada aberta ou, sem
// rodada aberta, o do calendário (posições de hoje, sem Desafiar). Qualquer
// outro mês pedido é consulta (posições do fechamento). Pedido depois da
// rodada aberta volta para ela.
export function rankingMonthView(input: {
  openMonth: string | null
  calendarMonth: string
  requested: string | null
}): { requested: string; live: string; isPast: boolean } {
  const live = input.openMonth ?? input.calendarMonth
  let requested = input.requested ?? live
  if (input.openMonth && requested > input.openMonth) requested = input.openMonth
  return { requested, live, isPast: requested !== live }
}

// Meses com foto de fim e, sem ela, os que têm foto de início e um mês seguinte
// com foto de início (estimados). O mês aberto fica de fora: é o "Atual".
export function listPastMonths(input: {
  endMonths: string[]
  startMonths: string[]
  openMonth: string | null
}): PastMonthOption[] {
  const ends = new Set(input.endMonths)
  const options = new Map<string, PastMonthOption>()
  for (const value of ends) options.set(value, { value, estimated: false })
  for (const value of input.startMonths) {
    if (ends.has(value)) continue
    if (input.openMonth && value >= input.openMonth) continue
    if (estimatedSourceMonth(value, input.startMonths)) options.set(value, { value, estimated: true })
  }
  if (input.openMonth) options.delete(input.openMonth)
  return [...options.values()].sort((a, b) => b.value.localeCompare(a.value))
}

export function pastMonthRows(input: {
  start: Map<number, number>
  end: Map<number, number>
}): PastMonthRow[] {
  return [...input.end]
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .map(([userId, position]) => {
      const startPosition = input.start.get(userId) ?? null
      return {
        userId,
        position,
        startPosition,
        delta: startPosition === null ? null : startPosition - position,
        isNew: startPosition === null,
      }
    })
}

const monthValueOf = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`

export function bluePointUsersOfMonth(
  rows: Array<{ user_id: number; month_key: Date }>,
  month: string
): Set<number> {
  return new Set(rows.filter((row) => monthValueOf(row.month_key) === month).map((row) => row.user_id))
}

export type MonthChangeBadge = { text: string; label: string; tone: "up" | "down" | "new" }

// Seta na linha do jogador num mês passado; sem variação, nada.
export function monthChangeBadge(
  change: { startPosition: number | null; delta: number | null; isNew: boolean } | null | undefined
): MonthChangeBadge | null {
  if (!change) return null
  if (change.isNew) return { text: "novo", label: "entrou no mês", tone: "new" }
  if (!change.delta) return null
  return change.delta > 0
    ? { text: `▲${change.delta}`, label: `subiu ${change.delta} no mês`, tone: "up" }
    : { text: `▼${-change.delta}`, label: `caiu ${-change.delta} no mês`, tone: "down" }
}

const MONTH_NAMES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
]

// "novembro/2026"
export const monthSlashYear = (month: string) =>
  `${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month}/${month.slice(0, 4)}`

export function pastMonthNotice(month: string, estimated: boolean, roundLabel?: string): string {
  return `Ranking ${roundLabel ? `da ${roundLabel}` : `de ${monthSlashYear(month)}`} · ${
    estimated ? "estimado: posições do início do mês seguinte" : "posições do fechamento"
  } · só consulta`
}
