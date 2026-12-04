import assert from "node:assert/strict"
import { test } from "node:test"

import { ADMIN_ACTIONS, actionGroup, cleanReason, diffPositions } from "./admin-log"

// Histórico de ações (spec 2026-12-04-historico-acoes-design.md, R2 e R5).

test("diffPositions: só quem mudou, ordenado pela posição de antes", () => {
  const before = new Map<string, number | null>([
    ["1:10", 18],
    ["1:11", 19],
    ["1:12", 20],
    ["1:13", 1],
  ])
  const after = new Map<string, number | null>([
    ["1:10", null],
    ["1:11", 18],
    ["1:12", 19],
    ["1:13", 1],
  ])
  assert.deepEqual(diffPositions(before, after), [
    { rankingId: 1, userId: 10, from: 18, to: null },
    { rankingId: 1, userId: 11, from: 19, to: 18 },
    { rankingId: 1, userId: 12, from: 20, to: 19 },
  ])
})

test("diffPositions: chave ausente conta como vazio, categorias em ordem", () => {
  assert.deepEqual(diffPositions(new Map([["2:5", 3]]), new Map()), [
    { rankingId: 2, userId: 5, from: 3, to: null },
  ])
  assert.deepEqual(
    diffPositions(new Map([["2:5", 3]]), new Map([["1:7", 4]])),
    [
      { rankingId: 1, userId: 7, from: null, to: 4 },
      { rankingId: 2, userId: 5, from: 3, to: null },
    ]
  )
})

test("cleanReason: limpa as pontas e exige de 5 a 200 caracteres", () => {
  assert.equal(cleanReason("  troca combinada  "), "troca combinada")
  assert.equal(cleanReason("     "), null)
  assert.equal(cleanReason("abc"), null)
  assert.equal(cleanReason("x".repeat(201)), null)
  assert.equal(cleanReason("x".repeat(200)), "x".repeat(200))
  assert.equal(cleanReason(42), null)
  assert.equal(cleanReason(undefined), null)
})

test("actionGroup: cada código tem um grupo", () => {
  assert.equal(actionGroup("license_on"), "players")
  assert.equal(actionGroup("challenge_deleted"), "challenges")
  assert.equal(actionGroup("round_opened"), "ranking")
  assert.equal(actionGroup("settings_changed"), "settings")
  for (const code of ADMIN_ACTIONS) {
    assert.ok(["players", "challenges", "ranking", "settings"].includes(actionGroup(code)), code)
  }
})
