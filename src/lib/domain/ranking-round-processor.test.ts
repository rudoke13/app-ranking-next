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

const eightPlayers = Array.from({ length: 8 }, (_, index) => ({ id: index + 1, pos: index + 1 }))

// Regra (02/12/2026): quem perde não cai mais que o devido; no W.O. duplo,
// no máximo início + 1, mesmo quando vencedores de baixo passam na frente.
test("W.O. duplo termina no máximo 1 abaixo do início, mesmo com vencedor de baixo passando", () => {
  const events: RankingRoundEvent[] = [
    { challengerId: 7, challengedId: 1, result: "challenger_win", isAccess: false, challengerSnapshot: 7, challengedSnapshot: 1, ignoreRules: true },
    { challengerId: 3, challengedId: 2, result: "double_wo", isAccess: false, challengerSnapshot: 3, challengedSnapshot: 2 },
  ]

  const positions = positionsOf(atualizarRanking(eightPlayers, events, 10))

  assert.equal(positions.get(2), 3)
  assert.equal(positions.get(3), 4)
})

// Decisão do usuário (02/12/2026, caso Gisiel x Guilherme Menezes): quem foi
// desafiado e perdeu fica logo atrás de quem venceu; se outro vencedor de
// baixo passa os dois, os dois descem juntos.
test("desafiado que perde fica logo atrás de quem venceu, mesmo descendo mais de 1", () => {
  const events: RankingRoundEvent[] = [
    { challengerId: 7, challengedId: 2, result: "challenger_win", isAccess: false, challengerSnapshot: 7, challengedSnapshot: 2 },
    { challengerId: 8, challengedId: 5, result: "challenger_win", isAccess: false, challengerSnapshot: 8, challengedSnapshot: 5 },
  ]

  const positions = positionsOf(atualizarRanking(eightPlayers, events, 10))

  assert.equal(positions.get(8), 6)
  assert.equal(positions.get(5), 7)
})
