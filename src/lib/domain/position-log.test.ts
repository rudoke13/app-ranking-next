import assert from "node:assert/strict"
import { test } from "node:test"

import {
  changeLineText,
  monthPeriodLines,
  openPeriodBlock,
  periodMonthOf,
  type LoggedChange,
  type SaveMark,
} from "./position-log"

// O que o jogador vê das mudanças da própria posição fora do resultado do mês
// (spec 2026-12-04-historico-acoes-design.md, R4). Datas em UTC, com horas que
// caem no mesmo dia em Brasília.

const at = (day: string) => new Date(`${day}T15:00:00Z`)

const change = (patch: Partial<LoggedChange> = {}): LoggedChange => ({
  at: at("2026-12-05"),
  undated: false,
  action: "license_on",
  isTarget: false,
  from: 19,
  to: 18,
  reason: null,
  ownMonth: null,
  ...patch,
})

const saves: SaveMark[] = [
  { month: "2026-10", savedAt: at("2026-11-01") },
  { month: "2026-11", savedAt: at("2026-12-01") },
]

test("changeLineText: licença de outro e do próprio jogador", () => {
  assert.equal(changeLineText(change()), "05/12 · subiu 1 (19º → 18º) · licença de um jogador acima de você")
  assert.equal(
    changeLineText(change({ isTarget: true, from: 18, to: null })),
    "05/12 · Você entrou em licença (estava em 18º)"
  )
})

test("changeLineText: volta da licença", () => {
  assert.equal(
    changeLineText(change({ action: "license_off", from: 13, to: 14 })),
    "05/12 · desceu 1 (13º → 14º) · volta da licença de um jogador"
  )
})

test("changeLineText: saída, pedido de saída aprovado e troca de categoria", () => {
  for (const action of ["member_removed", "removal_approved", "member_moved"] as const) {
    assert.equal(
      changeLineText(change({ action })),
      "05/12 · subiu 1 (19º → 18º) · saída de um jogador acima de você",
      action
    )
  }
})

test("changeLineText: conta desativada não aparece para o próprio jogador", () => {
  assert.equal(changeLineText(change({ action: "account_deactivated", isTarget: true, from: 18, to: null })), null)
  assert.equal(
    changeLineText(change({ action: "account_deactivated" })),
    "05/12 · subiu 1 (19º → 18º) · um jogador acima de você ficou inativo"
  )
})

test("changeLineText: ordenação manual mostra o motivo", () => {
  assert.equal(
    changeLineText(change({ action: "manual_order", reason: "troca combinada" })),
    "05/12 · subiu 1 (19º → 18º) · ajuste da administração: troca combinada"
  )
})

test("changeLineText: cadastro do próprio jogador na categoria", () => {
  assert.equal(
    changeLineText(change({ action: "member_added", isTarget: true, from: null, to: 20 })),
    "05/12 · Você entrou no ranking em 20º"
  )
})

test("changeLineText: Salvar, Fechar mês e Restaurar não aparecem", () => {
  for (const action of ["month_saved", "month_closed", "month_restored"] as const) {
    assert.equal(changeLineText(change({ action })), null, action)
  }
})

test("changeLineText: registro inicial sem data", () => {
  assert.equal(
    changeLineText(change({ undated: true })),
    "subiu 1 (19º → 18º) · licença de um jogador acima de você"
  )
})

test("periodMonthOf: entre dois Salvar; depois do último, aberto; ownMonth decide", () => {
  assert.equal(periodMonthOf(change({ at: at("2026-11-15") }), saves), "2026-11")
  assert.equal(periodMonthOf(change(), saves), null)
  assert.equal(periodMonthOf(change({ ownMonth: "2026-11" }), saves), "2026-11")
})

const lastSave = { month: "2026-11", endPosition: 19 }

test("openPeriodBlock: diferença real no título e uma linha", () => {
  assert.deepEqual(openPeriodBlock({ lastSave, current: 18, changes: [change()], saves }), {
    title: "Depois de novembro: subiu 1 (19º → 18º)",
    lines: ["05/12 · subiu 1 (19º → 18º) · licença de um jogador acima de você"],
  })
})

test("openPeriodBlock: linhas que não fecham a diferença ganham 'Outra mudança sem registro'", () => {
  const block = openPeriodBlock({ lastSave, current: 17, changes: [change()], saves })
  assert.equal(block?.title, "Depois de novembro: subiu 2 (19º → 17º)")
  assert.equal(block?.lines.at(-1), "Outra mudança sem registro")
  assert.equal(block?.lines.length, 2)
})

test("openPeriodBlock: subiu 1 e desceu 1 → mesma posição", () => {
  const block = openPeriodBlock({
    lastSave,
    current: 19,
    changes: [
      change(),
      change({ action: "license_off", at: at("2026-12-06"), from: 18, to: 19 }),
    ],
    saves,
  })
  assert.equal(block?.title, "Depois de novembro: mesma posição (19º)")
  assert.equal(block?.lines.length, 2)
})

test("openPeriodBlock: jogador em licença agora", () => {
  const block = openPeriodBlock({
    lastSave,
    current: null,
    changes: [change({ isTarget: true, from: 19, to: null })],
    saves,
  })
  assert.deepEqual(block, {
    title: "Depois de novembro: em licença",
    lines: ["05/12 · Você entrou em licença (estava em 19º)"],
  })
})

