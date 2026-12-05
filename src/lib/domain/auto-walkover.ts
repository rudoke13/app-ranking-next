import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { eventObject } from "@/lib/domain/month-flow"

// W.O. automático (spec 2026-12-04-blocos-6-7, 6.9): o Salvar grava o jogo sem
// resultado como W.O. duplo e deixa um evento com `automatic_double_walkover`.
// Vale o último evento do jogo: resultado lançado depois, ou o Restaurar
// (`automatic_double_walkover_undone`), tira a marca. No banco real o payload é
// texto: lido e interpretado aqui, nunca filtrado pelo caminho do JSON.

type EventRow = { id: number; challenge_id: number; created_at: Date | null; payload: unknown }

const later = (a: EventRow, b: EventRow) => {
  const timeA = a.created_at?.getTime() ?? 0
  const timeB = b.created_at?.getTime() ?? 0
  return timeA !== timeB ? timeA > timeB : a.id > b.id
}

export function autoWalkoverIdsFromEvents(events: EventRow[]): Set<number> {
  const last = new Map<number, EventRow>()
  for (const event of events) {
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
    select: { id: true, challenge_id: true, created_at: true, payload: true },
  })
  return autoWalkoverIdsFromEvents(events)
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
