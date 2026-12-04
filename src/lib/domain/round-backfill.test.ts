import assert from "node:assert/strict"
import { test } from "node:test"

import { appWallTime } from "@/lib/app-month"

import { assignRounds } from "./round-backfill"

// Spec 2026-12-04-rodadas-independentes-design.md, "Migração em produção" 1:
// cada jogo antigo vai para a rodada da categoria do mês da data marcada
// (Brasília); sem ela, a rodada geral do mês; sem nenhuma, a rodada que estava
// aberta e não salva na categoria quando o desafio foi criado; senão fica vazio.

const at = (year: number, month: number, day: number, hour = 12, minute = 0) =>
  appWallTime(year, month, day, hour, minute)

const ROUNDS = [
  { id: 5, rankingId: null, referenceMonth: "2026-10", status: "closed", openedAt: at(2026, 10, 1), closedAt: at(2026, 11, 1), saved: true },
  { id: 10, rankingId: 1, referenceMonth: "2026-11", status: "closed", openedAt: at(2026, 11, 1), closedAt: at(2026, 12, 1), saved: true },
  { id: 20, rankingId: 1, referenceMonth: "2027-02", status: "open", openedAt: at(2026, 12, 2), closedAt: null, saved: false },
  { id: 30, rankingId: 1, referenceMonth: "2027-03", status: "draft", openedAt: null, closedAt: null, saved: false },
]

const game = (id: number, rankingId: number, scheduledFor: Date, createdAt: Date) => ({
  id,
  rankingId,
  scheduledFor,
  createdAt,
})

test("ligar jogos antigos: mês, geral, aberta na criação e vazio", () => {
  const result = assignRounds(
    [
      game(1, 1, at(2026, 11, 15), at(2026, 11, 10)),
      game(2, 1, at(2026, 10, 10), at(2026, 10, 5)),
      game(3, 1, at(2026, 12, 20), at(2026, 12, 10)),
      game(4, 1, at(2026, 9, 10), at(2026, 9, 1)),
      // 30/11 22:00 em Brasília já é 01/12 em UTC: conta em novembro.
      game(5, 1, at(2026, 11, 30, 22, 0), at(2026, 11, 20)),
      // Outra categoria não usa a rodada da categoria 1.
      game(6, 2, at(2026, 11, 15), at(2026, 11, 10)),
      // Rodada programada não recebe jogo: vale a aberta na criação.
      game(7, 1, at(2027, 3, 5), at(2026, 12, 15)),
    ],
    ROUNDS
  )
  assert.deepEqual(result, [
    { challengeId: 1, roundId: 10, reason: "month" },
    { challengeId: 2, roundId: 5, reason: "general" },
    { challengeId: 3, roundId: 20, reason: "open_at_creation" },
    { challengeId: 4, roundId: null, reason: "none" },
    { challengeId: 5, roundId: 10, reason: "month" },
    { challengeId: 6, roundId: null, reason: "none" },
    { challengeId: 7, roundId: 20, reason: "open_at_creation" },
  ])
})

test("ligar jogos antigos: rodada aberta já salva não recebe jogo de outro mês", () => {
  const saved = ROUNDS.map((round) => (round.id === 20 ? { ...round, saved: true } : round))
  assert.deepEqual(assignRounds([game(3, 1, at(2026, 12, 20), at(2026, 12, 10))], saved), [
    { challengeId: 3, roundId: null, reason: "none" },
  ])
})

test("ligar jogos antigos: rodada fechada sem data de fechamento não recebe jogo de outro mês", () => {
  // Rodadas antigas importadas: fechadas, sem closed_at e sem foto de fim.
  const old = [
    { id: 40, rankingId: 1, referenceMonth: "2025-06", status: "closed", openedAt: at(2025, 6, 1), closedAt: null, saved: false },
  ]
  assert.deepEqual(assignRounds([game(8, 1, at(2025, 9, 10), at(2025, 9, 1))], old), [
    { challengeId: 8, roundId: null, reason: "none" },
  ])
})
