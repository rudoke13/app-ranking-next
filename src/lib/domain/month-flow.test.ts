import assert from "node:assert/strict"
import { test } from "node:test"

import {
  accessFromCreatedEvent,
  buildMonthEvents,
  licenseReturnFromCreatedEvent,
  closeBlockReason,
  describeMonthGames,
  saveBlockReason,
  splitPreviewRows,
  type MonthChallengeRow,
} from "./month-flow"

const row = (overrides: Partial<MonthChallengeRow>): MonthChallengeRow => ({
  id: 1,
  status: "completed",
  winner: null,
  challenger_id: 10,
  challenged_id: 20,
  challenger_games: null,
  challenged_games: null,
  challenger_walkover: false,
  challenged_walkover: false,
  challenger_position_at_challenge: 5,
  challenged_position_at_challenge: 3,
  played_at: null,
  ...overrides,
})
const options = { accessByUser: new Map<number, boolean>(), accessLimit: 30, adminCreatedIds: new Set<number>() }

test("desafio sem resultado (agendado ou aceito) vira W.O. duplo no fechamento", () => {
  const { events, autoWalkoverIds } = buildMonthEvents(
    [row({ id: 1, status: "scheduled" }), row({ id: 2, status: "accepted" })],
    options
  )
  assert.deepEqual(events.map((event) => event.result), ["double_wo", "double_wo"])
  assert.deepEqual(autoWalkoverIds, [1, 2])
})

test("desafio cancelado ou recusado fica de fora do mês", () => {
  const { events, autoWalkoverIds } = buildMonthEvents(
    [row({ id: 1, status: "cancelled" }), row({ id: 2, status: "declined" })],
    options
  )
  assert.equal(events.length, 0)
  assert.deepEqual(autoWalkoverIds, [])
})

test("concluído usa o vencedor; criado pelo admin ignora regras; acesso vem do cadastro do desafiante", () => {
  const { events } = buildMonthEvents(
    [
      row({ id: 1, winner: "challenger" }),
      row({ id: 2, challenger_games: 3, challenged_games: 8 }),
      row({ id: 3, challenger_walkover: true, challenged_walkover: true }),
    ],
    { accessByUser: new Map([[10, true]]), accessLimit: 30, adminCreatedIds: new Set([2]) }
  )
  assert.deepEqual(events.map((event) => event.result), ["challenger_win", "challenger_loss", "double_wo"])
  assert.deepEqual(events.map((event) => event.ignoreRules), [false, true, false])
  assert.equal(events[0].isAccess, true)
  assert.equal(events[0].accessLimit, 30)
  assert.equal(events[0].challengerSnapshot, 5)
  assert.deepEqual(events.map((event) => event.sourceIndex), [0, 1, 2])
})

test("salvar: recusa mês já salvo", () => {
  assert.match(
    saveBlockReason({ saved: true, violations: [], expectedOrder: [1], computedOrder: [1] }) ?? "",
    /já foi salvo/
  )
})

test("salvar: recusa com desafio fora da regra", () => {
  assert.match(
    saveBlockReason({ saved: false, violations: ["MAX_10_ACIMA: Desafio 9"], expectedOrder: [1], computedOrder: [1] }) ?? "",
    /MAX_10_ACIMA: Desafio 9/
  )
})

test("salvar: recusa se o resultado mudou desde a prévia", () => {
  assert.match(
    saveBlockReason({ saved: false, violations: [], expectedOrder: [1, 2], computedOrder: [2, 1] }) ?? "",
    /mudou desde a prévia/
  )
})

test("salvar: libera quando está tudo certo", () => {
  assert.equal(saveBlockReason({ saved: false, violations: [], expectedOrder: [1, 2], computedOrder: [1, 2] }), null)
})

test("fechar: recusa mês não salvo", () => {
  assert.match(closeBlockReason({ rankingName: "Master 45+", saved: false, changedAfterSave: [] }) ?? "", /Master 45\+.*não foi salvo/)
})

test("fechar: recusa e lista desafios alterados depois do Salvar", () => {
  assert.match(
    closeBlockReason({ rankingName: "Geral", saved: true, changedAfterSave: [776, 781] }) ?? "",
    /#776, #781/
  )
})

test("fechar: libera mês salvo sem alteração depois", () => {
  assert.equal(closeBlockReason({ rankingName: "Geral", saved: true, changedAfterSave: [] }), null)
})

test("prévia: separa quem mudou de posição (com quanto subiu ou caiu) de quem ficou igual", () => {
  const { changed, unchanged } = splitPreviewRows([
    { userId: 1, name: "A", startPosition: 1, newPosition: 1 },
    { userId: 2, name: "B", startPosition: 3, newPosition: 2 },
    { userId: 3, name: "C", startPosition: 2, newPosition: 3 },
    { userId: 4, name: "D", startPosition: null, newPosition: 4 },
  ])
  assert.deepEqual(
    changed.map((row) => [row.userId, row.delta]),
    [[2, 1], [3, -1], [4, null]]
  )
  assert.deepEqual(unchanged.map((row) => row.userId), [1])
})

