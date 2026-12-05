import { APP_MONTH_TIME_ZONE, appWallTime } from "@/lib/app-month"
import { closeBlockReason } from "@/lib/domain/month-flow"
import { scheduleFormDefaults } from "@/lib/domain/round-defaults"

// Regras puras das rodadas independentes (spec 2026-12-04-rodadas-independentes-design.md).
// Cada rodada é numerada no ano pela ordem do mês dela na categoria, tem um
// período livre (abre e encerra quando o admin programou) e abre sozinha na
// data, se a categoria não tiver outra aberta.

export type RoundDates = {
  opensAt: Date
  blueOpensAt: Date
  blueClosesAt: Date
  freeOpensAt: Date
  freeClosesAt: Date
  closesAt: Date
}

export type ScheduleRound = {
  id: number
  rankingId: number
  referenceMonth: string
  status: "draft" | "open" | "closed"
  dates: RoundDates
}

// Datas de uma linha de `rounds`. Rodadas antigas podem não ter abertura,
// fim do ponto azul ou fim dos livres: valem as datas seguintes.
export type RoundDateColumns = {
  round_opens_at: Date | null
  blue_point_opens_at: Date
  blue_point_closes_at: Date | null
  open_challenges_at: Date
  open_challenges_end_at: Date | null
  matches_deadline: Date
}

export function datesFromRoundRow(row: RoundDateColumns): RoundDates {
  return {
    opensAt: row.round_opens_at ?? row.blue_point_opens_at,
    blueOpensAt: row.blue_point_opens_at,
    blueClosesAt: row.blue_point_closes_at ?? row.open_challenges_at,
    freeOpensAt: row.open_challenges_at,
    freeClosesAt: row.open_challenges_end_at ?? row.matches_deadline,
    closesAt: row.matches_deadline,
  }
}

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
]

const DAY_MS = 24 * 60 * 60 * 1000

const wallFormatter = new Intl.DateTimeFormat("en-US", {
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
  for (const part of wallFormatter.formatToParts(instant)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value)
  }
  return parts
}

const parseMonth = (value: string) => {
  const [year, month] = value.split("-").map(Number)
  return { year, month }
}

const monthName = (referenceMonth: string) => MONTHS[parseMonth(referenceMonth).month - 1] ?? referenceMonth

const pad = (value: number) => String(value).padStart(2, "0")

// "01/02 às 07:00", no horário de Brasília.
export function formatRoundMoment(instant: Date): string {
  const parts = wallParts(instant)
  return `${pad(parts.day)}/${pad(parts.month)} às ${pad(parts.hour)}:${pad(parts.minute)}`
}

// Mesmo dia e hora, `offset` meses depois, no relógio de Brasília (o servidor
// roda em UTC: somar meses no relógio dele levava 28/02 23:59 para 31/03).
// Dia que não existe no mês de destino vira o último dia dele (31/01 + 1 →
// 28/02): passar para o mês seguinte jogava o encerramento para dentro da
// rodada seguinte.
export function shiftMonth(value: Date | null | undefined, offset: number): Date | null {
  if (!value) return null
  const parts = wallParts(value)
  const index = parts.year * 12 + (parts.month - 1) + offset
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const shifted = appWallTime(year, month, Math.min(parts.day, lastDay), parts.hour, parts.minute)
  return new Date(shifted.getTime() + parts.second * 1000 + (value.getTime() % 1000))
}

// Número da rodada: posição do mês entre os meses de rodada da categoria no
// mesmo ano (passadas incluídas). Mês fora da lista conta pela posição que teria.
export function roundNumber(categoryMonths: string[], referenceMonth: string): number {
  const year = referenceMonth.slice(0, 4)
  const earlier = new Set(
    categoryMonths.filter((month) => month.slice(0, 4) === year && month < referenceMonth)
  )
  return earlier.size + 1
}

export function roundLabel(number: number, referenceMonth: string): string {
  return `${number}ª rodada de ${parseMonth(referenceMonth).year} · ${monthName(referenceMonth)}`
}

export function roundShortLabel(number: number, referenceMonth: string): string {
  return `${number}ª/${parseMonth(referenceMonth).year} · ${monthName(referenceMonth).slice(0, 3)}`
}

export function monthLabel(referenceMonth: string): string {
  return `${monthName(referenceMonth)} de ${parseMonth(referenceMonth).year}`
}

