import assert from "node:assert/strict"
import { test } from "node:test"

import { lastMonthChangeLabel } from "./position-change-label"

// Item 4: o quadro "Sua posição" do Dashboard mostra a variação do último mês salvo.
test("caiu: vermelho e com 'Ver por quê'", () => {
  assert.deepEqual(
    lastMonthChangeLabel({ month: "2026-11", startPosition: 15, endPosition: 17 }),
    { text: "caiu 2 em novembro", tone: "danger", canExplain: true }
  )
})

test("subiu: verde e com 'Ver por quê'", () => {
  assert.deepEqual(
    lastMonthChangeLabel({ month: "2026-10", startPosition: 20, endPosition: 17 }),
    { text: "subiu 3 em outubro", tone: "success", canExplain: true }
  )
})

test("manteve ou entrou: neutro e sem explicação", () => {
  assert.deepEqual(
    lastMonthChangeLabel({ month: "2026-11", startPosition: 15, endPosition: 15 }),
    { text: "manteve a posição em novembro", tone: "neutral", canExplain: false }
  )
  assert.deepEqual(
    lastMonthChangeLabel({ month: "2026-11", startPosition: null, endPosition: 40 }),
    { text: "entrou no ranking em novembro", tone: "neutral", canExplain: false }
  )
})

test("sem mês salvo ou fora dele: nada", () => {
  assert.equal(lastMonthChangeLabel(null), null)
})
