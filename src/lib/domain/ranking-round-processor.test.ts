import assert from "node:assert/strict"
import { test } from "node:test"

import { atualizarRanking, type RankingRoundEvent } from "./ranking-round-processor"

const positionsOf = (result: ReturnType<typeof atualizarRanking>) =>
  new Map(result.rankingAtualizado.map((row) => [Number(row.id), Number(row.pos)]))

// Regra (confirmada em 02/12/2026): quando dois jogadores disputam a mesma
// posição, fica na frente quem tinha a melhor posição de início.
// Caso real: Pistilli (12, limite 20) x Croza (13, limite 20) em nov/2026.
test("no mesmo limite de queda, fica na frente quem tinha melhor posição de início", () => {
  const baseline = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1,
    pos: index + 1,
  }))
  const events: RankingRoundEvent[] = [
    // 4 desafia o 1 e perde: limite 4 + 3 = 7
    { challengerId: 4, challengedId: 1, result: "challenger_loss", isAccess: false, challengerSnapshot: 4, challengedSnapshot: 1 },
    // 5 desafia o 3 e perde: limite 5 + 2 = 7
    { challengerId: 5, challengedId: 3, result: "challenger_loss", isAccess: false, challengerSnapshot: 5, challengedSnapshot: 3 },
    // 10 vence o 6 e passa os dois perdedores
    { challengerId: 10, challengedId: 6, result: "challenger_win", isAccess: false, challengerSnapshot: 10, challengedSnapshot: 6 },
  ]

  const positions = positionsOf(atualizarRanking(baseline, events, 10))

  assert.equal(positions.get(4), 7)
  assert.equal(positions.get(5), 8)
})
