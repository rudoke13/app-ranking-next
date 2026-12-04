import assert from "node:assert/strict"
import { test } from "node:test"

import { appWallTime } from "@/lib/app-month"

import {
  challengeMonthLabels,
  pickDefaultChallengeMonth,
  viewerNextRound,
  viewerOpenMonth,
} from "./challenge-months"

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

// Rodadas independentes (spec 2026-12-04, R9 e R11): o filtro lista as rodadas
// pelo nome curto e, sem rodada aberta, o aviso mostra a próxima.
const ROUND_MONTHS = [
  ...["02", "03", "04", "05", "06", "07", "08", "09", "10", "11"].map((m) => `2026-${m}`),
  "2027-02",
  "2027-03",
]

test("filtro dos Desafios: nome curto de cada rodada", () => {
  assert.deepEqual(challengeMonthLabels(ROUND_MONTHS, ["2027-02", "2026-11", "2026-10", "2025-12"]), {
    "2027-02": "1ª/2027 · fev",
    "2026-11": "10ª/2026 · nov",
    "2026-10": "9ª/2026 · out",
  })
})

test("próxima rodada das categorias de quem vê", () => {
  const drafts = [
    { rankingId: 1, referenceMonth: "2027-03", opensAt: appWallTime(2027, 2, 28, 7, 0) },
    { rankingId: 1, referenceMonth: "2027-02", opensAt: appWallTime(2027, 1, 28, 7, 0) },
    { rankingId: 2, referenceMonth: "2027-02", opensAt: appWallTime(2027, 1, 25, 7, 0) },
  ]
  assert.deepEqual(viewerNextRound(drafts, [1], ROUND_MONTHS), {
    label: "1ª rodada de 2027 · fevereiro",
    opensAt: appWallTime(2027, 1, 28, 7, 0).toISOString(),
  })
  assert.deepEqual(viewerNextRound(drafts, null, ROUND_MONTHS), {
    label: "1ª rodada de 2027 · fevereiro",
    opensAt: appWallTime(2027, 1, 25, 7, 0).toISOString(),
  })
  assert.equal(viewerNextRound(drafts, [3], ROUND_MONTHS), null)
})
