import assert from "node:assert/strict"
import { test } from "node:test"

import {
  BLUE_RECORD_FROM,
  blueDecision,
  withoutManualChanges,
  blueStreaks,
  noReachableOpponent,
  type BlueRound,
} from "./blue-point-rule"

// Regra do ponto azul (spec 2026-12-04-blocos-6-7-design.md, Parte A1).

const r = (
  month: string,
  input: { challenged?: number[]; used?: number[]; couldNotUse?: number[]; had?: number[] | null } = {}
): BlueRound => ({
  month,
  challenged: new Set(input.challenged ?? []),
  used: new Set(input.used ?? []),
  couldNotUse: new Set(input.couldNotUse ?? []),
  had: input.had === undefined || input.had === null ? null : new Set(input.had),
})

const pos = (users: number[]) => new Map(users.map((userId, index) => [userId, index + 1]))

test("o registro do ponto azul começa em fevereiro de 2027", () => {
  assert.equal(BLUE_RECORD_FROM, "2027-02")
})

test("desafiado em 2 rodadas seguidas: conta 2", () => {
  const streaks = blueStreaks([r("2026-10", { challenged: [7] }), r("2026-11", { challenged: [7] })], [7], 2)
  assert.deepEqual(streaks.get(7), { count: 2, months: ["2026-10", "2026-11"], lastUnused: null })
})

test("rodada sem desafio zera a contagem", () => {
  const streaks = blueStreaks([r("2026-10", { challenged: [7] }), r("2026-11")], [7], 2)
  assert.deepEqual(streaks.get(7), { count: 0, months: [], lastUnused: null })
})

test("novembro e fevereiro são seguidas: só conta a ordem das rodadas", () => {
  const streaks = blueStreaks([r("2026-11", { challenged: [7] }), r("2027-02", { challenged: [7] })], [7], 2)
  assert.equal(streaks.get(7)?.count, 2)
})

test("sem registro: tinha pela contagem e não usou → recomeça, e o desafio da rodada não conta", () => {
  const streaks = blueStreaks(
    [
      r("2026-09", { challenged: [7] }),
      r("2026-10", { challenged: [7] }),
      r("2026-11", { challenged: [7] }),
    ],
    [7],
    2
  )
  assert.deepEqual(streaks.get(7), { count: 0, months: [], lastUnused: "2026-11" })
})

test("com registro: tinha por qualquer motivo e não usou → recomeça", () => {
  // Sem 2 seguidas antes (ganhou por sem adversário ou do admin), mas o registro diz que tinha.
  const streaks = blueStreaks([r("2026-11", { challenged: [7] }), r("2027-02", { had: [7], challenged: [7] })], [7], 2)
  assert.deepEqual(streaks.get(7), { count: 0, months: [], lastUnused: "2027-02" })
})

test("com registro: quem não tinha não perde a contagem, mesmo com 2 seguidas antes", () => {
  const streaks = blueStreaks(
    [r("2026-10", { challenged: [7] }), r("2026-11", { challenged: [7] }), r("2027-02", { had: [], challenged: [7] })],
    [7],
    2
  )
  assert.deepEqual(streaks.get(7), { count: 3, months: ["2026-10", "2026-11", "2027-02"], lastUnused: null })
})

test("com registro: de licença ou com jogo de volta não conta como não usou", () => {
  const streaks = blueStreaks([r("2027-02", { had: [7], couldNotUse: [7] })], [7], 2)
  assert.deepEqual(streaks.get(7), { count: 0, months: [], lastUnused: null })
})

test("usou: segue contando", () => {
  const streaks = blueStreaks(
    [r("2026-10", { challenged: [7] }), r("2026-11", { challenged: [7] }), r("2027-02", { had: [7], used: [7], challenged: [7] })],
    [7],
    2
  )
  assert.deepEqual(streaks.get(7), { count: 3, months: ["2026-10", "2026-11", "2027-02"], lastUnused: null })
})

