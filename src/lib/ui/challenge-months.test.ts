import assert from "node:assert/strict"
import { test } from "node:test"

import { pickDefaultChallengeMonth, viewerOpenMonth } from "./challenge-months"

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

// Item 4.1 (spec 2026-12-03-bloco4-design.md): o mês da rodada aberta é o das
// categorias do jogador (ou de uma rodada geral, sem categoria).
test("mês aberto do jogador: o mais recente entre as categorias dele ou rodada geral", () => {
  const openRounds = [
    { rankingId: 8, referenceMonth: "2027-02" },
    { rankingId: 5, referenceMonth: "2026-03" },
    { rankingId: null, referenceMonth: "2026-01" },
  ]
  assert.equal(viewerOpenMonth(openRounds, [5]), "2026-03")
  assert.equal(viewerOpenMonth(openRounds, [8, 5]), "2027-02")
  assert.equal(viewerOpenMonth(openRounds, [9]), "2026-01")
  assert.equal(viewerOpenMonth(openRounds, null), "2027-02")
  assert.equal(viewerOpenMonth([], [8]), null)
  assert.equal(viewerOpenMonth([{ rankingId: 8, referenceMonth: "2027-02" }], [9]), null)
})
