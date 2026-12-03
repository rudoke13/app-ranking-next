import assert from "node:assert/strict"
import { test } from "node:test"

import { dashboardMonthRange, openRoundQuery } from "./dashboard-round"

// O Dashboard usava a rodada do mês do calendário: em dez/2026, com a rodada de
// fev/2027 aberta, mostrava "Rodada / Fechada" sem datas. Agora usa a rodada
// aberta, como as telas Ranking e Desafios.
test("a rodada aberta é procurada sem olhar o mês do calendário", () => {
  assert.deepEqual(openRoundQuery(3), {
    where: { status: "open", ranking_id: 3 },
    orderBy: [{ reference_month: "desc" }, { id: "desc" }],
  })
  assert.deepEqual(openRoundQuery(null).where, { status: "open", ranking_id: null })
})

test("com a rodada de fev/2027 aberta, em dezembro, os números são de fevereiro", () => {
  const range = dashboardMonthRange(new Date("2027-02-01T00:00:00Z"), new Date("2026-12-03T12:00:00Z"))
  // Limites à meia-noite de Brasília (03/12/2026).
  assert.equal(range.start.toISOString(), "2027-02-01T03:00:00.000Z")
  assert.equal(range.end.toISOString(), "2027-03-01T03:00:00.000Z")
})

test("sem rodada aberta, o mês do calendário", () => {
  const range = dashboardMonthRange(null, new Date("2026-12-03T12:00:00Z"))
  assert.equal(range.start.toISOString(), "2026-12-01T03:00:00.000Z")
  assert.equal(range.end.toISOString(), "2027-01-01T03:00:00.000Z")
})

test("sem rodada aberta, às 22h de Brasília do último dia ainda é o mês que acaba", () => {
  const range = dashboardMonthRange(null, new Date("2026-12-01T01:00:00Z"))
  assert.equal(range.start.toISOString(), "2026-11-01T03:00:00.000Z")
})
