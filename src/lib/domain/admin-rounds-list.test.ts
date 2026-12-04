import assert from "node:assert/strict"
import { test } from "node:test"

import { adminRoundsListData } from "./admin-rounds-list"

// Tela Admin → Rodadas: quebrava ao abrir (desde 02/03/2026) porque lia
// `viewer` fora de `data`, e o apiGet só devolve `data`.

const round = {
  id: 18,
  title: "Rodada de Fevereiro",
  status: "open",
  reference_month: new Date("2027-02-01T00:00:00.000Z"),
  open_challenges_at: new Date("2026-12-02T23:05:10.177Z"),
  matches_deadline: new Date("2026-12-23T23:05:10.177Z"),
  rankings: { id: 8, name: "Masculino Geral H" },
}

test("rodadas do admin: a lista e quem está vendo vão juntos dentro de data", () => {
  const body = {
    ok: true,
    data: adminRoundsListData([round], { role: "collaborator", allowedRankingIds: [8] }),
  }
  // o que o apiGet entrega para a tela
  const received = body.data
  assert.equal(received.viewer.role, "collaborator")
  assert.deepEqual(received.viewer.allowedRankingIds, [8])
  assert.equal(received.rounds.length, 1)
  assert.deepEqual(received.rounds[0], {
    id: 18,
    title: "Rodada de Fevereiro",
    status: "open",
    referenceMonth: "2027-02",
    referenceLabel: "fevereiro de 2027",
    ranking: { id: 8, name: "Masculino Geral H" },
    openChallengesAt: "2026-12-02T23:05:10.177Z",
    matchesDeadline: "2026-12-23T23:05:10.177Z",
  })
})

test("rodadas do admin: rodada geral (sem categoria) e lista vazia", () => {
  const geral = adminRoundsListData([{ ...round, rankings: null }], {
    role: "admin",
    allowedRankingIds: null,
  })
  assert.equal(geral.rounds[0].ranking, null)
  assert.equal(geral.viewer.allowedRankingIds, null)
  const vazia = adminRoundsListData([], { role: "collaborator", allowedRankingIds: [] })
  assert.deepEqual(vazia.rounds, [])
  assert.equal(vazia.viewer.role, "collaborator")
})
