import { APP_MONTH_TIME_ZONE, appWallTime } from "@/lib/app-month"
import type { AdminRoundItem } from "@/lib/domain/admin-rounds-list"
import {
  formatRoundMoment,
  monthLabel,
  planEdit,
  roundNumber,
  shiftRoundDates,
  suggestRoundDates,
  type RoundDates,
  type ScheduleRound,
} from "@/lib/domain/round-schedule"

// Contas da tela Admin → Rodadas (spec 2026-12-04-rodadas-independentes-design.md):
// campos de data no horário de Brasília, "Programar rodadas" (R13) e a prévia de
// "Editar datas" com "Empurrar também" (R6, R12). Sem banco: roda no navegador.

export type RoundDateKey = keyof RoundDates
export type RoundDateInputs = Record<RoundDateKey, string>

export const ROUND_DATE_FIELDS: Array<{ key: RoundDateKey; label: string }> = [
  { key: "opensAt", label: "Abertura" },
  { key: "blueOpensAt", label: "Janela do ponto azul: início" },
  { key: "blueClosesAt", label: "Janela do ponto azul: fim" },
  { key: "freeOpensAt", label: "Desafios livres a partir de" },
  { key: "freeClosesAt", label: "Desafios livres até" },
  { key: "closesAt", label: "Prazo dos jogos (encerramento)" },
]

const wallFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_MONTH_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

