import assert from "node:assert/strict"
import { test } from "node:test"

import { roundMonthLabel } from "./round-month-label"

// O mês da rodada chega como 01/03 00:00 UTC; no fuso de Brasília isso é 28/02
// e o Dashboard mostrava "fevereiro" para a rodada de março.
test("rodada de março aparece como março", () => {
  assert.equal(roundMonthLabel("2027-03-01T00:00:00.000Z"), "março de 2027")
  assert.equal(roundMonthLabel("2027-02-01T00:00:00.000Z"), "fevereiro de 2027")
})

test("valor inválido mostra o texto de reserva", () => {
  assert.equal(roundMonthLabel("", "Rodada"), "Rodada")
})
