import assert from "node:assert/strict"
import { test } from "node:test"

import { adminPanelView, type PanelCategoryInput } from "./admin-panel"

// Painel do admin (pedido do usuário, 06/12/2026): o que precisa de atenção e
// uma linha por categoria. Horários em Brasília (UTC-3).
const now = new Date("2026-12-10T15:00:00Z")

const category = (overrides: Partial<PanelCategoryInput> = {}): PanelCategoryInput => ({
  summary: {
    id: 1,
    name: "Masculino Geral",
    roundMonth: "2026-12",
    roundLabel: "12ª rodada de 2026 · dezembro",
    activePlayers: 40,
    pendingCount: 3,
  },
  open: { label: "12ª rodada de 2026 · dezembro", closesAt: new Date("2026-12-20T02:59:00Z") },
  next: null,
  ...overrides,
})

test("Painel: sem nada pendente, a lista fica vazia", () => {
  const view = adminPanelView({ categories: [category()], pendingRemovals: 0, now })
  assert.deepEqual(view.pending, [])
})

test("Painel: pedidos de saída esperando resposta (só admin)", () => {
  assert.deepEqual(adminPanelView({ categories: [], pendingRemovals: 1, now }).pending, [
    { text: "1 pedido de saída esperando resposta", href: "/admin/notificacoes" },
  ])
  assert.deepEqual(adminPanelView({ categories: [], pendingRemovals: 3, now }).pending, [
    { text: "3 pedidos de saída esperando resposta", href: "/admin/notificacoes" },
  ])
  // Colaborador: não vê os pedidos.
  assert.deepEqual(adminPanelView({ categories: [], pendingRemovals: null, now }).pending, [])
})

test("Painel: rodada aberta com o prazo vencido pede o Fechar no Ranking", () => {
  const view = adminPanelView({
    categories: [category({ open: { label: "12ª rodada de 2026 · dezembro", closesAt: new Date("2026-12-09T02:59:00Z") } })],
    pendingRemovals: 0,
    now,
  })
  assert.deepEqual(view.pending, [
    {
      text: "Masculino Geral: o prazo da 12ª rodada de 2026 · dezembro terminou em 08/12 às 23:59. Falta fechar a rodada.",
      href: "/ranking?categoria=1",
    },
  ])
})

test("Painel: próxima rodada atrasada pede ajuste das datas em Rodadas", () => {
  const view = adminPanelView({
    categories: [
      category({
        open: null,
        summary: { id: 2, name: "Feminino A", roundMonth: null, roundLabel: null, activePlayers: 20, pendingCount: 0 },
        next: { label: "1ª rodada de 2027 · janeiro", opensAt: new Date("2026-12-01T11:00:00Z"), state: "atrasada" },
      }),
    ],
    pendingRemovals: 0,
    now,
  })
  assert.deepEqual(view.pending, [
    {
      text: "Feminino A: a 1ª rodada de 2027 · janeiro está atrasada (o ponto azul já passou). Ajuste as datas em Rodadas.",
      href: "/admin/rodadas",
    },
  ])
})

test("Painel: linha da categoria com a rodada atual e a próxima", () => {
  const view = adminPanelView({
    categories: [
      category({
        next: { label: "1ª rodada de 2027 · janeiro", opensAt: new Date("2027-01-05T11:00:00Z"), state: "programada" },
      }),
      category({
        open: null,
        summary: { id: 4, name: "Feminino B", roundMonth: null, roundLabel: null, activePlayers: 1, pendingCount: 0 },
        next: null,
      }),
    ],
    pendingRemovals: 0,
    now,
  })
  assert.deepEqual(view.categories, [
    {
      id: 1,
      name: "Masculino Geral",
      summary: "12ª rodada de 2026 · dezembro · aberta · 40 jogadores · 3 jogos sem resultado",
      next: "Próxima: 1ª rodada de 2027 · janeiro · abre em 05/01 às 08:00",
      href: "/ranking?categoria=1",
    },
    {
      id: 4,
      name: "Feminino B",
      summary: "sem rodada aberta · 1 jogador · nenhum jogo sem resultado",
      next: "Próxima: nenhuma programada",
      href: "/ranking?categoria=4",
    },
  ])
})

test("Painel: a pendência de prazo vem antes da de datas, na ordem das categorias", () => {
  const view = adminPanelView({
    categories: [
      category({ open: { label: "12ª rodada de 2026 · dezembro", closesAt: new Date("2026-12-01T02:59:00Z") } }),
      category({
        summary: { id: 3, name: "Master 45+", roundMonth: null, roundLabel: null, activePlayers: 10, pendingCount: 0 },
        open: null,
        next: { label: "1ª rodada de 2027 · janeiro", opensAt: new Date("2026-12-01T11:00:00Z"), state: "atrasada" },
      }),
    ],
    pendingRemovals: 2,
    now,
  })
  assert.deepEqual(
    view.pending.map((item) => item.href),
    ["/admin/notificacoes", "/ranking?categoria=1", "/admin/rodadas"]
  )
})

// Pedido do usuário (06/12/2026): o colaborador não muda datas (só o admin);
// a pendência dele diz para avisar o admin.
test("Painel do colaborador: rodada atrasada pede para avisar o admin", () => {
  const view = adminPanelView({
    categories: [
      category({
        open: null,
        summary: { id: 2, name: "Feminino A", roundMonth: null, roundLabel: null, activePlayers: 20, pendingCount: 0 },
        next: { label: "1ª rodada de 2027 · janeiro", opensAt: new Date("2026-12-01T11:00:00Z"), state: "atrasada" },
      }),
    ],
    pendingRemovals: null,
    canEditRounds: false,
    now,
  })
  assert.deepEqual(view.pending, [
    {
      text: "Feminino A: a 1ª rodada de 2027 · janeiro está atrasada (o ponto azul já passou). Avise o admin para ajustar as datas.",
      href: "/admin/rodadas",
    },
  ])
})
