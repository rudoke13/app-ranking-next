import assert from "node:assert/strict"
import { test } from "node:test"

import { appWallTime } from "@/lib/app-month"

import { adminRoundsListData } from "./admin-rounds-list"

// Tela Admin → Rodadas: quebrava ao abrir (desde 02/03/2026) porque lia
// `viewer` fora de `data`, e o apiGet só devolve `data`.

const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  appWallTime(year, month, day, hour, minute)

const round = {
  id: 18,
  title: "Rodada de Fevereiro",
  status: "open" as const,
  ranking_id: 8,
  reference_month: new Date("2027-02-01T00:00:00.000Z"),
  round_opens_at: new Date("2026-12-02T10:00:00.000Z"),
  blue_point_opens_at: new Date("2026-12-02T10:00:00.000Z"),
  blue_point_closes_at: new Date("2026-12-02T23:00:00.000Z"),
  open_challenges_at: new Date("2026-12-02T23:05:10.177Z"),
  open_challenges_end_at: new Date("2026-12-20T23:05:10.177Z"),
  matches_deadline: new Date("2026-12-23T23:05:10.177Z"),
  closed_at: null,
  rankings: { id: 8, name: "Masculino Geral H" },
}

const NOW = at(2026, 12, 4, 12, 0)

test("rodadas do admin: a lista e quem está vendo vão juntos dentro de data", () => {
  const body = {
    ok: true,
    data: adminRoundsListData([round], { role: "collaborator", allowedRankingIds: [8] }, NOW),
  }
  // o que o apiGet entrega para a tela
  const received = body.data
  assert.equal(received.viewer.role, "collaborator")
  assert.deepEqual(received.viewer.allowedRankingIds, [8])
  assert.equal(received.rounds.length, 1)
  const item = received.rounds[0]
  assert.equal(item.id, 18)
  assert.equal(item.referenceMonth, "2027-02")
  assert.equal(item.referenceLabel, "fevereiro de 2027")
  assert.deepEqual(item.ranking, { id: 8, name: "Masculino Geral H" })
  assert.equal(item.matchesDeadline, "2026-12-23T23:05:10.177Z")
  assert.equal(item.dates.opensAt, "2026-12-02T10:00:00.000Z")
  assert.equal(item.dates.closesAt, "2026-12-23T23:05:10.177Z")
})

test("rodadas do admin: rodada geral (sem categoria) e lista vazia", () => {
  const geral = adminRoundsListData([{ ...round, ranking_id: null, rankings: null }], {
    role: "admin",
    allowedRankingIds: null,
  }, NOW)
  assert.equal(geral.rounds[0].ranking, null)
  assert.equal(geral.viewer.allowedRankingIds, null)
  const vazia = adminRoundsListData([], { role: "collaborator", allowedRankingIds: [] }, NOW)
  assert.deepEqual(vazia.rounds, [])
  assert.deepEqual(vazia.warnings, [])
  assert.equal(vazia.viewer.role, "collaborator")
})

// Rodadas independentes (spec 2026-12-04, R4, R5, R11).
const categoryRound = (
  id: number,
  rankingId: number,
  name: string,
  month: string,
  status: "draft" | "open" | "closed",
  dates?: { opensAt: Date; blueOpensAt: Date }
) => {
  const [year, monthNumber] = month.split("-").map(Number)
  const opensAt = dates?.opensAt ?? at(year, monthNumber, 1, 7, 0)
  const blueOpensAt = dates?.blueOpensAt ?? at(year, monthNumber, 1, 7, 0)
  return {
    ...round,
    id,
    status,
    ranking_id: rankingId,
    rankings: { id: rankingId, name },
    reference_month: new Date(`${month}-01T00:00:00.000Z`),
    round_opens_at: opensAt,
    blue_point_opens_at: blueOpensAt,
    blue_point_closes_at: new Date(blueOpensAt.getTime() + 16 * 60 * 60 * 1000),
    open_challenges_at: new Date(blueOpensAt.getTime() + 24 * 60 * 60 * 1000),
    open_challenges_end_at: at(year, monthNumber, 27, 23, 59),
    matches_deadline: at(year, monthNumber, 28, 23, 59),
  }
}

test("número, nome e estado em português", () => {
  const rows = [
    ...["02", "03", "04", "05", "06", "07", "08", "09", "10"].map((m, index) =>
      categoryRound(index + 1, 1, "Masculino Geral", `2026-${m}`, "closed")
    ),
    categoryRound(10, 1, "Masculino Geral", "2026-11", "open"),
    categoryRound(11, 1, "Masculino Geral", "2027-02", "draft", {
      opensAt: at(2027, 1, 28, 7, 0),
      blueOpensAt: at(2027, 2, 1, 7, 0),
    }),
  ]
  const data = adminRoundsListData(rows, { role: "admin", allowedRankingIds: null }, at(2026, 12, 4, 12, 0))
  const byId = new Map(data.rounds.map((item) => [item.id, item]))
  assert.equal(byId.get(10)?.number, 10)
  assert.equal(byId.get(10)?.label, "10ª rodada de 2026 · novembro")
  assert.equal(byId.get(10)?.state, "aberta")
  assert.equal(byId.get(11)?.label, "1ª rodada de 2027 · fevereiro")
  assert.equal(byId.get(11)?.state, "programada")
  assert.equal(byId.get(1)?.state, "fechada")
  assert.equal(byId.get(11)?.waiting, false)
  assert.deepEqual(data.warnings, [])
})

test("avisos: esperando a anterior fechar e atrasada", () => {
  const rows = [
    ...["02", "03", "04", "05", "06", "07", "08", "09", "10"].map((m, index) =>
      categoryRound(index + 1, 1, "Masculino Geral", `2026-${m}`, "closed")
    ),
    categoryRound(10, 1, "Masculino Geral", "2026-11", "open"),
    categoryRound(11, 1, "Masculino Geral", "2027-02", "draft", {
      opensAt: at(2027, 1, 28, 7, 0),
      blueOpensAt: at(2027, 2, 1, 7, 0),
    }),
    categoryRound(20, 3, "Master 45+", "2026-11", "closed"),
    categoryRound(21, 3, "Master 45+", "2027-02", "draft", {
      opensAt: at(2027, 1, 28, 7, 0),
      blueOpensAt: at(2027, 2, 1, 7, 0),
    }),
  ]
  // Lista do servidor: mais novas primeiro.
  rows.sort((a, b) => b.reference_month.getTime() - a.reference_month.getTime())
  const data = adminRoundsListData(rows, { role: "admin", allowedRankingIds: null }, at(2027, 2, 3, 12, 0))
  // Cada aviso diz de qual rodada é, para a tela pôr o botão certo ao lado.
  assert.deepEqual(data.warnings, [
    {
      roundId: 11,
      kind: "esperando",
      text: "Masculino Geral: a 1ª rodada de 2027 (fevereiro) devia abrir em 28/01 às 07:00, mas a 10ª rodada de 2026 ainda está aberta.",
    },
    {
      roundId: 21,
      kind: "atrasada",
      text: "Master 45+: a 1ª rodada de 2027 está atrasada (o ponto azul começava em 01/02 às 07:00).",
    },
  ])
  const byId = new Map(data.rounds.map((item) => [item.id, item]))
  assert.equal(byId.get(11)?.waiting, true)
  assert.equal(byId.get(11)?.late, false)
  assert.equal(byId.get(21)?.late, true)
  assert.equal(byId.get(21)?.waiting, false)
})
