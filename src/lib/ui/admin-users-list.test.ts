import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import {
  deleteChallengeConfirm,
  filterAdminUsers,
  pageOf,
  removeMembershipConfirm,
  USER_SITUATIONS,
} from "./admin-users-list"

// Admin → Usuários (spec 2026-12-04-blocos-6-7, 6.6).
const membership = (rankingId: number, flags: Partial<{ isSuspended: boolean; isBluePoint: boolean; isAccessChallenge: boolean }> = {}) => ({
  rankingId,
  isSuspended: false,
  isBluePoint: false,
  isAccessChallenge: false,
  ...flags,
})

const users = [
  { id: 1, name: "Ana Souza", email: "ana@t.local", memberships: [membership(1, { isBluePoint: true }), membership(3, { isSuspended: true })] },
  { id: 2, name: "Bruno Lima", email: "bruno@t.local", memberships: [membership(1, { isSuspended: true })] },
  { id: 3, name: "Carla Dias", email: "carla@t.local", memberships: [membership(2, { isAccessChallenge: true })] },
  { id: 4, name: "Davi Rocha", email: "davi@t.local", memberships: [] },
  { id: 5, name: "Ana Paula", email: "paula@t.local", memberships: [membership(1)] },
]

const ids = (list: Array<{ id: number }>) => list.map((user) => user.id)

test("situação vale na categoria escolhida", () => {
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 1, situation: "licenca" })), [2])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 3, situation: "licenca" })), [1])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 1, situation: "ponto_azul" })), [1])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 1, situation: "ativo" })), [1, 5])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 2, situation: "acesso" })), [3])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 1, situation: "todos" })), [1, 2, 5])
})

test("sem categoria escolhida: qualquer inscrição conta", () => {
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: null, situation: "licenca" })), [1, 2])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: null, situation: "todos" })), [1, 2, 3, 4, 5])
})

test("sem categoria (situação) ignora a categoria escolhida e traz quem não tem inscrição", () => {
  assert.deepEqual(ids(filterAdminUsers(users, { query: "", rankingId: 1, situation: "sem_categoria" })), [4])
})

test("busca por nome junto com os filtros", () => {
  assert.deepEqual(ids(filterAdminUsers(users, { query: "ana", rankingId: 1, situation: "todos" })), [1, 5])
  assert.deepEqual(ids(filterAdminUsers(users, { query: " ANA ", rankingId: 1, situation: "ponto_azul" })), [1])
  assert.deepEqual(ids(filterAdminUsers(users, { query: "bruno@", rankingId: null, situation: "todos" })), [2])
})

test("situações na ordem da tela", () => {
  assert.deepEqual(USER_SITUATIONS.map((item) => item.value), ["todos", "ativo", "licenca", "acesso", "ponto_azul", "sem_categoria"])
})

test("páginas de 25", () => {
  const items = Array.from({ length: 196 }, (_, index) => index + 1)
  const first = pageOf(items, 1)
  assert.equal(first.label, "1–25 de 196")
  assert.equal(first.pages, 8)
  assert.deepEqual(first.items, items.slice(0, 25))
  const last = pageOf(items, 9)
  assert.equal(last.page, 8)
  assert.equal(last.label, "176–196 de 196")
  assert.equal(pageOf(items, 0).page, 1)
  const empty = pageOf([], 3)
  assert.deepEqual({ label: empty.label, page: empty.page, pages: empty.pages, items: empty.items }, { label: "0 de 0", page: 1, pages: 1, items: [] })
})

test("confirmações com o nome do jogador e a categoria", () => {
  assert.deepEqual(removeMembershipConfirm("Fulano", "Masculino Geral"), {
    title: "Remover do ranking?",
    description: "Remover Fulano do Masculino Geral? Quem está abaixo sobe 1 posição.",
  })
  assert.deepEqual(removeMembershipConfirm("Fulano", "Masculino Geral", false), {
    title: "Remover do ranking?",
    description: "Remover Fulano do Masculino Geral? Ele está de licença: ninguém muda de posição.",
  })
  assert.deepEqual(deleteChallengeConfirm("Fulano", "Masculino Geral", 49), {
    title: "Excluir o desafio?",
    description: "Excluir definitivamente o desafio #49 de Fulano no Masculino Geral?",
  })
})

test("tela de Usuários: filtros, páginas, menu Ações e Ferramentas (forma)", () => {
  const page = readFileSync(new URL("../../app/(app)/admin/usuarios/page.tsx", import.meta.url), "utf8")
  for (const text of ["filterAdminUsers(", "pageOf(", "<ActionsMenu", "Ferramentas", "Licença", "removeMembershipConfirm(", "deleteChallengeConfirm("]) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
  for (const gone of ["Vinculos", "permissoes", "Licenca"]) {
    assert.equal(page.includes(gone), false, `ainda tem "${gone}"`)
  }
  const menu = readFileSync(new URL("../../components/admin/ActionsMenu.tsx", import.meta.url), "utf8")
  assert.match(menu, /"Escape"/)
  assert.match(menu, /mousedown/)
})
