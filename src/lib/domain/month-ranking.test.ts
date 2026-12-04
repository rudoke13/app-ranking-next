import assert from "node:assert/strict"
import { test } from "node:test"

import {
  buildStartOrder,
  calcularRankingDoMes,
  type MonthMember,
  type MonthRankingInput,
} from "./month-ranking"
import type { RankingRoundEvent } from "./ranking-round-processor"

const startOf = (ids: number[]) => ids.map((userId, index) => ({ userId, position: index + 1 }))
const membersOf = (ids: number[], suspended: number[] = []): MonthMember[] =>
  ids.map((userId, index) => ({
    userId,
    membershipId: userId,
    isSuspended: suspended.includes(userId),
    position: index + 1,
  }))
const game = (
  challengerId: number,
  challengedId: number,
  result: RankingRoundEvent["result"],
  challengerSnapshot: number,
  challengedSnapshot: number
): RankingRoundEvent => ({
  challengerId,
  challengedId,
  result,
  isAccess: false,
  challengerSnapshot,
  challengedSnapshot,
})
const run = (input: Partial<MonthRankingInput> & Pick<MonthRankingInput, "start" | "members">) =>
  calcularRankingDoMes({ events: [], penalizedUserIds: [], maxPositionsUp: 10, ...input })

test("quem perde termina abaixo da posição de início", () => {
  // Caso Paulo Ferraz (nov/2026): o 3 perde para o 1 e cai para baixo do 4;
  // depois o 4 perde para o 5. Sem a garantia, o 4 terminaria na 4ª, onde começou.
  const result = run({
    start: startOf([1, 2, 3, 4, 5, 6, 7, 8]),
    members: membersOf([1, 2, 3, 4, 5, 6, 7, 8]),
    events: [game(3, 1, "challenger_loss", 3, 1), game(5, 4, "challenger_win", 5, 4)],
  })
  assert.deepEqual(result.active, [1, 2, 5, 3, 4, 6, 7, 8])
})

test("vencedor não passa quem estava à frente do adversário dele (R4c)", () => {
  // Caso Sergio (Master, nov/2026) reduzido: o 6 desafia o 1 e perde (cai para 11º,
  // passando do lugar do 9); o 8 desafia o 7 e perde; o 12 vence o 9.
  // O 8 começou à frente do 9 e não passou do lugar dele: fica na frente do 12,
  // mesmo terminando acima do início (o 6 caiu para trás dele). O 6 caiu para trás
  // do lugar do 9 e fica atrás do 12. O 8 continua atrás do 7, que o venceu.
  const ids = Array.from({ length: 14 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [
      game(6, 1, "challenger_loss", 6, 1),
      game(8, 7, "challenger_loss", 8, 7),
      game(12, 9, "challenger_win", 12, 9),
    ],
  })
  assert.deepEqual(result.active, [1, 2, 3, 4, 5, 7, 8, 12, 10, 9, 6, 11, 13, 14])
})

test("conflito pela posição disputada: quem perdeu disputa início + distância (item 7.5)", () => {
  // Caso Negrini × Marcelo (Master, nov/2026) reduzido: o 6 desafia o 2 e perde, então
  // disputa o 10º. O 8 perde e cai para trás dele, e por isso ele oscila para cima.
  // O 10 vence o 9 e disputa o 9º. O 9º vem antes do 10º: o 10 fica na frente do 6.
  const ids = Array.from({ length: 12 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [
      game(8, 3, "challenger_loss", 8, 3),
      game(6, 2, "challenger_loss", 6, 2),
      game(10, 9, "challenger_win", 10, 9),
    ],
  })
  assert.deepEqual(result.active, [1, 2, 3, 4, 5, 7, 10, 6, 11, 9, 12, 8])
})

test("R4c não devolve a penalidade de W.O.: quem perdeu 10 continua atrás do vencedor", () => {
  // O 8 começou à frente do 10, fez W.O. duplo com o 7 (cai para 9, limite de queda 9)
  // e leva a penalidade depois dos jogos (9 → 19). O 12 vence o 10: o 8 não volta para a frente do 12, nem pelo
  // limite de queda do W.O. duplo.
  const ids = Array.from({ length: 20 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [game(8, 7, "double_wo", 8, 7), game(12, 10, "challenger_win", 12, 10)],
    penalizedUserIds: [8],
  })
  assert.equal(result.active.indexOf(8) + 1, 19)
  assert.ok(result.active.indexOf(12) < result.active.indexOf(10))
})

