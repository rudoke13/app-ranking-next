import assert from "node:assert/strict"
import { test } from "node:test"

import { explainPositionChange, type MonthGame } from "./position-change"

// Item 4 (aprovado em 03/12/2026): a mudança de posição do mês é explicada por
// quem cruzou o jogador (começou abaixo e terminou acima, ou o contrário), com o
// motivo tirado do jogo de cada um no mês.
const ids = (n: number) => new Map(Array.from({ length: n }, (_, i) => [i + 1, i + 1]))
const positions = (entries: Record<number, number>) =>
  new Map(Object.entries(entries).map(([userId, position]) => [Number(userId), position]))
const game = (
  challengerId: number,
  challengedId: number,
  result: MonthGame["result"],
  challengerWalkover = false,
  challengedWalkover = false
): MonthGame => ({ challengerId, challengedId, result, challengerWalkover, challengedWalkover })

test("não jogou e caiu 2: lista quem passou à frente e quem venceu", () => {
  const change = explainPositionChange({
    userId: 4,
    start: ids(8),
    end: positions({ 1: 1, 7: 2, 2: 3, 8: 4, 3: 5, 4: 6, 5: 7, 6: 8 }),
    games: [game(7, 2, "challenger_win"), game(8, 3, "challenger_win")],
  })
  assert.ok(change)
  assert.equal(change.startPosition, 4)
  assert.equal(change.endPosition, 6)
  assert.deepEqual(change.ownGames, [])
  assert.deepEqual(change.passedAhead, [
    { userId: 7, startPosition: 7, reason: { kind: "won", opponentId: 2, opponentStart: 2 } },
    { userId: 8, startPosition: 8, reason: { kind: "won", opponentId: 3, opponentStart: 3 } },
  ])
  assert.deepEqual(change.fellBehind, [])
})

test("quem venceu não lista quem passou; lista quem caiu por conta própria", () => {
  const change = explainPositionChange({
    userId: 6,
    start: ids(8),
    end: positions({ 1: 1, 6: 2, 3: 3, 2: 4, 4: 5, 5: 6, 7: 7, 8: 8 }),
    games: [game(6, 3, "challenger_win"), game(2, 1, "challenger_loss")],
  })
  assert.ok(change)
  assert.deepEqual(change.ownGames, [
    { role: "challenger", opponentId: 3, opponentStart: 3, outcome: "won", retired: false, access: null, licenseReturn: false },
  ])
  assert.deepEqual(change.fellBehind, [
    { userId: 2, startPosition: 2, reason: { kind: "lost_challenge", opponentId: 1 } },
  ])
  assert.deepEqual(change.passedAhead, [])
})

test("desafiado que perdeu e caiu para trás aparece como lost_defense", () => {
  const change = explainPositionChange({
    userId: 2,
    start: ids(4),
    end: positions({ 4: 1, 2: 2, 1: 3, 3: 4 }),
    games: [game(4, 1, "challenger_win")],
  })
  assert.ok(change)
  assert.deepEqual(change.fellBehind, [
    { userId: 1, startPosition: 1, reason: { kind: "lost_defense", opponentId: 4 } },
  ])
  assert.deepEqual(change.passedAhead, [
    { userId: 4, startPosition: 4, reason: { kind: "won", opponentId: 1, opponentStart: 1 } },
  ])
})

test("W.O. duplo e W.O. de um lado", () => {
  const input = {
    start: ids(6),
    end: positions({ 2: 1, 1: 2, 6: 3, 4: 4, 3: 5, 5: 6 }),
    games: [game(3, 1, "double_wo", true, true), game(6, 4, "challenger_win", false, true)],
  }
  const two = explainPositionChange({ ...input, userId: 2 })
  assert.deepEqual(two?.fellBehind, [
    { userId: 1, startPosition: 1, reason: { kind: "double_walkover", opponentId: 3 } },
  ])

  const four = explainPositionChange({ ...input, userId: 4 })
  assert.deepEqual(four?.ownGames, [
    { role: "challenged", opponentId: 6, opponentStart: 6, outcome: "walkover_given", retired: false, access: false, licenseReturn: false },
  ])
  assert.deepEqual(four?.fellBehind, [
    { userId: 3, startPosition: 3, reason: { kind: "double_walkover", opponentId: 1 } },
  ])
  assert.deepEqual(four?.passedAhead, [])

  const five = explainPositionChange({ ...input, userId: 5 })
  assert.deepEqual(five?.passedAhead, [
    { userId: 6, startPosition: 6, reason: { kind: "won", opponentId: 4, opponentStart: 4 } },
  ])
  assert.deepEqual(five?.fellBehind, [])
})

