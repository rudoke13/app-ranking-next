import assert from "node:assert/strict"
import { test } from "node:test"

import { newRoundDefaultWindows, rolloverDefaultWindows, scheduleFormDefaults } from "./round-defaults"

// As janelas padrão de uma rodada nova seguem o horário de Brasília (03/12/2026).
// Antes eram montadas no relógio do servidor (UTC): 07:00 virava 04:00 em Brasília.
const iso = (windows: Record<string, Date>) =>
  Object.fromEntries(Object.entries(windows).map(([key, value]) => [key, value.toISOString()]))

test("rodada criada pelo admin: dia 1 às 07:00, livres às 09:00, prazo no último dia às 23:59", () => {
  assert.deepEqual(iso(newRoundDefaultWindows("2027-02")), {
    roundOpensAt: "2027-02-01T03:00:00.000Z",
    blueStart: "2027-02-01T10:00:00.000Z",
    blueEnd: "2027-02-02T02:59:00.000Z",
    openStart: "2027-02-01T12:00:00.000Z",
    openEnd: "2027-03-01T02:59:00.000Z",
    deadline: "2027-03-01T02:59:00.000Z",
  })
})

test("rodada aberta pelo Fechar mês sem rodada anterior: mesmos horários de antes, em Brasília", () => {
  assert.deepEqual(iso(rolloverDefaultWindows("2027-03")), {
    blueStart: "2027-03-01T10:00:00.000Z",
    blueEnd: "2027-03-02T02:59:00.000Z",
    openStart: "2027-03-02T10:00:00.000Z",
    openEnd: "2027-03-04T02:59:00.000Z",
    deadline: "2027-03-02T02:59:00.000Z",
  })
})

test("sugestão da tela Programar datas: 1º e 2º dia útil, em Brasília", () => {
  // Fevereiro de 2027 começa numa segunda-feira.
  assert.deepEqual(iso(scheduleFormDefaults("2027-02")), {
    roundOpen: "2027-02-01T10:00:00.000Z",
    roundClose: "2027-03-01T02:59:00.000Z",
    blueOpen: "2027-02-01T10:00:00.000Z",
    blueClose: "2027-02-02T02:59:00.000Z",
    openStart: "2027-02-02T10:00:00.000Z",
    openEnd: "2027-02-03T02:59:00.000Z",
  })
  // Maio de 2027 começa num sábado: o 1º dia útil é 03/05.
  const may = scheduleFormDefaults("2027-05")
  assert.equal(may.blueOpen.toISOString(), "2027-05-03T10:00:00.000Z")
  assert.equal(may.openStart.toISOString(), "2027-05-04T10:00:00.000Z")
})