test("openPeriodBlock: sem linhas e sem diferença, não aparece", () => {
  assert.equal(openPeriodBlock({ lastSave, current: 19, changes: [], saves }), null)
  // Mudança de um mês já salvo não entra no período aberto.
  assert.equal(
    openPeriodBlock({ lastSave, current: 19, changes: [change({ at: at("2026-11-15") })], saves }),
    null
  )
})

test("openPeriodBlock: categoria ainda sem Salvar mostra as linhas sem a conta", () => {
  assert.deepEqual(openPeriodBlock({ lastSave: null, current: 5, changes: [change()], saves: [] }), {
    title: "Mudanças na sua posição",
    lines: ["05/12 · subiu 1 (19º → 18º) · licença de um jogador acima de você"],
  })
})

test("openPeriodBlock: usa só as mudanças que recebe (o loader separa por categoria)", () => {
  // Jogador em duas categorias: as mudanças da outra não chegam aqui, e a
  // diferença real sem linha vira "Outra mudança sem registro", nunca um motivo inventado.
  const block = openPeriodBlock({ lastSave, current: 18, changes: [], saves })
  assert.deepEqual(block, {
    title: "Depois de novembro: subiu 1 (19º → 18º)",
    lines: ["Outra mudança sem registro"],
  })
})

test("monthPeriodLines: antes e durante a rodada; o que é do período seguinte fica de fora", () => {
  const result = monthPeriodLines({
    month: "2026-11",
    startPhotoAt: at("2026-11-05"),
    changes: [
      change({ at: at("2026-11-03") }),
      change({ at: at("2026-11-10"), action: "license_off", from: 18, to: 19 }),
      change({ at: at("2026-12-05") }),
    ],
    saves,
  })
  assert.deepEqual(result, {
    beforeRound: ["03/11 · subiu 1 (19º → 18º) · licença de um jogador acima de você"],
    duringRound: ["10/11 · desceu 1 (18º → 19º) · volta da licença de um jogador"],
  })
})

test("monthPeriodLines: ordenação manual antes do Salvar muda o início do mês", () => {
  const result = monthPeriodLines({
    month: "2026-11",
    startPhotoAt: at("2026-11-05"),
    changes: [change({ at: at("2026-11-20"), action: "manual_order", reason: "troca combinada" })],
    saves,
  })
  assert.deepEqual(result, {
    beforeRound: ["20/11 · subiu 1 (19º → 18º) · ajuste da administração: troca combinada"],
    duringRound: [],
  })
})

// Revisão final: quem estava de licença no fim do mês aparece no fim da foto (o
// Salvar grava os ativos e depois os de licença).
test("openPeriodBlock: de licença desde antes do Salvar, sem registro → sem bloco", () => {
  assert.equal(openPeriodBlock({ lastSave: { month: "2026-11", endPosition: 93 }, current: null, changes: [], saves }), null)
})

test("openPeriodBlock: volta de uma licença anterior ao Salvar → 'agora em Nº', sem conta", () => {
  const block = openPeriodBlock({
    lastSave: { month: "2026-11", endPosition: 93 },
    current: 19,
    changes: [change({ action: "license_off", isTarget: true, at: at("2026-12-10"), from: null, to: 19 })],
    saves,
  })
  assert.deepEqual(block, {
    title: "Depois de novembro: agora em 19º",
    lines: ["10/12 · Você voltou da licença (em 19º)"],
  })
})

test("openPeriodBlock: entrou e voltou da licença no período → a sequência fecha, sem 'Outra mudança'", () => {
  const block = openPeriodBlock({
    lastSave: { month: "2026-11", endPosition: 18 },
    current: 19,
    changes: [
      change({ isTarget: true, from: 18, to: null }),
      change({ action: "license_off", isTarget: true, at: at("2026-12-10"), from: null, to: 19 }),
    ],
    saves,
  })
  assert.deepEqual(block, {
    title: "Depois de novembro: desceu 1 (18º → 19º)",
    lines: ["05/12 · Você entrou em licença (estava em 18º)", "10/12 · Você voltou da licença (em 19º)"],
  })
})

// Volta da licença sem o jogo de volta (spec 2026-12-04-volta-licenca-design.md, R5):
// o aviso a quem voltou fica na linha do próprio registro.
test("changeLineText: volta da licença sem o jogo de volta diz por quê", () => {
  const back = (returnNote: LoggedChange["returnNote"]) =>
    changeLineText(change({ action: "license_off", isTarget: true, from: null, to: 14, returnNote }))
  assert.equal(back("opponent_busy"), "05/12 · Você voltou da licença (em 14º), sem o jogo de volta: quem estava acima já tinha jogo na rodada")
  assert.equal(back("opponent_returning"), "05/12 · Você voltou da licença (em 14º), sem o jogo de volta: quem estava acima também voltou da licença")
  assert.equal(back("no_one_above"), "05/12 · Você voltou da licença (em 14º), sem o jogo de volta: não havia ninguém acima")
  assert.equal(back(null), "05/12 · Você voltou da licença (em 14º)")
})