test("jogador sem rodada nenhuma: contagem zero", () => {
  assert.deepEqual(blueStreaks([], [7], 2).get(7), { count: 0, months: [], lastUnused: null })
})

test("sem adversário: todos ao alcance ocupados", () => {
  const locked = noReachableOpponent({
    startPositions: pos([1, 2, 3, 4, 5]),
    busy: new Set([1, 2, 3, 4]),
    accessUsers: new Set(),
    accessFrom: null,
    maxUp: 10,
  })
  assert.deepEqual([...locked], [5])
})

test("sem adversário: o 1º e quem jogou nunca", () => {
  const locked = noReachableOpponent({
    startPositions: pos([1, 2, 3]),
    busy: new Set([3]),
    accessUsers: new Set(),
    accessFrom: null,
    maxUp: 10,
  })
  // 1 não tem ninguém acima mas é o 1º; 2 pode desafiar o 1; 3 jogou.
  assert.deepEqual([...locked], [])
})

test("sem adversário: só vale o alcance de 10 acima", () => {
  const players = Array.from({ length: 12 }, (_, index) => index + 1)
  const locked = noReachableOpponent({
    startPositions: pos(players),
    busy: new Set([3, 4, 5, 6, 7, 8, 9, 10, 11]),
    accessUsers: new Set(),
    accessFrom: null,
    maxUp: 10,
  })
  // 12 alcança do 2º ao 11º: o 2º está livre, então não; 1 e 2 têm alguém (2 alcança o 1º).
  assert.deepEqual([...locked], [])
  const lockedBusy2 = noReachableOpponent({
    startPositions: pos(players),
    busy: new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    accessUsers: new Set(),
    accessFrom: null,
    maxUp: 10,
  })
  // Agora o 12º só teria o 1º, que está 11 acima: fora do alcance.
  assert.deepEqual([...lockedBusy2], [12])
})

test("sem adversário: acesso olha da posição limite para baixo", () => {
  const players = Array.from({ length: 31 }, (_, index) => index + 1)
  const busy = new Set(players.filter((userId) => userId !== 30 && userId !== 31))
  const free = noReachableOpponent({
    startPositions: pos(players),
    busy,
    accessUsers: new Set([31]),
    accessFrom: 30,
    maxUp: 10,
  })
  // 31 tem acesso e o 30º está livre.
  assert.equal(free.has(31), false)
  const lockedAccess = noReachableOpponent({
    startPositions: pos(players),
    busy: new Set([...busy, 30]),
    accessUsers: new Set([31]),
    accessFrom: 30,
    maxUp: 10,
  })
  assert.equal(lockedAccess.has(31), true)
})

test("decisão: o 1º da lista final não ganha, nem por sem adversário", () => {
  assert.deepEqual(blueDecision({ finalPosition: 1, consecutive: true, locked: true }), { enabled: false, reason: null })
  assert.deepEqual(blueDecision({ finalPosition: 5, consecutive: false, locked: true }), {
    enabled: true,
    reason: "no_reachable_opponent",
  })
  assert.deepEqual(blueDecision({ finalPosition: 5, consecutive: true, locked: false }), {
    enabled: true,
    reason: "consecutive_challenges",
  })
  assert.deepEqual(blueDecision({ finalPosition: 5, consecutive: false, locked: false }), { enabled: false, reason: null })
  assert.deepEqual(blueDecision({ finalPosition: null, consecutive: true, locked: false }), { enabled: false, reason: null })
})

test("Fechar mantém o ponto azul dado ou tirado à mão depois do Salvar", () => {
  assert.deepEqual(withoutManualChanges([{ userId: 1 }, { userId: 2 }, { userId: 3 }], new Set([2])), [
    { userId: 1 },
    { userId: 3 },
  ])
  assert.deepEqual(withoutManualChanges([{ userId: 1 }], new Set()), [{ userId: 1 }])
})
