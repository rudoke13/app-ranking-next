import assert from "node:assert/strict"
import { test } from "node:test"

import { isCurrentOrPending } from "./my-challenges"

// "Meus desafios" no Dashboard: só os do mês da rodada atual e os que ainda
// estão sem resultado (item 3 das telas, aprovado em 03/12/2026).
test("desafio do mês da rodada entra", () => {
  assert.equal(isCurrentOrPending({ status: "completed", scheduledFor: "2027-02-10T22:00:00.000Z" }, "2027-02"), true)
  assert.equal(isCurrentOrPending({ status: "scheduled", scheduledFor: "2027-02-10T22:00:00.000Z" }, "2027-02"), true)
})

test("de mês antigo, concluído, sai", () => {
  assert.equal(isCurrentOrPending({ status: "completed", scheduledFor: "2026-11-20T22:00:00.000Z" }, "2027-02"), false)
})

test("de mês antigo, sem resultado, entra", () => {
  assert.equal(isCurrentOrPending({ status: "scheduled", scheduledFor: "2026-11-20T22:00:00.000Z" }, "2027-02"), true)
  assert.equal(isCurrentOrPending({ status: "accepted", scheduledFor: "2026-11-20T22:00:00.000Z" }, "2027-02"), true)
})

test("cancelado sai", () => {
  assert.equal(isCurrentOrPending({ status: "cancelled", scheduledFor: "2027-02-10T22:00:00.000Z" }, "2027-02"), false)
})

test("recusado (estado antigo, o regulamento não tem recusa) de mês antigo sai", () => {
  assert.equal(isCurrentOrPending({ status: "declined", scheduledFor: "2026-11-20T22:00:00.000Z" }, "2027-02"), false)
})

test("sem rodada: só os sem resultado", () => {
  assert.equal(isCurrentOrPending({ status: "completed", scheduledFor: "2026-11-20T22:00:00.000Z" }, null), false)
  assert.equal(isCurrentOrPending({ status: "scheduled", scheduledFor: "2026-11-20T22:00:00.000Z" }, null), true)
})
