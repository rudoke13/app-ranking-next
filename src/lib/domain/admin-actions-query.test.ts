import assert from "node:assert/strict"
import { test } from "node:test"

import { visiblePositions, visibleRankingFilter } from "./admin-actions-query"

// Quem vê o quê na tela "Histórico de ações" (spec 2026-12-04-historico-acoes-design.md, R3).

test("admin: sem categoria pedida vê todas; com categoria, só ela", () => {
  assert.deepEqual(visibleRankingFilter({ role: "admin", allowed: [], requested: null }), {
    ok: true,
    rankingIds: null,
  })
  assert.deepEqual(visibleRankingFilter({ role: "admin", allowed: [], requested: 3 }), {
    ok: true,
    rankingIds: [3],
  })
})

test("colaborador: vê as categorias dele; pedir outra é recusado", () => {
  assert.deepEqual(visibleRankingFilter({ role: "collaborator", allowed: [1, 2], requested: null }), {
    ok: true,
    rankingIds: [1, 2],
  })
  assert.deepEqual(visibleRankingFilter({ role: "collaborator", allowed: [1, 2], requested: 2 }), {
    ok: true,
    rankingIds: [2],
  })
  assert.deepEqual(visibleRankingFilter({ role: "collaborator", allowed: [1, 2], requested: 5 }), {
    ok: false,
    status: 403,
  })
})

test("posições: o colaborador só vê as das categorias dele; o admin vê todas", () => {
  const rows = [
    { rankingId: 1, userId: 7 },
    { rankingId: 2, userId: 8 },
  ]
  assert.deepEqual(visiblePositions(rows, [1]), [{ rankingId: 1, userId: 7 }])
  assert.deepEqual(visiblePositions(rows, null), rows)
})