// As validações de hoje da tela "Programar datas" (admin/config), na mesma ordem.
export function roundDatesProblem(dates: RoundDates): string | null {
  const t = (value: Date) => value.getTime()
  if (t(dates.opensAt) > t(dates.blueOpensAt)) return "A rodada deve iniciar antes do ponto azul."
  if (t(dates.blueClosesAt) <= t(dates.blueOpensAt)) return "Encerramento do ponto azul deve ser posterior."
  if (t(dates.freeOpensAt) <= t(dates.blueClosesAt)) return "Desafios livres devem iniciar após o ponto azul."
  if (t(dates.freeClosesAt) <= t(dates.freeOpensAt)) return "Encerramento dos desafios livres deve ser posterior."
  if (t(dates.closesAt) <= t(dates.opensAt) || t(dates.closesAt) <= t(dates.freeOpensAt)) {
    return "Encerramento da rodada deve ser posterior ao início."
  }
  if (t(dates.freeClosesAt) > t(dates.closesAt)) return "Desafios livres devem encerrar antes do fim da rodada."
  return null
}

// Tolerância do "atrasada" (R5): o relógio do servidor confere a cada minuto e
// um deploy leva alguns minutos. Sem ela, a rodada que abre na mesma hora do
// ponto azul (a sugestão padrão) virava atrasada antes de abrir.
export const LATE_GRACE_MS = 15 * 60_000

export function blueStartedTooLongAgo(dates: RoundDates, now: Date): boolean {
  return now.getTime() - dates.blueOpensAt.getTime() > LATE_GRACE_MS
}

// R5: por categoria, a programada vencida de menor abertura. Com outra aberta
// na categoria ela espera; com o ponto azul começado há mais de 15 min ela
// fica atrasada (o admin ajusta as datas); senão abre.
export function planOpenings(
  rounds: ScheduleRound[],
  now: Date
): { open: number[]; waiting: number[]; late: number[] } {
  const result = { open: [] as number[], waiting: [] as number[], late: [] as number[] }
  const byRanking = new Map<number, ScheduleRound[]>()
  for (const item of rounds) {
    const list = byRanking.get(item.rankingId) ?? []
    list.push(item)
    byRanking.set(item.rankingId, list)
  }
  for (const list of byRanking.values()) {
    const due = list
      .filter((item) => item.status === "draft" && item.dates.opensAt.getTime() <= now.getTime())
      .sort((a, b) => a.dates.opensAt.getTime() - b.dates.opensAt.getTime() || a.id - b.id)[0]
    if (!due) continue
    if (list.some((item) => item.status === "open")) {
      result.waiting.push(due.id)
    } else if (blueStartedTooLongAgo(due.dates, now)) {
      result.late.push(due.id)
    } else {
      result.open.push(due.id)
    }
  }
  return result
}

// "Abrir agora": as mesmas condições da abertura sozinha, e sem passar na
// frente de uma programada anterior da mesma categoria.
export function manualOpenProblem(round: ScheduleRound, others: ScheduleRound[], now: Date): string | null {
  const sameCategory = others.filter((item) => item.rankingId === round.rankingId && item.id !== round.id)
  if (sameCategory.some((item) => item.status === "open")) {
    return "Feche a rodada aberta desta categoria antes."
  }
  if (sameCategory.some((item) => item.status === "draft" && item.referenceMonth < round.referenceMonth)) {
    return "A rodada não pode abrir antes da anterior."
  }
  if (blueStartedTooLongAgo(round.dates, now)) {
    return `Ajuste as datas antes de abrir: o ponto azul começava em ${formatRoundMoment(round.dates.blueOpensAt)}.`
  }
  return null
}

export function shiftRoundDates(dates: RoundDates, days: number): RoundDates {
  const add = (value: Date) => new Date(value.getTime() + days * DAY_MS)
  return {
    opensAt: add(dates.opensAt),
    blueOpensAt: add(dates.blueOpensAt),
    blueClosesAt: add(dates.blueClosesAt),
    freeOpensAt: add(dates.freeOpensAt),
    freeClosesAt: add(dates.freeClosesAt),
    closesAt: add(dates.closesAt),
  }
}

// R12: empurrar as programadas seguintes da mesma categoria pelos mesmos dias.
// Abertas e fechadas nunca mudam.
export function cascadeShift(
  rounds: ScheduleRound[],
  fromRoundId: number,
  days: number
): Array<{ id: number; dates: RoundDates }> {
  const from = rounds.find((item) => item.id === fromRoundId)
  if (!from) return []
  return rounds
    .filter(
      (item) =>
        item.rankingId === from.rankingId &&
        item.status === "draft" &&
        item.id !== from.id &&
        item.referenceMonth > from.referenceMonth
    )
    .sort((a, b) => a.referenceMonth.localeCompare(b.referenceMonth))
    .map((item) => ({ id: item.id, dates: shiftRoundDates(item.dates, days) }))
}