test("entrou, saiu e mudança sem jogo", () => {
  const start = positions({ 1: 1, 2: 2, 3: 3 })
  const end = positions({ 9: 1, 2: 2, 3: 3, 1: 4 })
  const three = explainPositionChange({ userId: 3, start, end, games: [] })
  assert.deepEqual(three?.passedAhead, [
    { userId: 9, startPosition: null, reason: { kind: "entered" } },
  ])
  assert.deepEqual(three?.fellBehind, [
    { userId: 1, startPosition: 1, reason: { kind: "other" } },
  ])

  const left = explainPositionChange({ userId: 3, start, end: positions({ 2: 1, 3: 2 }), games: [] })
  assert.deepEqual(left?.fellBehind, [{ userId: 1, startPosition: 1, reason: { kind: "left" } }])

  const entered = explainPositionChange({ userId: 9, start, end, games: [] })
  assert.equal(entered?.startPosition, null)
  assert.equal(entered?.endPosition, 1)
  assert.deepEqual(entered?.passedAhead, [])
  assert.deepEqual(entered?.fellBehind, [])
})

test("sem posição de início no mês, ou jogador fora do fim: null", () => {
  assert.equal(
    explainPositionChange({ userId: 1, start: new Map(), end: ids(3), games: [] }),
    null
  )
  assert.equal(
    explainPositionChange({ userId: 4, start: ids(3), end: ids(3), games: [] }),
    null
  )
})

test("entrou em licença: mudou sem jogo e não culpa quem passou", () => {
  // O 2 foi para o fim (licença) e o 7 venceu o 5. Para o 2, ninguém da lista
  // explica a queda. Para o 6, que não se mexeu, o 2 é quem caiu para trás sem jogo.
  const input = {
    start: ids(8),
    end: positions({ 1: 1, 3: 2, 4: 3, 7: 4, 5: 5, 6: 6, 8: 7, 2: 8 }),
    games: [game(7, 5, "challenger_win")],
  }
  const two = explainPositionChange({ ...input, userId: 2 })
  assert.equal(two?.movedWithoutGame, true)
  assert.deepEqual(two?.passedAhead, [])
  assert.deepEqual(two?.fellBehind, [])

  const six = explainPositionChange({ ...input, userId: 6 })
  assert.equal(six?.movedWithoutGame, false)
  assert.deepEqual(six?.passedAhead, [
    { userId: 7, startPosition: 7, reason: { kind: "won", opponentId: 5, opponentStart: 5 } },
  ])
  assert.deepEqual(six?.fellBehind, [{ userId: 2, startPosition: 2, reason: { kind: "other" } }])
})

test("dois acima entraram em licença: quem subiu sem jogo lista os dois", () => {
  const change = explainPositionChange({
    userId: 4,
    start: ids(6),
    end: positions({ 3: 1, 4: 2, 5: 3, 6: 4, 1: 5, 2: 6 }),
    games: [],
  })
  assert.equal(change?.movedWithoutGame, false)
  assert.deepEqual(change?.fellBehind, [
    { userId: 1, startPosition: 1, reason: { kind: "other" } },
    { userId: 2, startPosition: 2, reason: { kind: "other" } },
  ])
})

test("vencedor não lista quem passou ao vencer, mesmo que tenha perdido o próprio jogo", () => {
  // O 7 venceu o 3. O 5, entre os dois, também perdeu o jogo dele: foi passado
  // pela vitória do 7 e fica de fora. O 2, acima do 3, perdeu e caiu para trás do
  // 7 (por isso o 7 subiu mais): entra.
  const change = explainPositionChange({
    userId: 7,
    start: ids(8),
    end: positions({ 1: 1, 7: 2, 2: 3, 3: 4, 4: 5, 6: 6, 5: 7, 8: 8 }),
    games: [
      game(7, 3, "challenger_win"),
      game(5, 4, "challenger_loss"),
      game(2, 1, "challenger_loss"),
    ],
  })
  assert.deepEqual(change?.fellBehind, [
    { userId: 2, startPosition: 2, reason: { kind: "lost_challenge", opponentId: 1 } },
  ])
})

