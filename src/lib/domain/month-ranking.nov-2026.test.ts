import assert from "node:assert/strict"
import { test } from "node:test"

import geral from "./fixtures/geral-nov-2026.json"
import master45 from "./fixtures/master45-nov-2026.json"
import { calcularRankingDoMes } from "./month-ranking"
import type { RankingRoundEvent } from "./ranking-round-processor"
import { walkoverPenaltiesForMonth } from "./walkover-rules"

// Novembro/2026 aprovado pelo responsável do clube e gravado em produção em
// 02/12/2026. Dados reais, só ids, posições e resultados (sem nomes).
type Fixture = typeof master45

const reproduce = (fixture: Fixture) => {
  const suspended = new Set(fixture.suspendedAtClose)
  const result = calcularRankingDoMes({
    start: fixture.start.map(([userId, position]) => ({ userId, position })),
    members: fixture.start.map(([userId, position]) => ({
      userId,
      membershipId: userId,
      isSuspended: suspended.has(userId),
      position,
    })),
    events: fixture.events.map((event, index) => ({
      challengeId: event.challengeId,
      challengerId: event.challengerId,
      challengedId: event.challengedId,
      result: event.result as RankingRoundEvent["result"],
      isAccess: false,
      ignoreRules: false,
      challengerSnapshot: event.challengerSnapshot,
      challengedSnapshot: event.challengedSnapshot,
      playedAt: event.playedAt ? new Date(event.playedAt) : null,
      sourceIndex: index,
    })),
    penalizedUserIds: walkoverPenaltiesForMonth({
      month: fixture.month,
      roundMonths: fixture.roundMonths,
      walkovers: fixture.walkovers,
    }).map((decision) => decision.userId),
    maxPositionsUp: 10,
  })
  return [...result.active, ...result.suspended]
}

const expectedOrder = (fixture: Fixture) =>
  [...fixture.expected].sort((a, b) => a[1] - b[1]).map(([userId]) => userId)

test("reproduz o novembro/2026 aprovado do Master 45+", () => {
  assert.deepEqual(reproduce(master45), expectedOrder(master45))
})

test("reproduz o novembro/2026 aprovado do Masculino Geral (com a penalidade de W.O. uma vez)", () => {
  assert.deepEqual(reproduce(geral as Fixture), expectedOrder(geral as Fixture))
})