test("R4c termina mesmo com jogo gravado fora de ordem ou que o motor pulou", () => {
  // Achado da revisão de 02/12: o 2 "vence" o 6 com posições gravadas 7 x 6 (começou
  // à frente dele) e o 4 "vence" o 10 sem posição gravada (de cima para baixo: o motor
  // pula esse jogo). Antes, o cálculo ficava preso para sempre e travava o app.
  const ids = Array.from({ length: 12 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [
      game(9, 5, "challenger_win", 9, 5),
      game(2, 6, "challenger_win", 7, 6),
      { challengerId: 4, challengedId: 10, result: "challenger_win", isAccess: false },
    ],
  })
  assert.deepEqual([...result.active].sort((a, b) => a - b), ids)
  assert.ok(result.active.indexOf(9) < result.active.indexOf(5))
})

test("R4c não põe quem perdeu na frente de quem o venceu", () => {
  // Achado da revisão de 02/12: o 10 vence o 3, o 12 vence o 5 e o 11 vence o 10.
  // O R4c do 11 traz o 5 para a frente dele; o 12, que venceu o 5, vem junto, na frente.
  const ids = Array.from({ length: 12 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [
      game(10, 3, "challenger_win", 10, 3),
      game(12, 5, "challenger_win", 12, 5),
      game(11, 10, "challenger_win", 11, 10),
    ],
  })
  assert.ok(result.active.indexOf(12) < result.active.indexOf(5), `12 atrás do 5: ${result.active}`)
  assert.ok(result.active.indexOf(11) < result.active.indexOf(10), `11 atrás do 10: ${result.active}`)
  assert.deepEqual(result.active, [1, 2, 3, 4, 12, 5, 6, 7, 11, 8, 10, 9])
})

test("R4c não traz junto o vencedor que levou a penalidade de W.O.", () => {
  // O 9 vence o 1 mas leva a penalidade (−10, vai para o fim). O R4c do 11 traz o 1
  // para a frente; o 9 não vem junto, a penalidade continua valendo.
  const ids = Array.from({ length: 11 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [
      game(9, 1, "challenger_win", 9, 1),
      game(7, 2, "challenger_win", 7, 2),
      game(11, 6, "challenger_win", 11, 6),
    ],
    penalizedUserIds: [9],
  })
  assert.deepEqual(result.active, [1, 7, 2, 3, 4, 5, 11, 6, 8, 10, 9])
})

test("penalidade de W.O. aplicada uma vez só, mesmo repetida na lista", () => {
  const ids = Array.from({ length: 15 }, (_, index) => index + 1)
  const result = run({ start: startOf(ids), members: membersOf(ids), penalizedUserIds: [2, 2] })
  assert.equal(result.active.indexOf(2) + 1, 12)
  assert.deepEqual(result.penalties, [{ userId: 2, before: 2, after: 12 }])
})

test("penalidade vem antes da garantia de queda", () => {
  // 3 perde para o 2 (cai para a 4ª); 1 é penalizado e vai para a 11ª, passando por cima.
  // Depois da penalidade o 3 subiria para a 3ª, onde começou; a garantia o mantém abaixo.
  const ids = Array.from({ length: 12 }, (_, index) => index + 1)
  const result = run({
    start: startOf(ids),
    members: membersOf(ids),
    events: [game(3, 2, "challenger_loss", 3, 2)],
    penalizedUserIds: [1],
  })
  assert.equal(result.active.indexOf(3) + 1, 4)
  assert.equal(result.active.indexOf(1) + 1, 11)
})

test("suspenso no meio da foto: ativos sem buraco e o jogo dele vale para o adversário", () => {
  const result = run({
    start: startOf([1, 2, 3, 4, 5, 6]),
    members: membersOf([1, 2, 3, 4, 5, 6], [2]),
    events: [game(3, 2, "challenger_win", 3, 2)],
  })
  assert.deepEqual(result.active, [1, 3, 4, 5, 6])
  assert.deepEqual(result.suspended, [2])
})

