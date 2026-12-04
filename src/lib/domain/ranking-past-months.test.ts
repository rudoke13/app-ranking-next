import assert from "node:assert/strict"
import { test } from "node:test"

import {
  bluePointUsersOfMonth,
  estimatedSourceMonth,
  listPastMonths,
  monthChangeBadge,
  pastMonthNotice,
  pastMonthRows,
  rankingMonthView,
} from "./ranking-past-months"

// Ranking de meses anteriores (item 2.3, spec 2026-12-03-ranking-meses-anteriores-design.md).

test("meses anteriores: fotos de fim, estimados de 2025, sem o mês aberto, do mais novo ao mais velho", () => {
  assert.deepEqual(
    listPastMonths({
      endMonths: ["2026-02", "2026-03", "2026-11", "2027-02"],
      startMonths: ["2025-09", "2025-10", "2025-11", "2026-02", "2026-03", "2026-11", "2027-02"],
      openMonth: "2027-02",
    }),
    [
      { value: "2026-11", estimated: false },
      { value: "2026-03", estimated: false },
      { value: "2026-02", estimated: false },
      { value: "2025-11", estimated: true },
      { value: "2025-10", estimated: true },
      { value: "2025-09", estimated: true },
    ]
  )
  // sem rodada aberta, nada é excluído
  assert.deepEqual(listPastMonths({ endMonths: ["2026-11"], startMonths: ["2026-11"], openMonth: null }), [
    { value: "2026-11", estimated: false },
  ])
})

test("mês estimado: posições do início do próximo mês que tem foto de início (pula o recesso)", () => {
  const starts = ["2025-09", "2025-11", "2026-02"]
  assert.equal(estimatedSourceMonth("2025-09", starts), "2025-11")
  assert.equal(estimatedSourceMonth("2025-11", starts), "2026-02")
  assert.equal(estimatedSourceMonth("2026-02", starts), null)
})

test("seta do mês: início → fim; sem início, novo", () => {
  assert.deepEqual(
    pastMonthRows({
      start: new Map([[1, 3], [2, 1], [3, 2]]),
      end: new Map([[1, 1], [2, 2], [3, 3], [4, 4]]),
    }),
    [
      { userId: 1, position: 1, startPosition: 3, delta: 2, isNew: false },
      { userId: 2, position: 2, startPosition: 1, delta: -1, isNew: false },
      { userId: 3, position: 3, startPosition: 2, delta: -1, isNew: false },
      { userId: 4, position: 4, startPosition: null, delta: null, isNew: true },
    ]
  )
})

test("ponto azul do mês: só quem tem registro naquele mês", () => {
  const rows = [
    { user_id: 7, month_key: new Date(Date.UTC(2026, 10, 1)) },
    { user_id: 8, month_key: new Date(Date.UTC(2026, 9, 1)) },
  ]
  assert.deepEqual([...bluePointUsersOfMonth(rows, "2026-11")], [7])
  assert.equal(bluePointUsersOfMonth(rows, "2026-12").size, 0)
})

test("seta na linha do jogador: subiu, caiu, novo; sem variação, nada", () => {
  assert.deepEqual(monthChangeBadge({ startPosition: 3, delta: 2, isNew: false }), {
    text: "▲2",
    label: "subiu 2 no mês",
    tone: "up",
  })
  assert.deepEqual(monthChangeBadge({ startPosition: 1, delta: -1, isNew: false }), {
    text: "▼1",
    label: "caiu 1 no mês",
    tone: "down",
  })
  assert.deepEqual(monthChangeBadge({ startPosition: null, delta: null, isNew: true }), {
    text: "novo",
    label: "entrou no mês",
    tone: "new",
  })
  assert.equal(monthChangeBadge({ startPosition: 4, delta: 0, isNew: false }), null)
  assert.equal(monthChangeBadge(null), null)
})

test("aviso do mês passado: fechamento ou estimado, sempre só consulta", () => {
  assert.equal(
    pastMonthNotice("2026-11", false),
    "Ranking de novembro/2026 · posições do fechamento · só consulta"
  )
  assert.equal(
    pastMonthNotice("2025-10", true),
    "Ranking de outubro/2025 · estimado: posições do início do mês seguinte · só consulta"
  )
  // Com o nome da rodada (rodadas independentes, R11).
  assert.equal(
    pastMonthNotice("2026-11", false, "10ª rodada de 2026 · novembro"),
    "Ranking da 10ª rodada de 2026 · novembro · posições do fechamento · só consulta"
  )
})

// Spec 2026-12-04-rodadas-independentes (R9): sem rodada aberta, o Ranking
// mostra as posições de hoje (o "agora", no mês do calendário) e as rodadas
// fechadas ficam como consulta, igual a quando há rodada aberta.
test("qual mês o Ranking mostra, com e sem rodada aberta", () => {
  const view = (openMonth: string | null, requested: string | null) =>
    rankingMonthView({ openMonth, calendarMonth: "2026-12", requested })
  assert.deepEqual(view("2027-02", null), { requested: "2027-02", live: "2027-02", isPast: false })
  assert.deepEqual(view("2027-02", "2026-11"), { requested: "2026-11", live: "2027-02", isPast: true })
  assert.deepEqual(view("2027-02", "2027-03"), { requested: "2027-02", live: "2027-02", isPast: false })
  assert.deepEqual(view(null, null), { requested: "2026-12", live: "2026-12", isPast: false })
  assert.deepEqual(view(null, "2026-11"), { requested: "2026-11", live: "2026-12", isPast: true })
})
