import assert from "node:assert/strict"
import { test } from "node:test"

import { rankingUpdatedAtQuery } from "./ranking-updated-at"

// Revisão de 03/12/2026: a foto de início do mês é criada sozinha no primeiro
// desafio e não muda posição; o "Atualizado em" é a data do último Salvar.
test("Atualizado em: só a foto de fim (Salvar) conta", () => {
  assert.deepEqual(rankingUpdatedAtQuery(7), {
    where: { ranking_id: 7, snapshot_type: "end" },
    _max: { created_at: true },
  })
})