test("quem saiu do ranking some da numeração", () => {
  const result = run({ start: startOf([1, 2, 3, 4]), members: membersOf([1, 2, 4]) })
  assert.deepEqual(result.active, [1, 2, 4])
})

test("quem entrou no mês vai para o fim da partida, em ordem de inscrição, e o jogo dele conta", () => {
  const members: MonthMember[] = [
    ...membersOf([1, 2, 3, 4]),
    { userId: 9, membershipId: 20, isSuspended: false, position: 6 },
    { userId: 8, membershipId: 10, isSuspended: false, position: 5 },
  ]
  const result = run({
    start: startOf([1, 2, 3, 4]),
    members,
    events: [game(9, 4, "challenger_win", 6, 4)],
  })
  assert.deepEqual(result.startOrder, [1, 2, 3, 4, 8, 9])
  assert.deepEqual(result.active, [1, 2, 3, 9, 4, 8])
})

test("sem foto de início: partida = ativos por posição, depois suspensos", () => {
  const members: MonthMember[] = [
    { userId: 1, membershipId: 1, isSuspended: false, position: 1 },
    { userId: 2, membershipId: 2, isSuspended: true, position: 2 },
    { userId: 3, membershipId: 3, isSuspended: false, position: 2 },
    { userId: 4, membershipId: 4, isSuspended: false, position: 3 },
  ]
  assert.deepEqual(buildStartOrder([], members), [1, 3, 4, 2])
  const result = run({ start: [], members })
  assert.deepEqual(result.active, [1, 3, 4])
  assert.deepEqual(result.suspended, [2])
})

test("mesma entrada, mesma saída, e a entrada não é alterada", () => {
  const ids = Array.from({ length: 12 }, (_, index) => index + 1)
  const input: MonthRankingInput = {
    start: startOf(ids).reverse(),
    members: membersOf(ids, [5]),
    events: [game(3, 2, "challenger_loss", 3, 2), game(9, 6, "challenger_win", 9, 6)],
    penalizedUserIds: [7],
    maxPositionsUp: 10,
  }
  const copy = structuredClone(input)
  const first = calcularRankingDoMes(input)
  const second = calcularRankingDoMes(input)
  assert.deepEqual(second, first)
  assert.deepEqual(input, copy)
})

// Revisão final (02/12/2026): violação aparece com nome, não com número.
test("violação mostra o nome dos jogadores", () => {
  const ids = Array.from({ length: 15 }, (_, index) => index + 1)
  const result = calcularRankingDoMes({
    start: startOf(ids),
    members: membersOf(ids),
    events: [game(15, 1, "challenger_loss", 15, 1)],
    penalizedUserIds: [],
    maxPositionsUp: 10,
    names: new Map([[15, "Fulano"], [1, "Ciclano"]]),
  })
  assert.match(result.violations.join(" "), /Fulano x Ciclano/)
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R7): a garantia de
// queda (7.6) não vale para quem voltou e perdeu o desafio de volta; no W.O.
// duplo, ninguém cai pelo jogo (decisão do usuário em 04/12/2026). Caso do fluxo de teste: o 13º voltou desafiando o
// 12º e perdeu; terminava em 14º, passado por quem não jogou.
test("volta da licença: quem voltou e perdeu não cai pela garantia; no W.O. duplo ninguém cai", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8]
  const back = (result: RankingRoundEvent["result"]): RankingRoundEvent => ({
    ...game(6, 5, result, 6, 5),
    isLicenseReturn: true,
  })
  const lost = run({ start: startOf(ids), members: membersOf(ids), events: [back("challenger_loss")] })
  assert.deepEqual(lost.active, [1, 2, 3, 4, 5, 6, 7, 8])
  const doubleWo = run({ start: startOf(ids), members: membersOf(ids), events: [back("double_wo")] })
  assert.deepEqual(doubleWo.active, [1, 2, 3, 4, 5, 6, 7, 8])
  const won = run({ start: startOf(ids), members: membersOf(ids), events: [back("challenger_win")] })
  assert.deepEqual(won.active, [1, 2, 3, 4, 6, 5, 7, 8])
})
