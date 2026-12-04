import assert from "node:assert/strict"
import { test } from "node:test"

import { categorySummaryText, pickInitialRankingId } from "./dashboard-categories"

// Item 1.1 do prompt de ajustes (aprovado em 03/12/2026): quem não tem
// categoria (o admin) vê uma linha por categoria, com a rodada atual de cada uma.
test("linha da categoria: mês da rodada, jogadores e jogos sem resultado", () => {
  assert.equal(
    categorySummaryText({ roundMonth: "2027-02", activePlayers: 100, pendingCount: 3 }),
    "fevereiro/2027 · aberta · 100 jogadores · 3 jogos sem resultado"
  )
})

test("linha da categoria: singular e nenhum", () => {
  assert.equal(
    categorySummaryText({ roundMonth: "2027-02", activePlayers: 1, pendingCount: 1 }),
    "fevereiro/2027 · aberta · 1 jogador · 1 jogo sem resultado"
  )
  assert.equal(
    categorySummaryText({ roundMonth: "2026-12", activePlayers: 22, pendingCount: 0 }),
    "dezembro/2026 · aberta · 22 jogadores · nenhum jogo sem resultado"
  )
})

test("linha da categoria: nome da rodada (rodadas independentes, R11)", () => {
  assert.equal(
    categorySummaryText({
      roundMonth: "2027-02",
      roundLabel: "1ª rodada de 2027 · fevereiro",
      activePlayers: 100,
      pendingCount: 3,
    }),
    "1ª rodada de 2027 · fevereiro · aberta · 100 jogadores · 3 jogos sem resultado"
  )
})

test("linha da categoria: sem rodada aberta", () => {
  assert.equal(
    categorySummaryText({ roundMonth: null, activePlayers: 1, pendingCount: 0 }),
    "sem rodada aberta · 1 jogador · nenhum jogo sem resultado"
  )
})

test("Ranking aberto pelo painel: começa na categoria do link", () => {
  assert.equal(pickInitialRankingId({ current: "", fromLink: "3", available: ["1", "2", "3"] }), "3")
  // link para categoria que não existe: a primeira, como antes
  assert.equal(pickInitialRankingId({ current: "", fromLink: "9", available: ["1", "2"] }), "1")
  // já escolhida na tela: continua a escolhida
  assert.equal(pickInitialRankingId({ current: "2", fromLink: "3", available: ["1", "2", "3"] }), "2")
  assert.equal(pickInitialRankingId({ current: "", fromLink: null, available: [] }), "")
})
