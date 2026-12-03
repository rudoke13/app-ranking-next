import assert from "node:assert/strict"
import { test } from "node:test"

import { roundStatusLabel } from "./round-status"

// Revisão de 03/12/2026: em dez/2026 a rodada de fev/2027 já está aberta, e o
// Dashboard dizia "Em andamento" enquanto o Ranking dizia "abre em 01/02".
const round = {
  status: "open",
  bluePointOpensAt: "2027-02-01T10:00:00.000Z", // 01/02 às 07:00 em Brasília
}

test("rodada aberta que ainda não começou mostra quando começa", () => {
  assert.equal(roundStatusLabel(round, new Date("2026-12-03T12:00:00Z").getTime()), "Começa em 01/02")
})

test("rodada aberta que já começou está em andamento", () => {
  assert.equal(roundStatusLabel(round, new Date("2027-02-01T10:00:00Z").getTime()), "Em andamento")
})

test("sem rodada ou rodada fechada", () => {
  assert.equal(roundStatusLabel(null, Date.now()), "Fechada")
  assert.equal(roundStatusLabel({ ...round, status: "closed" }, Date.now()), "Fechada")
})
