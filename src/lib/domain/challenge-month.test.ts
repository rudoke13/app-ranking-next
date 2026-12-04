import assert from "node:assert/strict"
import { test } from "node:test"

import {
  resultButtonsForViewer,
  savedMonthKey,
  challengeRoundMonth,
  challengesInPeriod,
  rescheduleBlockReason,
  savedMonthAdminBlockReason,
  savedMonthBlockReason,
} from "./challenge-month"
import { monthStartFrom } from "./ranking"
import { resolveChallengeMonthValue } from "./walkover-penalty"

// Rodadas independentes (spec 2026-12-04, R2): o jogo pertence à rodada que
// estava aberta quando foi criado (challenges.round_id). O mês do jogo é o mês
// dessa rodada; a data marcada e a data do resultado não decidem o mês.

const november = { reference_month: new Date("2026-11-01T00:00:00Z") }

test("o mês do jogo é o da rodada dele", () => {
  assert.equal(
    challengeRoundMonth({ rounds: { reference_month: new Date("2027-02-01T00:00:00Z") } })?.toISOString(),
    "2027-02-01T00:00:00.000Z"
  )
  // Jogo sem rodada (antigo, não ligado) não tem mês: não conta.
  assert.equal(challengeRoundMonth({ rounds: null }), null)
})

test("o período do mês filtra pela rodada do jogo", () => {
  // Recebe o mês como data (dia 1, meia-noite UTC), igual a round_month.
  const start = new Date("2026-11-01T00:00:00Z")
  const end = new Date("2026-12-01T00:00:00Z")
  assert.deepEqual(challengesInPeriod(start, end), {
    rounds: { reference_month: { gte: start, lt: end } },
  })
  // Dia 1 à meia-noite de Brasília (03:00 UTC) vale o mesmo mês.
  assert.deepEqual(
    challengesInPeriod(new Date("2026-11-01T03:00:00Z"), new Date("2026-12-01T03:00:00Z")),
    { rounds: { reference_month: { gte: start, lt: end } } }
  )
})

test("jogo marcado às 22h de Brasília do último dia conta na rodada dele", () => {
  // 30/11 22:00 em Brasília = 01/12 01:00 UTC.
  const lateNight = { rounds: november }
  assert.equal(resolveChallengeMonthValue(lateNight), "2026-11")
  assert.equal(resolveChallengeMonthValue({ rounds: null }), "")
  // O mês do calendário continua virando à meia-noite de Brasília.
  assert.equal(monthStartFrom(new Date("2026-12-01T01:00:00Z")).toISOString(), "2026-11-01T00:00:00.000Z")
  assert.equal(monthStartFrom(new Date("2026-12-01T03:00:00Z")).toISOString(), "2026-12-01T00:00:00.000Z")
})

test("jogo da rodada de fevereiro marcado em 29/01 é de fevereiro", () => {
  // Rodada de fevereiro aberta de 28/01 a 28/02 (exemplo do usuário).
  assert.equal(
    resolveChallengeMonthValue({ rounds: { reference_month: new Date("2027-02-01T00:00:00Z") } }),
    "2027-02"
  )
})

// Rodada de fevereiro/2027 do exemplo: abre 28/01 07:00, encerra 28/02 23:59 (Brasília).
const roundOpensAt = new Date("2027-01-28T10:00:00Z")
const roundClosesAt = new Date("2027-03-01T02:59:00Z")

test("jogador remarca dentro do período da rodada", () => {
  for (const when of ["2027-01-28T10:00:00Z", "2027-01-29T22:00:00Z", "2027-03-01T02:59:00Z"]) {
    assert.equal(
      rescheduleBlockReason({ newScheduledFor: new Date(when), roundOpensAt, roundClosesAt }),
      null,
      when
    )
  }
})

test("jogador não remarca para antes do início da rodada", () => {
  assert.equal(
    rescheduleBlockReason({ newScheduledFor: new Date("2027-01-28T09:59:00Z"), roundOpensAt, roundClosesAt }),
    "A nova data fica antes do início da rodada. Se precisar, fale com o admin."
  )
})

