import assert from "node:assert/strict"
import { test } from "node:test"

import { readAllWhere } from "./notifications-read"

// Revisão final do item 4 (03/12/2026): abrir o sino marca como lidas só as
// notificações que estavam na tela, não as que chegaram depois da última busca.
test("com o último id mostrado: marca só até ele", () => {
  assert.deepEqual(readAllWhere(7, 120), { user_id: 7, is_read: false, id: { lte: 120 } })
})

test("sem id (tela vazia ou pedido antigo): marca todas, como antes", () => {
  assert.deepEqual(readAllWhere(7, null), { user_id: 7, is_read: false })
})
