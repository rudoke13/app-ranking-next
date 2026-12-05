import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { logAction, monthOfDate } from "@/lib/domain/admin-log"
import { recordRoundBluePoints } from "@/lib/domain/blue-point-record"
import { afterLicenseReturns, applyLicenseReturns, type AppliedLicenseReturn } from "@/lib/domain/license-return"
import {
  datesFromRoundRow,
  manualOpenProblem,
  planOpenings,
  roundLabel,
  roundNumber,
  type ScheduleRound,
} from "@/lib/domain/round-schedule"

// Ciclo de vida das rodadas independentes (spec 2026-12-04-rodadas-independentes-design.md):
// programada (draft) → aberta (open) → fechada (closed). Fechar não abre a
// próxima por conta própria; a programada abre na data dela, se a categoria
// não tiver outra aberta (R5).

// Chave do advisory lock da abertura, por categoria. Os outros em uso: desafios
// (rankingId, userId) e (-rankingId, userId), saída 2_000_000_001, Salvar
// -2_100_000_000.
export const ROUND_OPEN_LOCK_NAMESPACE = 2_000_000_002

export type OpenRound = {
  id: number
  rankingId: number | null
  referenceMonth: Date
  opensAt: Date | null
  closesAt: Date | null
}

export type RoundRow = {
  id: number
  ranking_id: number | null
  reference_month: Date
  status: "draft" | "open" | "closed"
  round_opens_at: Date | null
  blue_point_opens_at: Date
  blue_point_closes_at: Date | null
  open_challenges_at: Date
  open_challenges_end_at: Date | null
  matches_deadline: Date
}

const roundRowSelect = {
  id: true,
  ranking_id: true,
  reference_month: true,
  status: true,
  round_opens_at: true,
  blue_point_opens_at: true,
  blue_point_closes_at: true,
  open_challenges_at: true,
  open_challenges_end_at: true,
  matches_deadline: true,
} as const

export const monthValueOfKey = (value: Date) =>
  `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`

// Mês aberto = o da rodada aberta da categoria. Sem rodada aberta, nenhum (R9).
export function isOpenMonthValue(openMonth: string | null, month: string): boolean {
  return openMonth !== null && openMonth === month
}

// Programada sem data de abrir nunca abre sozinha: fica fora do plano.
const toScheduleRound = (row: RoundRow): ScheduleRound | null => {
  if (row.ranking_id === null) return null
  if (row.status === "draft" && !row.round_opens_at) return null
  return {
    id: row.id,
    rankingId: row.ranking_id,
    referenceMonth: monthValueOfKey(row.reference_month),
    status: row.status,
    dates: datesFromRoundRow(row),
  }
}

const toScheduleRounds = (rows: RoundRow[]) =>
  rows.map(toScheduleRound).filter((item): item is ScheduleRound => item !== null)

const toOpenRound = (row: {
  id: number
  ranking_id: number | null
  reference_month: Date
  round_opens_at: Date | null
  matches_deadline: Date
}): OpenRound => ({
  id: row.id,
  rankingId: row.ranking_id,
  referenceMonth: row.reference_month,
  opensAt: row.round_opens_at,
  closesAt: row.matches_deadline,
})

const openRoundSelect = {
  id: true,
  ranking_id: true,
  reference_month: true,
  round_opens_at: true,
  matches_deadline: true,
} as const

// A rodada aberta da categoria; senão a geral aberta (rodadas antigas sem categoria).
export async function findOpenRound(rankingId: number): Promise<OpenRound | null> {
  const category = await db.rounds.findFirst({
    where: { status: "open", ranking_id: rankingId },
    select: openRoundSelect,
    orderBy: [{ reference_month: "desc" }, { id: "desc" }],
  })
  if (category) return toOpenRound(category)
  const general = await db.rounds.findFirst({
    where: { status: "open", ranking_id: null },
    select: openRoundSelect,
    orderBy: [{ reference_month: "desc" }, { id: "desc" }],
  })
  return general ? toOpenRound(general) : null
}

