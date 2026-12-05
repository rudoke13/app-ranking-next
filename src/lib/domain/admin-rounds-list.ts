import {
  datesFromRoundRow,
  formatRoundMoment,
  monthLabel,
  planOpenings,
  roundLabel,
  roundNumber,
  roundShortLabel,
  type RoundDateColumns,
  type RoundDates,
  type ScheduleRound,
} from "@/lib/domain/round-schedule"

// Lista da tela Admin → Rodadas (GET /api/admin/rounds). A lista e quem está
// vendo vão juntos dentro de `data`, que é a parte que o apiGet entrega à tela.
// Rodadas independentes (spec 2026-12-04): número e nome da rodada, estado em
// português e os avisos de rodada esperando ou atrasada (R5).

export type AdminRoundsViewer = {
  role: string
  allowedRankingIds: number[] | null
}

export type AdminRoundState = "programada" | "aberta" | "fechada"

export type AdminRoundItem = {
  id: number
  title: string
  status: string
  referenceMonth: string
  referenceLabel: string
  ranking: { id: number; name: string } | null
  openChallengesAt: string
  matchesDeadline: string
  number: number
  label: string
  shortLabel: string
  state: AdminRoundState
  // Programada com a data de abrir vencida, esperando a aberta fechar.
  waiting: boolean
  // Programada vencida com o ponto azul já começado: o admin ajusta as datas.
  late: boolean
  dates: Record<keyof RoundDates, string>
  closedAt: string | null
}

// Aviso do topo da tela, com a rodada a que se refere (para o botão ao lado).
export type AdminRoundWarning = {
  roundId: number
  kind: "esperando" | "atrasada"
  text: string
}

export type AdminRoundsListData = {
  rounds: AdminRoundItem[]
  warnings: AdminRoundWarning[]
  viewer: AdminRoundsViewer
  // Só para o admin: as categorias ativas, as mesmas que "Aplicar as mesmas
  // datas" usa (6.4).
  activeCategories?: Array<{ id: number; name: string }>
}

type RoundRow = RoundDateColumns & {
  id: number
  title: string
  status: "draft" | "open" | "closed"
  ranking_id: number | null
  reference_month: Date
  closed_at: Date | null
  rankings: { id: number; name: string } | null
}

const monthValue = (value: Date) =>
  `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`

const STATE: Record<RoundRow["status"], AdminRoundState> = {
  draft: "programada",
  open: "aberta",
  closed: "fechada",
}

const yearLabel = (number: number, month: string) => `${number}ª rodada de ${month.slice(0, 4)}`

export function adminRoundsListData(
  rounds: RoundRow[],
  viewer: AdminRoundsViewer,
  now: Date
): AdminRoundsListData {
  // Meses que contam para o número: os da categoria e os das rodadas gerais
  // antigas (como em roundLabelsFor); rodada geral conta entre as gerais.
  const generalMonths = rounds.filter((row) => row.ranking_id === null).map((row) => monthValue(row.reference_month))
  const monthsOf = (rankingId: number | null) =>
    rankingId === null
      ? generalMonths
      : [
          ...generalMonths,
          ...rounds.filter((row) => row.ranking_id === rankingId).map((row) => monthValue(row.reference_month)),
        ]
  const numberOf = (row: RoundRow) => roundNumber(monthsOf(row.ranking_id), monthValue(row.reference_month))

  const schedule: ScheduleRound[] = rounds
    .filter((row) => row.ranking_id !== null && row.status !== "closed")
    .filter((row) => row.status !== "draft" || row.round_opens_at !== null)
    .map((row) => ({
      id: row.id,
      rankingId: row.ranking_id as number,
      referenceMonth: monthValue(row.reference_month),
      status: row.status,
      dates: datesFromRoundRow(row),
    }))
  const plan = planOpenings(schedule, now)
  const waiting = new Set(plan.waiting)
  const late = new Set(plan.late)

  const items: AdminRoundItem[] = rounds.map((row) => {
    const month = monthValue(row.reference_month)
    const number = numberOf(row)
    const dates = datesFromRoundRow(row)
    return {
      id: row.id,
      title: row.title,
      status: row.status,
      referenceMonth: month,
      referenceLabel: monthLabel(month),
      ranking: row.rankings ? { id: row.rankings.id, name: row.rankings.name } : null,
      openChallengesAt: row.open_challenges_at.toISOString(),
      matchesDeadline: row.matches_deadline.toISOString(),
      number,
      label: roundLabel(number, month),
      shortLabel: roundShortLabel(number, month),
      state: STATE[row.status],
      waiting: waiting.has(row.id),
      late: late.has(row.id),
      dates: {
        opensAt: dates.opensAt.toISOString(),
        blueOpensAt: dates.blueOpensAt.toISOString(),
        blueClosesAt: dates.blueClosesAt.toISOString(),
        freeOpensAt: dates.freeOpensAt.toISOString(),
        freeClosesAt: dates.freeClosesAt.toISOString(),
        closesAt: dates.closesAt.toISOString(),
      },
      closedAt: row.closed_at?.toISOString() ?? null,
    }
  })

  const warnings: AdminRoundWarning[] = []
  const ordered = [...items].sort(
    (a, b) => (a.ranking?.name ?? "").localeCompare(b.ranking?.name ?? "") || a.referenceMonth.localeCompare(b.referenceMonth)
  )
  for (const item of ordered) {
    const name = item.ranking?.name ?? "Geral"
    const monthName = item.referenceLabel.split(" de ")[0]
    if (item.waiting) {
      const open = items.find((other) => other.ranking?.id === item.ranking?.id && other.state === "aberta")
      warnings.push({
        roundId: item.id,
        kind: "esperando",
        text: `${name}: a ${yearLabel(item.number, item.referenceMonth)} (${monthName}) devia abrir em ${formatRoundMoment(new Date(item.dates.opensAt))}, mas a ${open ? yearLabel(open.number, open.referenceMonth) : "rodada anterior"} ainda está aberta.`,
      })
    }
    if (item.late) {
      warnings.push({
        roundId: item.id,
        kind: "atrasada",
        text: `${name}: a ${yearLabel(item.number, item.referenceMonth)} está atrasada (o ponto azul começava em ${formatRoundMoment(new Date(item.dates.blueOpensAt))}).`,
      })
    }
  }

  return { rounds: items, warnings, viewer }
}
