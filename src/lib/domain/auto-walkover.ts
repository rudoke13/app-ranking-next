import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import { eventObject } from "@/lib/domain/month-flow"

// W.O. automático (spec 2026-12-04-blocos-6-7, 6.9): o Salvar grava o jogo sem
// resultado como W.O. duplo e deixa um evento com `automatic_double_walkover`.
// Vale o último evento que mexe no resultado: resultado lançado depois, edição
// com outro resultado, ou o Restaurar (`automatic_double_walkover_undone`), tira
// a marca. Editar só a data, ou salvar o mesmo W.O. duplo, não tira. No banco
// real o payload é texto: lido e interpretado aqui, nunca filtrado pelo caminho
// do JSON.

type EventRow = { id: number; challenge_id: number; event_type: string; created_at: Date | null; payload: unknown }

const isDoubleWalkover = (result: unknown) => {
  if (!result || typeof result !== "object") return false
  const value = result as Record<string, unknown>
  return value.double_walkover === true || (value.challenger_walkover === true && value.challenged_walkover === true)
}

const changesResult = (event: EventRow) => {
  if (event.event_type === "completed") return true
  const payload = eventObject(event.payload)
  if (!payload) return false
  if (payload.automatic_double_walkover === true || payload.automatic_double_walkover_undone === true) return true
  if (payload.result === null || payload.result === undefined) return false
  return !isDoubleWalkover(payload.result)
}

const later = (a: EventRow, b: EventRow) => {
  const timeA = a.created_at?.getTime() ?? 0
  const timeB = b.created_at?.getTime() ?? 0
  return timeA !== timeB ? timeA > timeB : a.id > b.id
}

export function autoWalkoverIdsFromEvents(events: EventRow[]): Set<number> {
  const last = new Map<number, EventRow>()
  for (const event of events) {
    if (!changesResult(event)) continue
    const current = last.get(event.challenge_id)
    if (!current || later(event, current)) last.set(event.challenge_id, event)
  }
  const ids = new Set<number>()
  for (const [challengeId, event] of last) {
    if (eventObject(event.payload)?.automatic_double_walkover === true) ids.add(challengeId)
  }
  return ids
}

export async function autoWalkoverChallengeIds(
  client: Prisma.TransactionClient | typeof db,
  challengeIds: number[]
): Promise<Set<number>> {
  if (!challengeIds.length) return new Set()
  const events = await client.challenge_events.findMany({
    where: { challenge_id: { in: challengeIds }, event_type: { in: ["updated", "completed"] } },
    select: { id: true, challenge_id: true, event_type: true, created_at: true, payload: true },
  })
  return autoWalkoverIdsFromEvents(events)
}

// W.O. automáticos de uma rodada da categoria (período [start, end)), em ordem.
export async function roundAutoWalkoverIds(
  client: Prisma.TransactionClient | typeof db,
  rankingId: number,
  start: Date,
  end: Date
): Promise<number[]> {
  const doubles = await client.challenges.findMany({
    where: {
      ranking_id: rankingId,
      status: "completed",
      challenger_walkover: true,
      challenged_walkover: true,
      ...challengesInPeriod(start, end),
    },
    select: { id: true },
  })
  const ids = await autoWalkoverChallengeIds(client, doubles.map((row) => row.id))
  return [...ids].sort((a, b) => a - b)
}

// O que o Salvar mudou no jogo, de volta a "sem resultado".
export function undoAutoWalkoverData(now: Date) {
  return {
    status: "scheduled" as const,
    winner: null,
    challenger_walkover: false,
    challenged_walkover: false,
    played_at: null,
    result_reported_at: null,
    updated_at: now,
  }
}
