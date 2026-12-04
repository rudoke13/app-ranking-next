import assert from "node:assert/strict"
import { test } from "node:test"

import { groupPositions, visiblePositions, visibleRankingFilter } from "./admin-actions-query"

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

// "Ver posições": separadas por categoria, cada uma em ordem de posição. Uma
// categoria só, a da própria ação, fica sem título (como antes).
const row = (ranking: string, player: string, from: number | null, to: number | null) => ({ ranking, player, from, to })

test("posições: duas categorias, cada uma com título e em ordem", () => {
  const rows = [
    row("Master 45+", "Ciclano", 6, 5),
    row("Masculino Geral", "Beltrano", 41, 40),
    row("Master 45+", "Fulano", 5, null),
    row("Masculino Geral", "Fulano", 40, null),
  ]
  assert.deepEqual(groupPositions(rows, "Masculino Geral, Master 45+"), [
    { ranking: "Masculino Geral", rows: [row("Masculino Geral", "Fulano", 40, null), row("Masculino Geral", "Beltrano", 41, 40)] },
    { ranking: "Master 45+", rows: [row("Master 45+", "Fulano", 5, null), row("Master 45+", "Ciclano", 6, 5)] },
  ])
})

test("posições: quem entrou fica na ordem da posição nova", () => {
  const rows = [row("Master 45+", "Fulano", null, 21), row("Master 45+", "Ciclano", 22, 23), row("Master 45+", "Beltrano", 3, 4)]
  assert.deepEqual(groupPositions(rows, "Master 45+"), [
    { ranking: null, rows: [rows[2], rows[0], rows[1]] },
  ])
})

test("posições: uma categoria só leva título quando não é a da ação", () => {
  const rows = [row("Masculino Geral", "Beltrano", 41, 40)]
  assert.deepEqual(groupPositions(rows, "Masculino Geral"), [{ ranking: null, rows }])
  // Troca de categoria vista pelo colaborador que só tem a categoria antiga.
  assert.deepEqual(groupPositions(rows, "Master 45+"), [{ ranking: "Masculino Geral", rows }])
  assert.deepEqual(groupPositions([], "Master 45+"), [])
})