test("jogador não remarca para depois do encerramento da rodada", () => {
  assert.equal(
    rescheduleBlockReason({ newScheduledFor: new Date("2027-03-01T03:00:00Z"), roundOpensAt, roundClosesAt }),
    "A nova data passa do encerramento da rodada. Se precisar, fale com o admin."
  )
})

test("rodada sem data de abertura ou de encerramento não trava aquele lado", () => {
  assert.equal(
    rescheduleBlockReason({ newScheduledFor: new Date("2026-01-01T00:00:00Z"), roundOpensAt: null, roundClosesAt }),
    null
  )
  assert.equal(
    rescheduleBlockReason({ newScheduledFor: new Date("2028-01-01T00:00:00Z"), roundOpensAt, roundClosesAt: null }),
    null
  )
})

// Trava (confirmada em 02/12/2026): depois que o admin salva o ranking do mês,
// o jogador não mexe mais nos desafios daquele mês; o admin pode.
test("jogador não mexe em desafio de mês já salvo pelo admin", () => {
  assert.match(savedMonthBlockReason({ isAdmin: false, monthSaved: true }) ?? "", /admin/)
})

test("admin mexe em desafio de mês já salvo", () => {
  assert.equal(savedMonthBlockReason({ isAdmin: true, monthSaved: true }), null)
})

test("jogador mexe normalmente em mês ainda não salvo", () => {
  assert.equal(savedMonthBlockReason({ isAdmin: false, monthSaved: false }), null)
})

// Com o mês salvo, o admin não apaga nem tira do mês um desafio: o Fechar mês
// não teria como perceber. Precisa Restaurar antes.
test("mês salvo: admin não apaga nem tira do mês um desafio sem Restaurar", () => {
  assert.match(
    savedMonthAdminBlockReason({ monthSaved: true, monthOpen: true, action: "delete" }) ?? "",
    /Restaurar/
  )
  assert.match(
    savedMonthAdminBlockReason({ monthSaved: true, monthOpen: true, action: "move" }) ?? "",
    /Restaurar/
  )
  assert.equal(savedMonthAdminBlockReason({ monthSaved: false, monthOpen: true, action: "delete" }), null)
})

test("admin: mês já fechado não tem Restaurar, então apagar e mover voltam a valer", () => {
  // Restaurar só existe no mês aberto; num mês antigo a trava não teria saída.
  assert.equal(savedMonthAdminBlockReason({ monthSaved: true, monthOpen: false, action: "delete" }), null)
  assert.equal(savedMonthAdminBlockReason({ monthSaved: true, monthOpen: false, action: "move" }), null)
})

// Item 1.2 do prompt de ajustes (03/12/2026): o jogador não vê "Lançar
// resultado" nem "Editar placar" em jogo de mês já salvo; o servidor já recusava.
test("mês salvo: jogador não vê lançar resultado nem editar placar", () => {
  const key = savedMonthKey(1, "2026-11")
  const saved = new Set([key])
  assert.deepEqual(
    resultButtonsForViewer({ canResult: true, canEditResult: true, isAdmin: false, monthSaved: saved.has(key) }),
    { canResult: false, canEditResult: false }
  )
})

test("mês salvo: admin continua vendo os botões", () => {
  assert.deepEqual(
    resultButtonsForViewer({ canResult: true, canEditResult: true, isAdmin: true, monthSaved: true }),
    { canResult: true, canEditResult: true }
  )
})

test("mês não salvo: jogador vê os botões como antes", () => {
  assert.deepEqual(
    resultButtonsForViewer({ canResult: false, canEditResult: true, isAdmin: false, monthSaved: false }),
    { canResult: false, canEditResult: true }
  )
  assert.notEqual(savedMonthKey(1, "2026-11"), savedMonthKey(2, "2026-11"))
  assert.notEqual(savedMonthKey(1, "2026-11"), savedMonthKey(1, "2026-10"))
})
