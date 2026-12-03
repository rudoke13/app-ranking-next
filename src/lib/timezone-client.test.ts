import assert from "node:assert/strict"
import { test } from "node:test"

import { formatDayTimeInAppTz } from "./timezone-client"

test("data e hora sem segundos, no fuso de Brasília: 28/11 às 19:30", () => {
  assert.equal(formatDayTimeInAppTz("2026-11-28T22:30:45Z"), "28/11 às 19:30")
  assert.equal(formatDayTimeInAppTz(new Date("2027-02-01T10:00:00Z")), "01/02 às 07:00")
})

test("data inválida ou vazia mostra o texto de reserva", () => {
  assert.equal(formatDayTimeInAppTz(null), "—")
  assert.equal(formatDayTimeInAppTz("não é data", "Sem data"), "Sem data")
})
