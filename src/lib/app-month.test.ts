import assert from "node:assert/strict"
import { test } from "node:test"

import { appMonthOf, appMonthRange, appMonthStart, appWallTime } from "./app-month"

// Decisão do usuário (03/12/2026): o mês vira à meia-noite de Brasília, não à
// meia-noite de Londres (21h de Brasília). Vale para qualquer fuso do servidor.
test("jogo às 21h30 de Brasília do último dia conta no próprio mês", () => {
  // 31/03/2027 21:30 em Brasília = 01/04/2027 00:30 UTC.
  assert.equal(appMonthOf(new Date("2027-04-01T00:30:00Z")), "2027-03")
  // 01/04/2027 00:00 em Brasília = 03:00 UTC: já é abril.
  assert.equal(appMonthOf(new Date("2027-04-01T03:00:00Z")), "2027-04")
  assert.equal(appMonthOf(new Date("2027-04-01T02:59:59Z")), "2027-03")
})

test("início do mês é a meia-noite de Brasília do dia 1", () => {
  assert.equal(appMonthStart("2027-02").toISOString(), "2027-02-01T03:00:00.000Z")
  assert.equal(appMonthStart("2026-12").toISOString(), "2026-12-01T03:00:00.000Z")
})

test("intervalo do mês: do dia 1 à meia-noite até o dia 1 seguinte (virada do ano)", () => {
  const range = appMonthRange("2026-12")
  assert.equal(range.start.toISOString(), "2026-12-01T03:00:00.000Z")
  assert.equal(range.end.toISOString(), "2027-01-01T03:00:00.000Z")
})

test("hora de Brasília vira o instante certo (janelas da rodada)", () => {
  assert.equal(appWallTime(2027, 2, 1, 7, 0).toISOString(), "2027-02-01T10:00:00.000Z")
  assert.equal(appWallTime(2027, 2, 28, 23, 59).toISOString(), "2027-03-01T02:59:00.000Z")
})

test("mês inválido: data inválida", () => {
  assert.ok(Number.isNaN(appMonthStart("2027-13").getTime()))
  assert.equal(appMonthOf(new Date(Number.NaN)), "")
})
