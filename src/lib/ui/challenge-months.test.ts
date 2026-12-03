import assert from "node:assert/strict"
import { test } from "node:test"

import { pickDefaultChallengeMonth } from "./challenge-months"

// Decidido em 03/12/2026 (opção B): a tela Desafios abre no último mês com jogos
// enquanto a rodada aberta ainda não tem nenhum desafio.

test("abre na rodada aberta quando ela já tem desafio", () => {
  assert.equal(
    pickDefaultChallengeMonth({
      months: ["2027-02", "2026-11", "2026-10"],
      currentMonth: "2027-02",
      monthsWithChallenges: ["2027-02", "2026-11", "2026-10"],
    }),
    "2027-02"
  )
})

test("rodada aberta vazia: abre no último mês com jogos", () => {
  assert.equal(
    pickDefaultChallengeMonth({
      months: ["2027-02", "2026-11", "2026-10"],
      currentMonth: "2027-02",
      monthsWithChallenges: ["2026-10", "2026-11"],
    }),
    "2026-11"
  )
})

test("sem nenhum desafio: abre na rodada aberta", () => {
  assert.equal(
    pickDefaultChallengeMonth({ months: ["2027-02"], currentMonth: "2027-02", monthsWithChallenges: [] }),
    "2027-02"
  )
})

test("sem rodada aberta: último mês com jogos", () => {
  assert.equal(
    pickDefaultChallengeMonth({
      months: ["2026-11", "2026-10"],
      currentMonth: null,
      monthsWithChallenges: ["2026-10", "2026-11"],
    }),
    "2026-11"
  )
  assert.equal(pickDefaultChallengeMonth({ months: [], currentMonth: null, monthsWithChallenges: [] }), null)
})
