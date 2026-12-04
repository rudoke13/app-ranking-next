import assert from "node:assert/strict"
import { test } from "node:test"

import { isCurrentOrPending } from "./my-challenges"

// "Meus desafios" no Dashboard: só os do mês da rodada atual e os que ainda
// estão sem resultado (item 3 das telas, aprovado em 03/12/2026).
test("desafio do mês da rodada entra", () => {
  assert.equal(isCurrentOrPending({ status: "completed", roundMonth: "2027-02" }, "2027-02"), true)
  assert.equal(isCurrentOrPending({ status: "scheduled", roundMonth: "2027-02" }, "2027-02"), true)
})

test("de mês antigo, concluído, sai", () => {
  assert.equal(isCurrentOrPending({ status: "completed", roundMonth: "2026-11" }, "2027-02"), false)
})

test("de mês antigo, sem resultado, entra", () => {
  assert.equal(isCurrentOrPending({ status: "scheduled", roundMonth: "2026-11" }, "2027-02"), true)
  assert.equal(isCurrentOrPending({ status: "accepted", roundMonth: "2026-11" }, "2027-02"), true)
})

test("cancelado sai", () => {
  assert.equal(isCurrentOrPending({ status: "cancelled", roundMonth: "2027-02" }, "2027-02"), false)
})

test("recusado (estado antigo, o regulamento não tem recusa) de mês antigo sai", () => {
  assert.equal(isCurrentOrPending({ status: "declined", roundMonth: "2026-11" }, "2027-02"), false)
})

test("sem rodada: só os sem resultado", () => {
  assert.equal(isCurrentOrPending({ status: "completed", roundMonth: "2026-11" }, null), false)
  assert.equal(isCurrentOrPending({ status: "scheduled", roundMonth: "2026-11" }, null), true)
})

// Rodadas independentes (spec 2026-12-04): o jogo é da rodada em que foi
// criado, não do mês da data marcada.
test("jogo de 29/01 da rodada de fevereiro é da rodada de fevereiro", () => {
  assert.equal(isCurrentOrPending({ status: "completed", roundMonth: "2027-02" }, "2027-02"), true)
  assert.equal(isCurrentOrPending({ status: "completed", roundMonth: "2027-02" }, "2027-01"), false)
})

test("jogo concluído sem rodada não é da rodada atual", () => {
  assert.equal(isCurrentOrPending({ status: "completed", roundMonth: null }, "2027-02"), false)
})
