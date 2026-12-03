import assert from "node:assert/strict"
import { test } from "node:test"

import {
  resultButtonsForViewer,
  savedMonthKey,
  challengeReferenceDate,
  challengesInPeriod,
  rescheduleBlockReason,
  savedMonthAdminBlockReason,
  savedMonthBlockReason,
} from "./challenge-month"
import { monthStartFrom } from "./ranking"
import { resolveChallengeMonthValue } from "./walkover-penalty"

// Caso real (Master 45+, desafio #776): criado em 04/11, resultado lançado em 01/12.
const lateResult = {
  challenger_id: 1,
  challenged_id: 2,
  scheduled_for: new Date("2026-11-04T21:37:53Z"),
  played_at: new Date("2026-12-01T21:37:39Z"),
  challenger_walkover: false,
  challenged_walkover: false,
}

test("resultado lançado no mês seguinte continua no mês do desafio", () => {
  assert.equal(
    challengeReferenceDate(lateResult).toISOString(),
    "2026-11-04T21:37:53.000Z"
  )
})

test("o período do mês filtra pela data do desafio, da meia-noite de Brasília à meia-noite de Brasília", () => {
  // Recebe o mês como data (dia 1, meia-noite UTC), igual a round_month.
  const start = new Date("2026-11-01T00:00:00Z")
  const end = new Date("2026-12-01T00:00:00Z")
  assert.deepEqual(challengesInPeriod(start, end), {
    scheduled_for: {
      gte: new Date("2026-11-01T03:00:00Z"),
      lt: new Date("2026-12-01T03:00:00Z"),
    },
  })
})

// Decisão do usuário (03/12/2026): o mês vira à meia-noite de Brasília.
test("jogo marcado às 21h30 de Brasília do último dia conta no próprio mês", () => {
  const lateNight = { ...lateResult, scheduled_for: new Date("2026-12-01T00:30:00Z") }
  assert.equal(resolveChallengeMonthValue(lateNight), "2026-11")
  assert.equal(monthStartFrom(lateNight.scheduled_for).toISOString(), "2026-11-01T00:00:00.000Z")
  assert.equal(monthStartFrom(new Date("2026-12-01T03:00:00Z")).toISOString(), "2026-12-01T00:00:00.000Z")
})

test("W.O. conta no mês do desafio, mesmo com resultado lançado no mês seguinte", () => {
  assert.equal(
    resolveChallengeMonthValue({ ...lateResult, challenger_walkover: true }),
    "2026-11"
  )
})

// Prazo real da rodada de novembro/2026: 30/11 às 23:59 (horário de Brasília).
const novemberDeadline = new Date("2026-12-01T02:59:00Z")

test("jogador pode remarcar até o prazo da rodada", () => {
  assert.equal(
    rescheduleBlockReason({
      newScheduledFor: new Date("2026-11-30T22:00:00-03:00"),
      matchesDeadline: novemberDeadline,
    }),
    null
  )
})

test("jogador não pode remarcar para depois do prazo da rodada", () => {
  assert.match(
    rescheduleBlockReason({
      newScheduledFor: new Date("2026-12-02T20:00:00-03:00"),
      matchesDeadline: novemberDeadline,
    }) ?? "",
    /prazo/
  )
})

test("sem rodada cadastrada para o mês, a remarcação não é bloqueada", () => {
  assert.equal(
    rescheduleBlockReason({
      newScheduledFor: new Date("2026-12-02T20:00:00-03:00"),
      matchesDeadline: null,
    }),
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

// Revisão final (02/12/2026): o jogador não remarca para antes do mês do
// desafio (o desafio sairia do mês sem virar W.O.).
test("remarcar: recusa data antes do mês do desafio", () => {
  assert.match(
    rescheduleBlockReason({
      newScheduledFor: new Date("2027-01-28T15:00:00Z"),
      matchesDeadline: new Date("2027-02-28T23:59:00Z"),
      monthStart: new Date("2027-02-01T00:00:00Z"),
    }) ?? "",
    /antes do mês do desafio/
  )
  assert.equal(
    rescheduleBlockReason({
      newScheduledFor: new Date("2027-02-03T15:00:00Z"),
      matchesDeadline: new Date("2027-02-28T23:59:00Z"),
      monthStart: new Date("2027-02-01T00:00:00Z"),
    }),
    null
  )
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