// "2027-01-28T07:00" (o formato do campo datetime-local), em Brasília.
export function toDateInput(instant: Date): string {
  const parts = Object.fromEntries(
    wallFormatter.formatToParts(instant).map((part) => [part.type, part.value])
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

export function fromDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const [, year, month, day, hour, minute] = match.map(Number)
  const result = appWallTime(year, month, day, hour, minute)
  return Number.isNaN(result.getTime()) ? null : result
}

export function datesToInputs(dates: RoundDates): RoundDateInputs {
  return {
    opensAt: toDateInput(dates.opensAt),
    blueOpensAt: toDateInput(dates.blueOpensAt),
    blueClosesAt: toDateInput(dates.blueClosesAt),
    freeOpensAt: toDateInput(dates.freeOpensAt),
    freeClosesAt: toDateInput(dates.freeClosesAt),
    closesAt: toDateInput(dates.closesAt),
  }
}

export function inputsToDates(inputs: RoundDateInputs): RoundDates | null {
  const dates = {
    opensAt: fromDateInput(inputs.opensAt),
    blueOpensAt: fromDateInput(inputs.blueOpensAt),
    blueClosesAt: fromDateInput(inputs.blueClosesAt),
    freeOpensAt: fromDateInput(inputs.freeOpensAt),
    freeClosesAt: fromDateInput(inputs.freeClosesAt),
    closesAt: fromDateInput(inputs.closesAt),
  }
  return Object.values(dates).every(Boolean) ? (dates as RoundDates) : null
}

// Corpo que as rotas /api/admin/rounds esperam.
export function inputsToPayload(inputs: RoundDateInputs) {
  return {
    opens_at: inputs.opensAt,
    blue_opens_at: inputs.blueOpensAt,
    blue_closes_at: inputs.blueClosesAt,
    free_opens_at: inputs.freeOpensAt,
    free_closes_at: inputs.freeClosesAt,
    closes_at: inputs.closesAt,
  }
}

export function itemDates(item: AdminRoundItem): RoundDates {
  return {
    opensAt: new Date(item.dates.opensAt),
    blueOpensAt: new Date(item.dates.blueOpensAt),
    blueClosesAt: new Date(item.dates.blueClosesAt),
    freeOpensAt: new Date(item.dates.freeOpensAt),
    freeClosesAt: new Date(item.dates.freeClosesAt),
    closesAt: new Date(item.dates.closesAt),
  }
}

const moment = (value: Date) => formatRoundMoment(value).replace(" às ", " ")
const dayOf = (value: Date) => formatRoundMoment(value).split(" às ")[0]
const timeOf = (value: Date) => formatRoundMoment(value).split(" às ")[1]
const span = (start: Date, end: Date) =>
  dayOf(start) === dayOf(end) ? `${moment(start)}–${timeOf(end)}` : `${moment(start)}–${moment(end)}`

// "abre 28/01 07:00 · azul 01/02 07:00–23:59 · livres 02/02 07:00–27/02 23:59 · encerra 28/02 23:59"
export function roundSummary(dates: RoundDates): string {
  return [
    `abre ${moment(dates.opensAt)}`,
    `azul ${span(dates.blueOpensAt, dates.blueClosesAt)}`,
    `livres ${span(dates.freeOpensAt, dates.freeClosesAt)}`,
    `encerra ${moment(dates.closesAt)}`,
  ].join(" · ")
}

// Linha de período nas listas: aberta "02/11 → 30/11"; programada
// "abre 28/01 07:00 → 28/02"; fechada "fechada em 01/11".
export function periodText(item: AdminRoundItem): string {
  const dates = itemDates(item)
  if (item.state === "aberta") return `${dayOf(dates.opensAt)} → ${dayOf(dates.closesAt)}`
  if (item.state === "programada") return `abre ${moment(dates.opensAt)} → ${dayOf(dates.closesAt)}`
  return item.closedAt
    ? `fechada em ${dayOf(new Date(item.closedAt))}`
    : `fechada (encerrava ${dayOf(dates.closesAt)})`
}

const monthName = (referenceMonth: string) => monthLabel(referenceMonth).split(" de ")[0]

const inCategories = (items: AdminRoundItem[], rankingIds: number[]) =>
  items.filter((item) => item.ranking !== null && rankingIds.includes(item.ranking.id))

// Meses do ano que alguma das categorias escolhidas já tem (o servidor recusa
// mês repetido na categoria).
export function takenMonths(items: AdminRoundItem[], rankingIds: number[], year: string): Set<string> {
  return new Set(
    inCategories(items, rankingIds)
      .map((item) => item.referenceMonth)
      .filter((month) => month.startsWith(`${year}-`))
  )
}

export type ProgramRow = { referenceMonth: string; title: string; inputs: RoundDateInputs }

// R13: cada mês escolhido copia a rodada anterior (já existente ou recém-montada)
// pelos meses de diferença; sem anterior, a sugestão padrão.
export function buildProgramRows(
  items: AdminRoundItem[],
  rankingIds: number[],
  months: string[]
): ProgramRow[] {
  const existing = inCategories(items, rankingIds).map((item) => ({
    referenceMonth: item.referenceMonth,
    dates: itemDates(item),
  }))
  const allMonths = [...existing.map((item) => item.referenceMonth), ...months]
  const built: Array<{ referenceMonth: string; dates: RoundDates }> = []
  const rows: ProgramRow[] = []
  for (const month of [...new Set(months)].sort()) {
    // Base: a última rodada que já existe antes do mês; sem ela, a primeira
    // montada agora. Sempre da mesma base (e não da linha anterior), para o
    // dia 31 não encolher mês a mês (31/01 → 28/02 → 31/03, não 28/03).
    const previous =
      existing
        .filter((item) => item.referenceMonth < month)
        .sort((a, b) => b.referenceMonth.localeCompare(a.referenceMonth))[0] ??
      built[0] ??
      null
    const dates = suggestRoundDates(previous, month)
    built.push({ referenceMonth: month, dates })
    rows.push({
      referenceMonth: month,
      title: `${roundNumber(allMonths, month)}ª · ${monthName(month)}`,
      inputs: datesToInputs(dates),
    })
  }
  return rows
}

const toScheduleRound = (item: AdminRoundItem): ScheduleRound => ({
  id: item.id,
  rankingId: item.ranking?.id ?? 0,
  referenceMonth: item.referenceMonth,
  status: item.status as ScheduleRound["status"],
  dates: itemDates(item),
})

export type EditPreview = {
  problem: string | null
  days: number
  // "Empurrar também a 2ª até a 10ª em +6 dias"; null sem seguintes ou sem mudança.
  cascadeLabel: string | null
  // "2ª · março: abre 06/03 às 07:00 → encerra 03/04"
  followers: string[]
}

const daysText = (days: number) => (Math.abs(days) === 1 ? "1 dia" : `${Math.abs(days)} dias`)

export function editPreview(
  items: AdminRoundItem[],
  roundId: number,
  inputs: RoundDateInputs,
  cascade: boolean
): EditPreview {
  const dates = inputsToDates(inputs)
  if (!dates) return { problem: "Preencha todas as datas.", days: 0, cascadeLabel: null, followers: [] }
  const target = items.find((item) => item.id === roundId)
  const rankingKey = target?.ranking?.id ?? 0
  const schedule = items
    .filter((item) => (item.ranking?.id ?? 0) === rankingKey)
    .map(toScheduleRound)
  const pushed = planEdit(schedule, roundId, dates, true)
  const chosen = cascade ? pushed : planEdit(schedule, roundId, dates, false)
  const byId = new Map(items.map((item) => [item.id, item]))
  const following = pushed.updates.slice(1).flatMap((update) => {
    const item = byId.get(update.id)
    return item ? [{ item, dates: update.dates }] : []
  })
  if (!following.length) {
    return { problem: chosen.problem, days: chosen.days, cascadeLabel: null, followers: [] }
  }
  const first = following[0].item.number
  const last = following[following.length - 1].item.number
  const range = following.length === 1 ? `a ${first}ª` : `a ${first}ª até a ${last}ª`
  const cascadeLabel =
    pushed.days > 0
      ? `Empurrar também ${range} em +${daysText(pushed.days)}`
      : `Antecipar também ${range} em ${daysText(pushed.days)}`
  return {
    problem: chosen.problem,
    days: pushed.days,
    cascadeLabel,
    followers: following.map(
      ({ item, dates: moved }) =>
        `${item.number}ª · ${monthName(item.referenceMonth)}: abre ${formatRoundMoment(moved.opensAt)} → encerra ${dayOf(moved.closesAt)}`
    ),
  }
}

const DAY_MS = 86_400_000

// R5: rodada atrasada (ponto azul já começou) — sugere empurrar todas as datas
// pelos dias de atraso, para o ponto azul cair no futuro.
// Linha no topo do formulário aberto por "Ajustar datas e abrir".
export function lateHint(days: number): string {
  return `O ponto azul já passou: as datas abaixo vêm empurradas ${days} ${days === 1 ? "dia" : "dias"}. Confira e salve; a rodada abre se a data de abrir já tiver chegado.`
}

export function lateSuggestion(item: AdminRoundItem, now: Date): { days: number; inputs: RoundDateInputs } {
  const dates = itemDates(item)
  const late = now.getTime() - dates.blueOpensAt.getTime()
  const days = late >= 0 ? Math.floor(late / DAY_MS) + 1 : 0
  return { days, inputs: datesToInputs(days ? shiftRoundDates(dates, days) : dates) }
}
