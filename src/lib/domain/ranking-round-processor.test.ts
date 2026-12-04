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

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R7): o jogador 6
// voltou da licença desafiando o 5, que estava na posição de onde ele saiu.
const returnGame = (result: RankingRoundEvent["result"]): RankingRoundEvent => ({
  challengerId: 6,
  challengedId: 5,
  result,
  isAccess: false,
  isLicenseReturn: true,
  challengerSnapshot: 6,
  challengedSnapshot: 5,
})

test("volta da licença: quem volta e perde não cai pelo jogo", () => {
  const positions = positionsOf(atualizarRanking(eightPlayers, [returnGame("challenger_loss")], 10))
  assert.equal(positions.get(6), 6)
  assert.equal(positions.get(5), 5)
})

test("volta da licença: depois da derrota, oscila como quem não jogou", () => {
  // O 4 desafia o 1, perde e cai para 7º: quem estava abaixo dele sobe 1.
  const other: RankingRoundEvent = {
    challengerId: 4,
    challengedId: 1,
    result: "challenger_loss",
    isAccess: false,
    challengerSnapshot: 4,
    challengedSnapshot: 1,
  }
  const withGame = positionsOf(atualizarRanking(eightPlayers, [other, returnGame("challenger_loss")], 10))
  const withoutGame = positionsOf(atualizarRanking(eightPlayers, [other], 10))
  assert.equal(withoutGame.get(6), 5)
  assert.equal(withGame.get(6), withoutGame.get(6))
  assert.equal(withGame.get(5), withoutGame.get(5))
})

// Decisão do usuário em 04/12/2026 (revisão final): no W.O. duplo do jogo de
// volta ninguém cai pelo jogo; senão quem volta ganhava o lugar sem jogar.
test("volta da licença: W.O. duplo — ninguém cai pelo jogo", () => {
  const result = atualizarRanking(eightPlayers, [returnGame("double_wo")], 10)
  const positions = positionsOf(result)
  assert.equal(positions.get(5), 5)
  assert.equal(positions.get(6), 6)
  assert.ok(result.logExplicativo.some((line) => line.includes("ninguém cai pelo jogo")))
})

test("volta da licença: vitória como qualquer vitória", () => {
  const positions = positionsOf(atualizarRanking(eightPlayers, [returnGame("challenger_win")], 10))
  assert.equal(positions.get(6), 5)
  assert.equal(positions.get(5), 6)
})