// Item 2.4: a desistência aparece no texto do jogo de quem desistiu.
test("desistência: só quem desistiu fica com retired", () => {
  const games: MonthGame[] = [
    { ...game(3, 2, "challenger_loss"), challengerRetired: true, challengedRetired: false },
  ]
  const challenger = explainPositionChange({ userId: 3, start: ids(4), end: positions({ 1: 1, 2: 2, 4: 3, 3: 4 }), games })
  const challenged = explainPositionChange({ userId: 2, start: ids(4), end: positions({ 1: 1, 2: 2, 4: 3, 3: 4 }), games })
  assert.equal(challenger?.ownGames[0].retired, true)
  assert.equal(challenged?.ownGames[0].retired, false)
})

test("desafio de acesso: a marca gravada no desafio vai para o jogo do desafiante", () => {
  const input = { start: ids(6), end: positions({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }) }
  const access = { ...game(6, 2, "challenger_loss"), access: true }
  assert.equal(explainPositionChange({ ...input, userId: 6, games: [access] })?.ownGames[0].access, true)
  // o desafiado não estava em desafio de acesso
  assert.equal(explainPositionChange({ ...input, userId: 2, games: [access] })?.ownGames[0].access, false)
  // marca gravada como desafio normal
  assert.equal(
    explainPositionChange({ ...input, userId: 6, games: [{ ...access, access: false }] })?.ownGames[0].access,
    false
  )
  // desafio antigo, sem a marca
  assert.equal(explainPositionChange({ ...input, userId: 6, games: [game(6, 2, "challenger_loss")] })?.ownGames[0].access, null)
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R7): a marca do
// jogo de volta vai para os dois jogadores (o W.O. duplo não derruba nenhum).
test("volta da licença: a marca vai para o jogo dos dois jogadores", () => {
  const input = { start: ids(6), end: positions({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }) }
  const back = { ...game(6, 5, "challenger_loss"), licenseReturn: true }
  assert.equal(explainPositionChange({ ...input, userId: 6, games: [back] })?.ownGames[0].licenseReturn, true)
  assert.equal(explainPositionChange({ ...input, userId: 5, games: [back] })?.ownGames[0].licenseReturn, true)
  assert.equal(explainPositionChange({ ...input, userId: 6, games: [game(6, 5, "challenger_loss")] })?.ownGames[0].licenseReturn, false)
})

// B4 (spec 2026-12-04-blocos-6-7): a derrota no jogo de volta da licença (e o
// W.O. duplo nele) não faz ninguém cair, então não explica quem ficou atrás.
test("derrota de quem voltou da licença não aparece como motivo de queda", () => {
  const back = { ...game(3, 2, "challenger_loss"), licenseReturn: true }
  const change = explainPositionChange({
    userId: 4,
    start: ids(6),
    end: positions({ 1: 1, 2: 2, 4: 3, 5: 4, 3: 5, 6: 6 }),
    games: [back],
  })
  assert.ok(change)
  assert.deepEqual(change.fellBehind, [{ userId: 3, startPosition: 3, reason: { kind: "other" } }])
  const own = explainPositionChange({
    userId: 3,
    start: ids(6),
    end: positions({ 1: 1, 2: 2, 4: 3, 5: 4, 3: 5, 6: 6 }),
    games: [back],
  })
  assert.ok(own)
  assert.deepEqual(
    own.passedAhead.map((item) => [item.userId, item.reason.kind]),
    [[4, "other"], [5, "other"]]
  )
})

test("W.O. duplo no jogo de volta não aparece como motivo de queda", () => {
  const back = { ...game(3, 2, "double_wo", true, true), licenseReturn: true }
  const change = explainPositionChange({
    userId: 4,
    start: ids(6),
    end: positions({ 1: 1, 3: 2, 4: 3, 2: 4, 5: 5, 6: 6 }),
    games: [back],
  })
  assert.ok(change)
  assert.deepEqual(change.fellBehind, [{ userId: 2, startPosition: 2, reason: { kind: "other" } }])
})
