import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import {
  desafiosView,
  onlyMineEmptyApplies,
  onlyMineEmptyText,
  summaryCards,
  visibleChallenges,
  type SummaryChallenge,
} from "./challenge-summary"

// Item 4.1 (spec 2026-12-03-bloco4-design.md): cartões dos Desafios com os
// números do próprio jogador e o filtro "Só os meus".

const VIEWER = 68

const game = (overrides: Partial<SummaryChallenge> = {}): SummaryChallenge => ({
  status: "completed",
  winner: null,
  isViewerChallenge: false,
  viewerRole: null,
  challenger: { id: 1 },
  challenged: { id: 2 },
  challengerGames: null,
  challengedGames: null,
  challengerTiebreak: null,
  challengedTiebreak: null,
  challengerWalkover: false,
  challengedWalkover: false,
  challengerRetired: false,
  challengedRetired: false,
  ...overrides,
})

const mine = (role: "challenger" | "challenged", overrides: Partial<SummaryChallenge> = {}) =>
  game({
    isViewerChallenge: true,
    viewerRole: role,
    challenger: { id: role === "challenger" ? VIEWER : 1 },
    challenged: { id: role === "challenged" ? VIEWER : 1 },
    ...overrides,
  })

const values = (cards: ReturnType<typeof summaryCards>) =>
  Object.fromEntries(cards.map((card) => [card.key, card.value]))

test("resumo do jogador: só os jogos dele, vitória e derrota pelo lado dele", () => {
  const items = [
    // desafiado que vence: vitória
    mine("challenged", { challengerGames: 3, challengedGames: 6 }),
    // desafiante que perde: derrota
    mine("challenger", { challengerGames: 2, challengedGames: 6 }),
    // jogo de outros: não conta
    game({ challengerGames: 6, challengedGames: 1 }),
  ]
  const cards = summaryCards(items, "mine")
  assert.deepEqual(values(cards), { games: 2, pending: 0, wins: 1, losses: 1 })
  assert.deepEqual(
    cards.map((card) => [card.label, card.hint]),
    [
      ["Meus jogos", "Seus jogos concluídos"],
      ["Pendentes", "Seus desafios marcados"],
      ["Vitórias", "Seus resultados"],
      ["Derrotas", "Seus resultados"],
    ]
  )
})

test("resumo do jogador: W.O. duplo é jogo, não derrota; pendentes = marcados ou aceitos", () => {
  const items = [
    mine("challenger", { challengerWalkover: true, challengedWalkover: true }),
    mine("challenged", { status: "scheduled" }),
    mine("challenger", { status: "accepted" }),
    mine("challenger", { status: "cancelled" }),
    // W.O. do adversário: vitória
    mine("challenged", { challengerWalkover: true }),
  ]
  assert.deepEqual(values(summaryCards(items, "mine")), { games: 2, pending: 2, wins: 1, losses: 0 })
})

test("resumo do admin: Concluídos, Pendentes, W.O., W.O. duplo e Desistências (6.10)", () => {
  const items = [
    game({ challengerGames: 6, challengedGames: 2 }),
    game({ challengerGames: 1, challengedGames: 6 }),
    mine("challenger", { challengerGames: 6, challengedGames: 0 }),
    game({ winner: "challenger", challengedWalkover: true }),
    game({ challengerWalkover: true, challengedWalkover: true }),
    game({ winner: "challenged", challengerRetired: true }),
    game({ status: "scheduled" }),
    game({ status: "cancelled" }),
  ]
  const cards = summaryCards(items, "club")
  assert.deepEqual(
    cards.map((card) => [card.label, card.value]),
    [
      ["Concluídos", 6],
      ["Pendentes", 1],
      ["W.O.", 1],
      ["W.O. duplo", 1],
      ["Desistências", 1],
    ]
  )
  assert.deepEqual(
    cards.map((card) => card.key),
    ["done", "pending", "wo", "double_wo", "retired"]
  )
})

test("tela Desafios: 5 cartões do admin numa linha e ícone para cada um (forma)", () => {
  const client = readFileSync(new URL("../../components/challenges/DesafiosClient.tsx", import.meta.url), "utf8")
  assert.match(client, /lg:grid-cols-5/)
  for (const key of ["done:", "wo:", "double_wo:", "retired:"]) {
    assert.ok(client.includes(key), `falta o ícone de "${key}"`)
  }
})

test("Só os meus filtra a lista; Todos mostra tudo", () => {
  const items = [game(), mine("challenger"), game()]
  assert.deepEqual(visibleChallenges(items, true), [items[1]])
  assert.deepEqual(visibleChallenges(items, false), items)
})

test("Só os meus sem desafio no mês", () => {
  assert.deepEqual(onlyMineEmptyText("novembro de 2026"), {
    title: "Você não tem desafio em novembro de 2026",
    description: 'Toque em "Todos" para ver os jogos da sua categoria.',
  })
})

// Revisão final: o spec diz "admin (e colaborador) não vê o botão e vê o
// clube". A tela decidia pelo isAdmin, que é só do admin.
test("equipe (admin ou colaborador) vê o clube e não vê Só os meus; jogador vê os dele", () => {
  assert.deepEqual(desafiosView(true, true), { cards: "club", showSwitch: false, onlyMine: false })
  assert.deepEqual(desafiosView(false, true), { cards: "mine", showSwitch: true, onlyMine: true })
  assert.deepEqual(desafiosView(false, false), { cards: "mine", showSwitch: true, onlyMine: false })
  // Antes de a tela saber quem está vendo (carregando): sem botão e sem filtro.
  assert.deepEqual(desafiosView(null, true), { cards: "club", showSwitch: false, onlyMine: false })
})

test("a tela Desafios decide pela equipe (isStaff) que a API manda", () => {
  const client = readFileSync(
    new URL("../../components/challenges/DesafiosClient.tsx", import.meta.url),
    "utf8"
  )
  assert.match(client, /desafiosView\(isStaff, onlyMine\)/)
  assert.doesNotMatch(client, /isAdmin \? "club"/)
  assert.doesNotMatch(client, /!isAdmin && onlyMine/)
  assert.match(
    client,
    /onlyMineEmptyApplies\(\{\s*onlyMine: view\.onlyMine,\s*total: deferredChallenges\.length,\s*statusFilter,?\s*\}\)/
  )
  const api = readFileSync(new URL("../../app/api/challenges/route.ts", import.meta.url), "utf8")
  // As três respostas do GET levam isAdmin e isStaff juntos.
  assert.equal(api.match(/\.\.\.viewerFlags/g)?.length, 3)
  assert.match(api, /const viewerFlags = \{ isAdmin, isStaff: viewerIsStaff \}/)
})

// Revisão final: com um filtro de status (ex.: Concluídos), "Você não tem
// desafio em <mês>" pode ser falso (ele tem um pendente). Aí vale o texto geral.
test("Só os meus vazio: o texto do mês só vale sem filtro de status", () => {
  assert.equal(onlyMineEmptyApplies({ onlyMine: true, total: 3, statusFilter: "all" }), true)
  assert.equal(onlyMineEmptyApplies({ onlyMine: true, total: 3, statusFilter: "completed" }), false)
  assert.equal(onlyMineEmptyApplies({ onlyMine: true, total: 0, statusFilter: "all" }), false)
  assert.equal(onlyMineEmptyApplies({ onlyMine: false, total: 3, statusFilter: "all" }), false)
})
