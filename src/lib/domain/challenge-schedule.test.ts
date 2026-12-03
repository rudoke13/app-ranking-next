import assert from "node:assert/strict"
import { test } from "node:test"

import { isDateToBeAgreed, scheduledDateLabel } from "./challenge-schedule"

// Item 1.3 do prompt de ajustes (decisão do usuário em 03/12/2026): o desafio
// criado sem data fica com a data do jogo igual à hora da criação. A tela mostra
// "A combinar" até o jogador agendar. O desafio conta no mês em que foi criado.
const created = new Date("2026-12-03T12:12:30Z")

test("data do jogo igual à hora da criação: a combinar", () => {
  assert.equal(isDateToBeAgreed({ createdAt: created, scheduledFor: created }), true)
  // o pedido leva alguns segundos entre o clique e a gravação
  assert.equal(
    isDateToBeAgreed({ createdAt: created, scheduledFor: new Date("2026-12-03T12:12:00Z") }),
    true
  )
})

test("jogador agendou outra data: mostra a data", () => {
  assert.equal(
    isDateToBeAgreed({ createdAt: created, scheduledFor: new Date("2026-12-05T21:00:00Z") }),
    false
  )
  assert.equal(
    isDateToBeAgreed({ createdAt: created, scheduledFor: new Date("2026-12-03T12:14:00Z") }),
    false
  )
})

test("sem hora de criação: mostra a data, como antes", () => {
  assert.equal(isDateToBeAgreed({ createdAt: null, scheduledFor: created }), false)
})

test("texto da data: pendente a combinar mostra 'A combinar'", () => {
  assert.equal(scheduledDateLabel({ status: "scheduled", dateToBeAgreed: true, formatted: "03/12 às 09:12" }), "A combinar")
  assert.equal(scheduledDateLabel({ status: "accepted", dateToBeAgreed: true, formatted: "03/12 às 09:12" }), "A combinar")
})

test("texto da data: jogo agendado mostra a data", () => {
  assert.equal(scheduledDateLabel({ status: "scheduled", dateToBeAgreed: false, formatted: "05/12 às 18:00" }), "05/12 às 18:00")
  assert.equal(scheduledDateLabel({ status: "completed", formatted: "05/12 às 18:00" }), "05/12 às 18:00")
})

test("texto da data: jogo já concluído ou cancelado sem data agendada não mostra a hora da criação", () => {
  assert.equal(scheduledDateLabel({ status: "completed", dateToBeAgreed: true, formatted: "03/12 às 09:12" }), null)
  assert.equal(scheduledDateLabel({ status: "cancelled", dateToBeAgreed: true, formatted: "03/12 às 09:12" }), null)
})