// R9 (02/12/2026): o acesso do jogador acaba na rodada; o cálculo usa o que o
// desafio guardou ao ser criado, não a marcação atual do jogador.
test("acesso: usa o que o desafio guardou ao ser criado; desafio antigo usa o cadastro", () => {
  const { events } = buildMonthEvents(
    [row({ id: 1, winner: "challenged" }), row({ id: 2, winner: "challenged", challenger_id: 11 })],
    {
      accessByUser: new Map([[10, false], [11, true]]),
      accessByChallenge: new Map([[1, true]]),
      accessLimit: 30,
      adminCreatedIds: new Set<number>(),
    }
  )
  assert.deepEqual(events.map((event) => event.isAccess), [true, true])
  assert.deepEqual(events.map((event) => event.accessLimit), [30, 30])
})

test("acesso: lê a marcação do evento de criação", () => {
  assert.equal(accessFromCreatedEvent({ access: true }), true)
  assert.equal(accessFromCreatedEvent({ access: false }), false)
  assert.equal(accessFromCreatedEvent({ status: "scheduled" }), null)
  assert.equal(accessFromCreatedEvent(null), null)
})

// Revisão final (02/12/2026): o log da prévia usa nomes e a posição final de
// verdade (depois de penalidade, garantia e numeração).
test("log do mês: cada jogo com nomes e posição final", () => {
  const finals = new Map([[1, 3], [2, 4], [3, 9], [4, 2], [5, 7], [6, 8]])
  const names = new Map([[1, "Ana"], [2, "Bia"], [3, "Cris"], [4, "Duda"], [5, "Eva"], [6, "Fê"]])
  const lines = describeMonthGames(
    [
      { challengerId: 1, challengedId: 2, result: "challenger_win", isAccess: false },
      { challengerId: 3, challengedId: 4, result: "challenger_loss", isAccess: false },
      { challengerId: 5, challengedId: 6, result: "double_wo", isAccess: false },
      { challengerId: 7, challengedId: 4, result: "challenger_loss", isAccess: true },
    ],
    { finalPosition: (userId) => finals.get(userId) ?? null, nameOf: (userId) => names.get(userId) ?? `#${userId}` }
  )
  assert.deepEqual(lines, [
    "Ana venceu Bia: Ana termina em 3º e Bia em 4º.",
    "Cris perdeu para Duda: Cris termina em 9º.",
    "Eva x Fê: W.O. duplo; terminam em 7º e 8º.",
    "#7 (acesso) perdeu para Duda: #7 termina fora da numeracao.",
  ])
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R5 e R7): o jogo
// de volta guarda a marca no evento de criação, como o desafio de acesso.
test("volta da licença: lê a marca do evento de criação", () => {
  assert.equal(licenseReturnFromCreatedEvent({ license_return: true, access: false }), true)
  assert.equal(licenseReturnFromCreatedEvent({ access: true }), false)
  assert.equal(licenseReturnFromCreatedEvent({ license_return: "true" }), false)
  assert.equal(licenseReturnFromCreatedEvent(null), false)
})

test("volta da licença: o evento do mês leva a marca, inclusive no W.O. de quem volta e no jogo sem resultado", () => {
  const marked = new Set([7, 8, 9])
  const { events } = buildMonthEvents(
    [
      row({ id: 7, winner: "challenged" }),
      row({ id: 8, challenger_walkover: true }),
      row({ id: 9, status: "scheduled" }),
      row({ id: 10, winner: "challenged" }),
    ],
    { ...options, licenseReturnIds: marked }
  )
  assert.deepEqual(events.map((event) => event.result), ["challenger_loss", "challenger_loss", "double_wo", "challenger_loss"])
  assert.deepEqual(events.map((event) => event.isLicenseReturn), [true, true, true, false])
  assert.deepEqual(
    buildMonthEvents([row({ id: 7, winner: "challenged" })], options).events.map((event) => event.isLicenseReturn),
    [false]
  )
})

test("log do mês: jogo de volta da licença aparece marcado", () => {
  const lines = describeMonthGames(
    [
      { challengerId: 1, challengedId: 2, result: "challenger_loss", isAccess: false, isLicenseReturn: true },
      { challengerId: 1, challengedId: 2, result: "double_wo", isAccess: false, isLicenseReturn: true },
    ],
    { finalPosition: (userId) => (userId === 1 ? 13 : 12), nameOf: (userId) => (userId === 1 ? "Ana" : "Bia") }
  )
  assert.deepEqual(lines, [
    "Ana (volta da licença) perdeu para Bia: Ana termina em 13º.",
    "Ana x Bia (volta da licença): W.O. duplo; terminam em 13º e 12º.",
  ])
})
