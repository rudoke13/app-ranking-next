import assert from "node:assert/strict"
import { test } from "node:test"

import { listWhere, READ_KEEP_DAYS, readAllWhere } from "./notifications-read"

// Revisão final do item 4 (03/12/2026): abrir o sino marca como lidas só as
// notificações que estavam na tela, não as que chegaram depois da última busca.
test("com o último id mostrado: marca só até ele", () => {
  assert.deepEqual(readAllWhere(7, 120), { user_id: 7, is_read: false, id: { lte: 120 } })
})

test("sem id (tela vazia ou pedido antigo): marca todas, como antes", () => {
  assert.deepEqual(readAllWhere(7, null), { user_id: 7, is_read: false })
})

// Item 1.6 do prompt de ajustes (03/12/2026): notificação lida há mais de 30
// dias sai da lista; as não lidas ficam sempre.
test("lista: não lidas sempre; lidas só dos últimos 30 dias", () => {
  const now = new Date("2026-12-31T12:00:00Z")
  const cutoff = new Date("2026-12-01T12:00:00Z")
  assert.equal(READ_KEEP_DAYS, 30)
  assert.deepEqual(listWhere(7, now), {
    user_id: 7,
    OR: [
      { is_read: false },
      { read_at: { gte: cutoff } },
      // lida sem data de leitura (registro antigo): vale a data de criação
      { read_at: null, created_at: { gte: cutoff } },
    ],
  })
})
