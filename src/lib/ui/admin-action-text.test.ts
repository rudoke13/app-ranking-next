import assert from "node:assert/strict"
import { test } from "node:test"

import type { PositionRow } from "@/lib/domain/admin-log"
import { describeAdminAction, positionsSummary, positionsSummaryLines, type ActionTextInput } from "./admin-action-text"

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

// Ação que mexe em duas categorias (conta desativada, troca de categoria): uma
// linha por categoria, com o nome dela; quem entrou aparece pelo nome.
const RANKINGS: Record<number, string> = { 1: "Masculino Geral", 2: "Master 45+" }
const lineOpts = (mainRanking: string | null) => ({
  mainRanking,
  rankingName: (id: number) => RANKINGS[id],
  nameOf: (id: number) => (id === 900 ? "Fulano" : `#${id}`),
})
const leaving = (rankingId: number, from: number, last: number): PositionRow[] => {
  const rows: PositionRow[] = [{ rankingId, userId: 900, from, to: null }]
  for (let p = from + 1; p <= last; p++) rows.push({ rankingId, userId: p + rankingId * 1000, from: p, to: p - 1 })
  return rows
}

test("positionsSummaryLines: conta desativada em duas categorias, uma linha por categoria", () => {
  const rows = [...leaving(2, 5, 20), ...leaving(1, 40, 99)]
  assert.deepEqual(positionsSummaryLines(rows, lineOpts("Masculino Geral, Master 45+")), [
    "Masculino Geral: 59 jogadores subiram 1 (41º a 99º)",
    "Master 45+: 15 jogadores subiram 1 (6º a 20º)",
  ])
})

test("positionsSummaryLines: troca de categoria mostra quem entrou na nova", () => {
  const rows = [...leaving(1, 40, 99), { rankingId: 2, userId: 900, from: null, to: 21 }]
  assert.deepEqual(positionsSummaryLines(rows, lineOpts("Master 45+")), [
    "Masculino Geral: 59 jogadores subiram 1 (41º a 99º)",
    "Master 45+: Fulano entrou em 21º",
  ])
  // O colaborador que só vê a categoria antiga: uma linha, com o nome dela.
  assert.deepEqual(positionsSummaryLines(leaving(1, 40, 99), lineOpts("Master 45+")), [
    "Masculino Geral: 59 jogadores subiram 1 (41º a 99º)",
  ])
})

test("positionsSummaryLines: ação de uma categoria só fica como antes", () => {
  const rows = leaving(1, 18, 69)
  assert.deepEqual(positionsSummaryLines(rows, lineOpts("Masculino Geral")), [positionsSummary(rows)])
  assert.deepEqual(positionsSummaryLines([], lineOpts("Masculino Geral")), [])
  assert.deepEqual(
    positionsSummaryLines([{ rankingId: 1, userId: 900, from: null, to: 21 }], lineOpts("Masculino Geral")),
    []
  )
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

// Volta da licença pelo próprio jogador (spec 2026-12-04-volta-licenca-design.md, R8).
test("licença: volta pedida pelo jogador mostra o jeito e o desafio de volta", () => {
  const off = (details: Record<string, unknown>) => describeAdminAction({ ...base, action: "license_off", details })
  assert.deepEqual(off({ to: 13, byPlayer: true, mode: "challenge", challengeId: 812, fallback: null }), {
    title: "Licença: Fulano voltou (em 13º) · pedido pelo jogador",
    lines: ["Desafio de volta #812"],
  })
  assert.deepEqual(off({ to: 13, byPlayer: true, mode: "below", challengeId: null, fallback: null }), {
    title: "Licença: Fulano voltou (em 13º) · pedido pelo jogador",
    lines: ["Escolheu voltar 1 abaixo"],
  })
  assert.deepEqual(off({ to: 14, byPlayer: true, mode: "challenge", challengeId: null, fallback: "opponent_returning" }).lines, [
    "Sem jogo de volta: quem estava acima também voltou da licença",
  ])
  assert.deepEqual(off({ to: 14, byPlayer: true, mode: "challenge", challengeId: null, fallback: "opponent_busy" }).lines, [
    "Sem jogo de volta: quem estava acima já tinha jogo na rodada",
  ])
  assert.deepEqual(off({ to: 1, byPlayer: true, mode: "challenge", challengeId: null, fallback: "no_one_above" }).lines, [
    "Sem jogo de volta: não havia ninguém acima",
  ])
  // tirada pela equipe: como antes
  assert.deepEqual(off({ to: 13 }), { title: "Licença: Fulano voltou (em 13º)", lines: [] })
})

test("licença: volta marcada desfeita pela equipe", () => {
  const cleared = (details: Record<string, unknown>) =>
    describeAdminAction({ ...base, action: "license_return_cleared", details })
  assert.deepEqual(cleared({ mode: "challenge" }), {
    title: "Volta da licença desfeita: Fulano",
    lines: ["Tinha marcado: voltar desafiando"],
  })
  assert.deepEqual(cleared({ mode: "below" }).lines, ["Tinha marcado: voltar 1 abaixo"])
  assert.deepEqual(cleared({}).lines, [])
})

test("Restaurar mostra quantos W.O. automáticos desfez", () => {
  const restored = (ids: number[]) =>
    describeAdminAction({ ...base, action: "month_restored", roundMonth: "2026-11", details: { month: "2026-11", autoWalkoversUndone: ids } })
  assert.deepEqual(restored([1, 2]).lines, ["2 W.O. automáticos desfeitos"])
  assert.deepEqual(restored([1]).lines, ["1 W.O. automático desfeito"])
  assert.deepEqual(restored([]).lines, [])
})

test("Editar datas: diz em quais outras categorias as mesmas datas foram aplicadas", () => {
  const edited = (details: Record<string, unknown>) =>
    describeAdminAction({ ...base, action: "round_edited", roundMonth: "2027-02", details: { month: "2027-02", ...details } })
  assert.deepEqual(edited({ updatedIds: [61], othersUpdated: ["Feminino A", "Master 45+"] }).lines, [
    "mesmas datas em Feminino A, Master 45+",
  ])
  assert.deepEqual(edited({ updatedIds: [61, 62], othersUpdated: [] }).lines, ["e 1 seguinte empurrada"])
  assert.deepEqual(edited({ updatedIds: [61] }).lines, [])
})

test("Desafio criado fora da regra: os avisos aparecem no histórico", () => {
  const created = (details: Record<string, unknown>) =>
    describeAdminAction({ ...base, action: "challenge_created", challengeId: 501, details: { challengerId: 1, challengedId: 2, ...details } })
  assert.deepEqual(created({ warnings: ["Fora da regra: a rodada já foi salva."] }).lines, ["Fora da regra: a rodada já foi salva."])
  assert.deepEqual(created({ warnings: [] }).lines, [])
  assert.deepEqual(created({}).lines, [])
})