// Trava por categoria para abrir, programar e editar rodadas.
export const lockCategory = (tx: Prisma.TransactionClient, rankingId: number) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(CAST(${ROUND_OPEN_LOCK_NAMESPACE} AS integer), CAST(${rankingId} AS integer))`

// Rodadas da categoria no formato das regras puras (todas, para número e ordem).
export function toScheduleRoundForEdit(row: RoundRow, rankingKey: number): ScheduleRound {
  return {
    id: row.id,
    rankingId: rankingKey,
    referenceMonth: monthValueOfKey(row.reference_month),
    status: row.status,
    dates: datesFromRoundRow(row),
  }
}

export const roundRowColumns = roundRowSelect

const categoryRounds = (tx: Prisma.TransactionClient, rankingId: number) =>
  tx.rounds.findMany({
    where: { ranking_id: rankingId, status: { in: ["draft", "open"] } },
    select: roundRowSelect,
  }) as Promise<RoundRow[]>

// R5: abre a programada vencida de cada categoria sem rodada aberta, desde que o
// ponto azul dela ainda não tenha começado. Trava por categoria e update
// condicional: duas chamadas ao mesmo tempo (relógio, tela, Fechar rodada) não
// deixam duas rodadas abertas na categoria.
export async function openDueRounds(
  now: Date,
  rankingIds?: number[]
): Promise<{ opened: number[]; waiting: number[]; late: number[] }> {
  const result = { opened: [] as number[], waiting: [] as number[], late: [] as number[] }
  const due = await db.rounds.findMany({
    where: {
      status: "draft",
      ranking_id: rankingIds ? { in: rankingIds } : { not: null },
      round_opens_at: { lte: now },
    },
    select: { ranking_id: true },
    distinct: ["ranking_id"],
  })
  for (const row of due) {
    const rankingId = row.ranking_id
    if (rankingId === null) continue
    const plan = await db.$transaction(async (tx) => {
      await lockCategory(tx, rankingId)
      const rows = await categoryRounds(tx, rankingId)
      const decided = planOpenings(toScheduleRounds(rows), now)
      const opened: number[] = []
      const returns: Array<{ roundMonth: Date; applied: AppliedLicenseReturn[] }> = []
      if (!rows.some((item) => item.status === "open")) {
        for (const id of decided.open.slice(0, 1)) {
          const updated = await tx.rounds.updateMany({
            where: { id: id, status: "draft" },
            data: { status: "open", updated_at: now },
          })
          if (updated.count) {
            opened.push(id)
            // Registro (spec 2026-12-04-historico-acoes): abriu sozinha pela data.
            const month = rows.find((item) => item.id === id)?.reference_month ?? null
            await logAction(tx, {
              action: "round_opened",
              actorId: null,
              rankingId,
              roundId: id,
              roundMonth: month,
              details: { month: month ? monthOfDate(month) : null },
            })
            // Volta da licença (spec 2026-12-04-volta-licenca, R3): antes de qualquer jogo.
            const applied = await applyLicenseReturns(tx, { rankingId, roundId: id, now })
            if (month) returns.push({ roundMonth: month, applied })
          }
        }
      }
      return { opened, waiting: decided.waiting, late: decided.late, returns }
    }, { timeout: 60_000 })
    for (const item of plan.returns) {
      await afterLicenseReturns({ rankingId, roundMonth: item.roundMonth, applied: item.applied })
      // Registro do ponto azul da rodada que abriu (spec 2026-12-04-blocos-6-7, A2).
      await recordRoundBluePoints({ rankingId, roundMonth: item.roundMonth })
    }
    result.opened.push(...plan.opened)
    result.waiting.push(...plan.waiting)
    result.late.push(...plan.late)
  }
  return result
}

// "Abrir agora" (R5 e decisão 8): mesmas condições da abertura sozinha; abrir
// antes da data mantém as datas programadas e o período começa na abertura real.
export async function openRoundNow(roundId: number, now: Date, actorId: number | null = null): Promise<string | null> {
  const target = await db.rounds.findUnique({ where: { id: roundId }, select: { ranking_id: true, status: true } })
  if (!target) return "Rodada não encontrada."
  if (target.ranking_id === null) return "Esta rodada não tem categoria."
  if (target.status !== "draft") return "Esta rodada não está programada."
  const rankingId = target.ranking_id
  const outcome = await db.$transaction(async (tx) => {
    await lockCategory(tx, rankingId)
    const rows = await categoryRounds(tx, rankingId)
    const row = rows.find((item) => item.id === roundId)
    if (!row || row.status !== "draft") return { problem: "Esta rodada não está programada." }
    if (!row.round_opens_at) return { problem: "Informe a data de abrir antes." }
    const round = toScheduleRound(row)
    if (!round) return { problem: "Informe a data de abrir antes." }
    const problem = manualOpenProblem(round, toScheduleRounds(rows), now)
    if (problem) return { problem }
    const opensEarly = row.round_opens_at.getTime() > now.getTime()
    const updated = await tx.rounds.updateMany({
      where: { id: roundId, status: "draft" },
      data: { status: "open", updated_at: now, ...(opensEarly ? { round_opens_at: now } : {}) },
    })
    if (!updated.count) return { problem: "Esta rodada não está programada." }
    await logAction(tx, {
      action: "round_opened",
      actorId,
      rankingId,
      roundId,
      roundMonth: row.reference_month,
      details: { month: monthOfDate(row.reference_month) },
    })
    // Volta da licença (spec 2026-12-04-volta-licenca, R3): antes de qualquer jogo.
    const applied = await applyLicenseReturns(tx, { rankingId, roundId, now })
    return { problem: null, roundMonth: row.reference_month, applied }
  }, { timeout: 60_000 })
  if (outcome.problem !== null) return outcome.problem
  await afterLicenseReturns({ rankingId, roundMonth: outcome.roundMonth, applied: outcome.applied })
  // Registro do ponto azul da rodada que abriu (spec 2026-12-04-blocos-6-7, A2).
  await recordRoundBluePoints({ rankingId, roundMonth: outcome.roundMonth })
  return null
}

// Meses de rodada que contam para o número (da categoria e as gerais antigas).
async function categoryRoundMonths(rankingId: number): Promise<string[]> {
  const rows = await db.rounds.findMany({
    where: { OR: [{ ranking_id: rankingId }, { ranking_id: null }] },
    select: { reference_month: true },
    distinct: ["reference_month"],
  })
  return rows.map((row) => monthValueOfKey(row.reference_month))
}

// Mês "YYYY-MM" → "Nª rodada de AAAA · <mês>" (R11).
export async function roundLabelsFor(rankingId: number): Promise<Map<string, string>> {
  const months = await categoryRoundMonths(rankingId)
  return new Map(months.map((month) => [month, roundLabel(roundNumber(months, month), month)]))
}

export type RoundState = {
  open: { id: number; referenceMonth: string; label: string } | null
  next: {
    id: number
    referenceMonth: string
    label: string
    opensAt: string
    state: "programada" | "esperando" | "atrasada"
  } | null
}

// A rodada aberta da categoria e a próxima programada (para as telas).
export async function roundStateFor(rankingId: number, now: Date): Promise<RoundState> {
  const [rows, months, openRound] = await Promise.all([
    db.rounds.findMany({
      where: { ranking_id: rankingId, status: { in: ["draft", "open"] } },
      select: roundRowSelect,
    }) as Promise<RoundRow[]>,
    categoryRoundMonths(rankingId),
    findOpenRound(rankingId),
  ])
  const labelOf = (month: string) => roundLabel(roundNumber(months, month), month)
  const open = openRound
    ? {
        id: openRound.id,
        referenceMonth: monthValueOfKey(openRound.referenceMonth),
        label: labelOf(monthValueOfKey(openRound.referenceMonth)),
      }
    : null
  const scheduled = toScheduleRounds(rows)
  const nextDraft = scheduled
    .filter((item) => item.status === "draft")
    .sort((a, b) => a.dates.opensAt.getTime() - b.dates.opensAt.getTime() || a.id - b.id)[0]
  if (!nextDraft) return { open, next: null }
  const plan = planOpenings(scheduled, now)
  const state = plan.waiting.includes(nextDraft.id)
    ? "esperando"
    : plan.late.includes(nextDraft.id)
      ? "atrasada"
      : "programada"
  return {
    open,
    next: {
      id: nextDraft.id,
      referenceMonth: nextDraft.referenceMonth,
      label: labelOf(nextDraft.referenceMonth),
      opensAt: nextDraft.dates.opensAt.toISOString(),
      state,
    },
  }
}
