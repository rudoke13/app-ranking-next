import assert from "node:assert/strict"
import { test } from "node:test"

import type { PositionRow } from "@/lib/domain/admin-log"
import { describeAdminAction, positionsSummary, type ActionTextInput } from "./admin-action-text"

// Tela "Histórico de ações" (spec 2026-12-04-historico-acoes-design.md, Telas).

const names: Record<number, string> = { 1: "Ana", 2: "Bia" }
const base: ActionTextInput = {
  action: "license_on",
  details: null,
  reason: null,
  target: "Fulano",
  ranking: "Masculino Geral",
  challengeId: null,
  roundMonth: null,
  nameOf: (id) => names[id] ?? `#${id}`,
}

test("positionsSummary: agrupa por diferença, sem o alvo", () => {
  const rows: PositionRow[] = [{ rankingId: 1, userId: 900, from: 18, to: null }]
  for (let p = 19; p <= 69; p++) rows.push({ rankingId: 1, userId: p, from: p, to: p - 1 })
  for (let p = 71; p <= 93; p++) rows.push({ rankingId: 1, userId: p, from: p, to: p - 2 })
  assert.equal(
    positionsSummary(rows),
    "51 jogadores subiram 1 (19º a 69º) · 23 jogadores subiram 2 (71º a 93º)"
  )
})

test("positionsSummary: singular e vazio", () => {
  assert.equal(positionsSummary([{ rankingId: 1, userId: 5, from: 13, to: 14 }]), "1 jogador desceu 1 (13º)")
  assert.equal(positionsSummary([]), null)
  assert.equal(positionsSummary([{ rankingId: 1, userId: 5, from: 13, to: null }]), null)
})

test("licença: quem e de onde saiu", () => {
  assert.deepEqual(describeAdminAction({ ...base, details: { from: 18 } }), {
    title: "Licença: Fulano entrou em licença (estava em 18º)",
    lines: [],
  })
})

test("placar editado e lançado pela equipe", () => {
  const edited = describeAdminAction({
    ...base,
    action: "challenge_result",
    target: null,
    challengeId: 812,
    details: { challengerId: 1, challengedId: 2, before: "6/4 6/3", after: "6/4 3/6 10/8" },
  })
  assert.deepEqual(edited, {
    title: "Placar editado · desafio #812 Ana × Bia",
    lines: ["antes 6/4 6/3 → depois 6/4 3/6 10/8"],
  })
  const reported = describeAdminAction({
    ...base,
    action: "challenge_result",
    target: null,
    challengeId: 812,
    details: { challengerId: 1, challengedId: 2, before: null, after: "6/4 6/3" },
  })
  assert.deepEqual(reported, { title: "Placar lançado · desafio #812 Ana × Bia", lines: ["placar 6/4 6/3"] })
})

test("ordenação manual mostra a fase, o mês e o motivo", () => {
  assert.deepEqual(
    describeAdminAction({
      ...base,
      action: "manual_order",
      target: null,
      roundMonth: "2026-11",
      reason: "troca combinada",
      details: { phase: "after_save", month: "2026-11" },
    }),
    { title: "Ordenação manual depois do Salvar · novembro/2026", lines: ["Motivo: troca combinada"] }
  )
})

test("rodada abriu e dados alterados sem valores", () => {
  assert.equal(
    describeAdminAction({ ...base, action: "round_opened", target: null, roundMonth: "2027-02" }).title,
    "Rodada de fevereiro/2027 abriu"
  )
  assert.equal(
    describeAdminAction({ ...base, action: "profile_changed", details: { fields: ["phone", "email"] } }).title,
    "Dados alterados: Fulano (telefone, e-mail)"
  )
})

test("categoria editada e configurações mostram os campos em português", () => {
  assert.deepEqual(
    describeAdminAction({ ...base, action: "category_edited", details: { name: "Feminino", fields: ["name", "is_active"] } }),
    { title: "Categoria editada: Feminino", lines: ["campos: nome, ativa"] }
  )
  assert.deepEqual(
    describeAdminAction({ ...base, action: "settings_changed", details: { fields: ["maintenance_enabled", "logo_url"] } }),
    { title: "Configurações do app alteradas (manutenção, logo)", lines: [] }
  )
})

test("desafio excluído mostra a situação em português", () => {
  assert.deepEqual(
    describeAdminAction({
      ...base,
      action: "challenge_deleted",
      challengeId: 36,
      details: { challengerId: 1, challengedId: 2, status: "scheduled" },
    }).lines,
    ["situação: pendente"]
  )
  assert.deepEqual(
    describeAdminAction({
      ...base,
      action: "challenge_deleted",
      challengeId: 36,
      details: { challengerId: 1, challengedId: 2, status: "completed", score: "6/4" },
    }).lines,
    ["situação: concluído", "placar 6/4"]
  )
})