const monthsBetween = (from: string, to: string) => {
  const a = parseMonth(from)
  const b = parseMonth(to)
  return (b.year - a.year) * 12 + (b.month - a.month)
}

// R13: a anterior deslocada pelos meses de diferença; sem anterior, a sugestão
// de hoje da tela "Programar datas".
export function suggestRoundDates(
  previous: { referenceMonth: string; dates: RoundDates } | null,
  referenceMonth: string
): RoundDates {
  if (previous) {
    const offset = monthsBetween(previous.referenceMonth, referenceMonth)
    const move = (value: Date) => shiftMonth(value, offset) as Date
    return {
      opensAt: move(previous.dates.opensAt),
      blueOpensAt: move(previous.dates.blueOpensAt),
      blueClosesAt: move(previous.dates.blueClosesAt),
      freeOpensAt: move(previous.dates.freeOpensAt),
      freeClosesAt: move(previous.dates.freeClosesAt),
      closesAt: move(previous.dates.closesAt),
    }
  }
  const defaults = scheduleFormDefaults(referenceMonth)
  return {
    opensAt: defaults.roundOpen,
    blueOpensAt: defaults.blueOpen,
    blueClosesAt: defaults.blueClose,
    freeOpensAt: defaults.openStart,
    freeClosesAt: defaults.openEnd,
    closesAt: defaults.roundClose,
  }
}

// "Fechar todas" (spec 2026-12-04-rodadas-independentes, R7): a categoria atual
// e as 3 categorias marcadas hoje pelo slug (o Envio 3 passa para uma coluna).
// A Feminino B fica de fora.
export const CLOSE_ALL_SLUGS = ["ranking-masculino", "ranking-feminino", "ranking-master-45"] as const

