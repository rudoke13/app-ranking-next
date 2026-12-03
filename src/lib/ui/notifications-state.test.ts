import assert from "node:assert/strict"
import { test } from "node:test"

import {
  hasUnread,
  initialNotificationsState,
  notificationsReducer,
  type NotificationsState,
} from "./notifications-state"

// Decidido em 03/12/2026 (o usuário aceitou a recomendação): abrir o painel conta
// como ver. Uma atualização automática que começou antes de o servidor confirmar
// a marcação não desfaz a marcação na tela.
type Item = { id: number; isRead: boolean }
const item = (id: number, isRead: boolean): Item => ({ id, isRead })
const loaded = (state: NotificationsState<Item>, unreadCount: number, items: Item[]) =>
  notificationsReducer(state, { type: "loaded", startedAt: state.version, unreadCount, items })

test("abrir o painel zera o contador, marca tudo como lido e guarda quais eram novas", () => {
  const state = loaded(initialNotificationsState, 2, [item(3, false), item(2, false), item(1, true)])
  const opened = notificationsReducer(state, { type: "opened", sending: true })
  assert.equal(opened.unreadCount, 0)
  assert.deepEqual(opened.items.map((entry) => entry.isRead), [true, true, true])
  assert.deepEqual(opened.highlighted, [3, 2])
  assert.equal(opened.pending, 1)
})

test("atualização que começou antes de abrir é ignorada", () => {
  const state = loaded(initialNotificationsState, 1, [item(1, false)])
  const startedAt = state.version
  const opened = notificationsReducer(state, { type: "opened", sending: true })
  const settled = notificationsReducer(opened, { type: "settled" })
  const stale = notificationsReducer(settled, { type: "loaded", startedAt, unreadCount: 1, items: [item(1, false)] })
  assert.equal(stale.unreadCount, 0)
  assert.equal(stale.items[0].isRead, true)
})

test("enquanto o servidor não confirma a marcação, atualizações são ignoradas", () => {
  const opened = notificationsReducer(loaded(initialNotificationsState, 1, [item(1, false)]), { type: "opened", sending: true })
  const during = loaded(opened, 1, [item(1, false)])
  assert.equal(during.unreadCount, 0)
  assert.equal(during.items[0].isRead, true)
})

test("depois que o servidor responde, a próxima atualização vale (mostra o que está gravado)", () => {
  const opened = notificationsReducer(loaded(initialNotificationsState, 1, [item(1, false)]), { type: "opened", sending: true })
  const settled = notificationsReducer(opened, { type: "settled" })
  assert.equal(settled.pending, 0)
  const fresh = loaded(settled, 1, [item(1, false)])
  assert.equal(fresh.unreadCount, 1)
  assert.equal(fresh.items[0].isRead, false)
})

test("abrir sem nada novo não fica esperando o servidor", () => {
  const state = loaded(initialNotificationsState, 0, [item(1, true)])
  assert.equal(hasUnread(state), false)
  const opened = notificationsReducer(state, { type: "opened", sending: false })
  assert.equal(opened.pending, 0)
  assert.deepEqual(opened.highlighted, [])
  assert.equal(loaded(opened, 1, [item(2, false), item(1, true)]).unreadCount, 1)
})

test("marcar uma como lida (chegou com o painel aberto) baixa o contador em 1", () => {
  const state = loaded(initialNotificationsState, 2, [item(2, false), item(1, false)])
  const marked = notificationsReducer(state, { type: "markedRead", id: 2 })
  assert.equal(marked.unreadCount, 1)
  assert.deepEqual(marked.items.map((entry) => entry.isRead), [true, false])
  assert.equal(marked.pending, 1)
  const again = notificationsReducer(marked, { type: "markedRead", id: 2 })
  assert.equal(again.unreadCount, 1)
  assert.equal(again.pending, 2)
})

// Revisão final (03/12/2026): a tela decide se envia pelo que está desenhado; uma
// atualização pode chegar entre o desenho e o clique. O "esperando o servidor"
// tem de seguir o que foi enviado, senão o sino para de atualizar ou atualiza cedo.
test("abrir sem enviar (a tela não mostrava nada novo) não marca nem fica esperando", () => {
  const state = loaded(initialNotificationsState, 1, [item(2, false), item(1, true)])
  const opened = notificationsReducer(state, { type: "opened", sending: false })
  assert.equal(opened.pending, 0)
  assert.equal(opened.unreadCount, 1)
  assert.equal(opened.items[0].isRead, false)
  assert.equal(loaded(opened, 1, [item(2, false), item(1, true)]).unreadCount, 1)
})

test("abrir enviando (a tela mostrava algo novo) espera a resposta mesmo se já estava lido", () => {
  const state = loaded(initialNotificationsState, 0, [item(1, true)])
  const opened = notificationsReducer(state, { type: "opened", sending: true })
  assert.equal(opened.pending, 1)
  assert.equal(notificationsReducer(opened, { type: "settled" }).pending, 0)
})

test("marcar uma que já estava lida, mas foi enviada, também espera a resposta", () => {
  const opened = notificationsReducer(loaded(initialNotificationsState, 1, [item(1, false)]), {
    type: "opened",
    sending: true,
  })
  const marked = notificationsReducer(opened, { type: "markedRead", id: 1 })
  assert.equal(marked.pending, 2)
  const firstAnswer = notificationsReducer(marked, { type: "settled" })
  assert.equal(firstAnswer.pending, 1)
  assert.equal(loaded(firstAnswer, 1, [item(1, false)]).items[0].isRead, true)
})

test("abrir de novo sem nada novo tira o destaque da vez anterior", () => {
  const opened = notificationsReducer(loaded(initialNotificationsState, 1, [item(1, false)]), { type: "opened", sending: true })
  const settled = notificationsReducer(opened, { type: "settled" })
  const reopened = notificationsReducer(loaded(settled, 0, [item(1, true)]), { type: "opened", sending: false })
  assert.deepEqual(reopened.highlighted, [])
})