export function closeAllTargets<T extends { id: number; slug: string }>(rankings: T[], currentId: number): T[] {
  const byId = new Map(rankings.map((item) => [item.id, item]))
  const bySlug = new Map(rankings.map((item) => [item.slug, item]))
  const picked = [byId.get(currentId), ...CLOSE_ALL_SLUGS.map((slug) => bySlug.get(slug))]
  const seen = new Set<number>()
  return picked.filter((item): item is T => {
    if (!item || seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}

// Programar datas (spec 2026-12-04-blocos-6-7, 6.4): "Aplicar as mesmas datas à
// rodada de {mês} das outras categorias". Só entram as rodadas programadas
// daquele mês; aberta, fechada ou sem a rodada ficam de fora com o motivo.
type SameDatesRound = { id: number; rankingId: number; month: string; status: "draft" | "open" | "closed" }

export const monthSlashYear = (referenceMonth: string) =>
  `${monthName(referenceMonth)}/${parseMonth(referenceMonth).year}`

export function planSameDatesForOthers(input: {
  month: string
  editedRankingId: number
  rounds: SameDatesRound[]
  categories: Array<{ id: number; name: string }>
}): { targets: Array<{ roundId: number; rankingId: number }>; skipped: Array<{ rankingName: string; reason: string }> } {
  const when = monthSlashYear(input.month)
  const targets: Array<{ roundId: number; rankingId: number }> = []
  const skipped: Array<{ rankingName: string; reason: string }> = []
  for (const category of input.categories) {
    if (category.id === input.editedRankingId) continue
    const round = input.rounds.find((item) => item.rankingId === category.id && item.month === input.month)
    if (!round) skipped.push({ rankingName: category.name, reason: `não tem a rodada de ${when}` })
    else if (round.status === "open") skipped.push({ rankingName: category.name, reason: `${when} já está aberta` })
    else if (round.status === "closed") skipped.push({ rankingName: category.name, reason: `${when} já está fechada` })
    else targets.push({ roundId: round.id, rankingId: category.id })
  }
  return { targets, skipped }
}

// R7: "Fechar todas as categorias" só com todas abertas no mesmo mês e salvas;
// senão não fecha nenhuma e diz o que falta.
export function closeAllProblem(
  categories: Array<{ name: string; openMonth: string | null; saved: boolean }>
): string | null {
  const withoutRound = categories.filter((item) => !item.openMonth)
  if (withoutRound.length) {
    return withoutRound.map((item) => `${item.name}: não há rodada aberta nesta categoria.`).join("\n")
  }
  const months = new Set(categories.map((item) => item.openMonth))
  if (months.size > 1) {
    const list = categories.map((item) => `${item.name} (${monthLabel(item.openMonth as string)})`).join(", ")
    return `As categorias estão em rodadas de meses diferentes: ${list}. Feche uma de cada vez.`
  }
  const unsaved = categories
    .map((item) => closeBlockReason({ rankingName: item.name, saved: item.saved, changedAfterSave: [] }))
    .filter((reason): reason is string => Boolean(reason))
  return unsaved.length ? unsaved.join("\n") : null
}

const ORDER_PROBLEM = "A rodada não pode abrir antes da anterior."

type Dated = { id?: number; referenceMonth: string; dates: RoundDates }

// Pares seguidos da categoria (pela ordem do mês) em que a de depois abre antes
// (ou junto) da anterior. Só conta par em que uma das duas mudou.
const orderBreaks = <T extends Dated>(list: T[], changed: (item: T) => boolean): T[] => {
  const sorted = [...list].sort((a, b) => a.referenceMonth.localeCompare(b.referenceMonth))
  const breaks: T[] = []
  for (let index = 1; index < sorted.length; index++) {
    const before = sorted[index - 1]
    const after = sorted[index]
    if (!changed(before) && !changed(after)) continue
    if (after.dates.opensAt.getTime() <= before.dates.opensAt.getTime()) breaks.push(after)
  }
  return breaks
}

// "Programar rodadas" (R13): valida as novas contra as que já existem.
export function programProblems(
  existing: ScheduleRound[],
  incoming: Array<{ rankingId: number; referenceMonth: string; dates: RoundDates }>
): string[] {
  const monthsOf = (rankingId: number) => [
    ...existing.filter((item) => item.rankingId === rankingId).map((item) => item.referenceMonth),
    ...incoming.filter((item) => item.rankingId === rankingId).map((item) => item.referenceMonth),
  ]
  const labelOf = (rankingId: number, month: string) =>
    roundLabel(roundNumber(monthsOf(rankingId), month), month)

  const problems: string[] = []
  const seen = new Set<string>()
  for (const item of incoming) {
    const key = `${item.rankingId}:${item.referenceMonth}`
    const label = labelOf(item.rankingId, item.referenceMonth)
    const repeated =
      seen.has(key) ||
      existing.some((round) => round.rankingId === item.rankingId && round.referenceMonth === item.referenceMonth)
    seen.add(key)
    if (repeated) {
      const text = `Já existe a ${label} nesta categoria.`
      if (!problems.includes(text)) problems.push(text)
      continue
    }
    const datesProblem = roundDatesProblem(item.dates)
    if (datesProblem) problems.push(`${label}: ${datesProblem}`)
  }
  if (problems.length) return problems

  for (const rankingId of new Set(incoming.map((item) => item.rankingId))) {
    const list = [
      ...existing.filter((item) => item.rankingId === rankingId).map((item) => ({ ...item, isNew: false })),
      ...incoming.filter((item) => item.rankingId === rankingId).map((item) => ({ ...item, isNew: true })),
    ]
    for (const item of orderBreaks(list, (entry) => entry.isNew)) {
      problems.push(`${labelOf(rankingId, item.referenceMonth)}: ${ORDER_PROBLEM}`)
    }
  }
  return problems
}

// "Editar datas" (R6 e R12): a rodada (programada ou aberta) com as datas novas
// e, se pedido, as programadas seguintes empurradas pela mudança do encerramento.
export function planEdit(
  rounds: ScheduleRound[],
  roundId: number,
  dates: RoundDates,
  cascade: boolean
): { problem: string | null; updates: Array<{ id: number; dates: RoundDates }>; days: number } {
  const target = rounds.find((item) => item.id === roundId)
  if (!target) return { problem: "Rodada não encontrada.", updates: [], days: 0 }
  if (target.status === "closed") return { problem: "Rodada fechada não muda.", updates: [], days: 0 }
  const datesProblem = roundDatesProblem(dates)
  if (datesProblem) return { problem: datesProblem, updates: [], days: 0 }

  const days = Math.round((dates.closesAt.getTime() - target.dates.closesAt.getTime()) / DAY_MS)
  const following = cascade && days !== 0 ? cascadeShift(rounds, roundId, days) : []
  const updates = [{ id: roundId, dates }, ...following]
  const changed = new Map(updates.map((item) => [item.id, item.dates]))
  const category = rounds
    .filter((item) => item.rankingId === target.rankingId)
    .map((item) => ({ ...item, dates: changed.get(item.id) ?? item.dates }))
  const problem = orderBreaks(category, (item) => changed.has(item.id)).length ? ORDER_PROBLEM : null
  return { problem, updates: problem ? [] : updates, days }
}
