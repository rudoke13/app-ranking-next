import assert from "node:assert/strict"
import { test } from "node:test"

import type { CrossedPlayer, OwnGame, PositionChange } from "@/lib/domain/position-change"

import { describePositionChange, playerFullName, ruleHref } from "./position-change-text"

// Textos aprovados em 03/12/2026 (docs/superpowers/specs/2026-12-03-explicacao-posicao-design.md
// e, com limite de queda, nome e sobrenome e regras, 2026-12-03-historico-jogador-design.md).
// Sem "você": a janela do Ranking mostra a explicação de outros jogadores.
const names: Record<number, string> = { 1: "Ana Souza", 2: "Bia Lima", 3: "Carla Dias", 4: "Duda Reis" }
const nameOf = (userId: number) => names[userId] ?? `J${userId}`
type Context = Parameters<typeof describePositionChange>[1]
const context: Context = { nameOf, penaltyReasons: [], month: "2026-11", lastPosition: 40, maxPositionsUp: 10 }
const change = (overrides: Partial<PositionChange> = {}): PositionChange => ({
  userId: 9,
  startPosition: 15,
  endPosition: 17,
  ownGames: [],
  passedAhead: [],
  fellBehind: [],
  movedWithoutGame: false,
  ...overrides,
})
const game = (overrides: Partial<OwnGame> = {}): OwnGame => ({
  role: "challenger",
  opponentId: 1,
  opponentStart: 12,
  outcome: "lost",
  retired: false,
  access: null,
  licenseReturn: false,
  ...overrides,
})
const own = (overrides: Partial<PositionChange>, extra: Partial<Context> = {}) =>
  describePositionChange(change(overrides), { ...context, ...extra }).own

test("resumo: caiu, subiu, manteve e entrou", () => {
  const fell = describePositionChange(change(), context)
  assert.equal(fell.summary, "Começou em 15º e terminou em 17º (caiu 2)")
  assert.equal(fell.delta, -2)
  const rose = describePositionChange(change({ startPosition: 20, endPosition: 14 }), context)
  assert.equal(rose.summary, "Começou em 20º e terminou em 14º (subiu 6)")
  assert.equal(rose.delta, 6)
  const kept = describePositionChange(change({ endPosition: 15 }), context)
  assert.equal(kept.summary, "Manteve a posição: 15º")
  assert.equal(kept.delta, 0)
  const entered = describePositionChange(change({ startPosition: null, endPosition: 40 }), context)
  assert.equal(entered.summary, "Entrou no ranking neste mês, em 40º")
  assert.equal(entered.delta, null)
})

test("não jogou e mudança sem jogo", () => {
  assert.deepEqual(own({}), [{ text: "Não jogou neste mês.", rules: [] }])
  const moved = describePositionChange(change({ endPosition: 100, movedWithoutGame: true }), context)
  assert.deepEqual(moved.own, [
    { text: "Mudança sem jogo no mês (licença ou ajuste da administração).", rules: ["7.9"] },
  ])
  assert.deepEqual(moved.passedAhead, { items: [], more: 0 })
})

test("desafiante perdeu: distância, limite de queda e regra 7.4", () => {
  assert.deepEqual(own({ ownGames: [game()], endPosition: 18 }), [
    {
      text: "Desafiou Ana Souza (12º), 3 posições acima, e perdeu: podia cair até o 18º (limite de queda).",
      rules: ["7.4"],
    },
  ])
  assert.deepEqual(own({ ownGames: [game({ opponentStart: 14 })], endPosition: 16 }), [
    {
      text: "Desafiou Ana Souza (14º), 1 posição acima, e perdeu: podia cair até o 16º (limite de queda).",
      rules: ["7.4"],
    },
  ])
  assert.deepEqual(own({ ownGames: [game({ retired: true })], endPosition: 18 }), [
    {
      text: "Desafiou Ana Souza (12º), 3 posições acima, e perdeu por desistência: podia cair até o 18º (limite de queda).",
      rules: ["7.4"],
    },
  ])
  assert.deepEqual(own({ ownGames: [game({ outcome: "walkover_given" })], endPosition: 18 }), [
    {
      text: "Não compareceu contra Ana Souza (12º), 3 posições acima (W.O.): podia cair até o 18º (limite de queda).",
      rules: ["7.4"],
    },
  ])
})

test("caiu menos que o limite: regra 7.3 e o título de quem ficou atrás", () => {
  const fellBehind: CrossedPlayer[] = [
    { userId: 2, startPosition: 13, reason: { kind: "lost_defense", opponentId: 3 } },
  ]
  const text = describePositionChange(change({ ownGames: [game()], endPosition: 17, fellBehind }), context)
  assert.deepEqual(text.own[0].rules, ["7.4", "7.3"])
  assert.equal(text.fellBehind.title, "Caiu menos que o limite porque ficaram atrás:")
  assert.deepEqual(text.fellBehind.items, ["Bia Lima (era 13º) perdeu a posição para Carla Dias"])
  // sem ter perdido como desafiante, o título de sempre
  const other = describePositionChange(change({ fellBehind }), context)
  assert.equal(other.fellBehind.title, "Caíram para trás:")
})

test("exceções: 1 abaixo do limite (7.4), acesso (7.1) e subiu junto com a fila (7.6)", () => {
  assert.deepEqual(own({ ownGames: [game()], endPosition: 19 }), [
    {
      text: "Desafiou Ana Souza (12º), 3 posições acima, e perdeu: podia cair até o 18º (limite de queda).",
      rules: ["7.4"],
    },
    { text: "Terminou 1 abaixo do limite: outro jogador que perdeu tinha ranking melhor.", rules: ["7.4"] },
  ])
  assert.deepEqual(own({ ownGames: [game()], endPosition: 40 }), [
    {
      text: "Desafiou Ana Souza (12º) num desafio de acesso e perdeu: foi para o último lugar.",
      rules: ["7.1"],
    },
  ])
  assert.deepEqual(own({ ownGames: [game()], endPosition: 14 }), [
    {
      text: "Desafiou Ana Souza (12º), 3 posições acima, e perdeu: podia cair até o 18º (limite de queda).",
      rules: ["7.4"],
    },
    {
      text: "Subiu junto com a fila: quem caiu para trás tinha ranking pior e quem venceu não podia passá-lo.",
      rules: ["7.6"],
    },
  ])
  // com penalidade, a queda extra é dela: sem "1 abaixo" e sem "acesso"
  assert.deepEqual(own({ ownGames: [game({ outcome: "walkover_given" })], endPosition: 40 }, { penaltyReasons: ["consecutive"] }), [
    {
      text: "Não compareceu contra Ana Souza (12º), 3 posições acima (W.O.): podia cair até o 18º (limite de queda).",
      rules: ["7.4"],
    },
    { text: "Perdeu 10 posições pela penalidade de W.O. (2 seguidos).", rules: ["7.8"] },
  ])
})

test("desafio de acesso perdido: pela marca gravada no desafio; sem marca, pela distância acima do limite normal", () => {
  const accessLine = (who: string) => ({
    text: `Desafiou ${who} num desafio de acesso e perdeu: foi para o último lugar.`,
    rules: ["7.1"],
  })
  // jogador novo no fim da lista: início + distância passa do último lugar
  assert.deepEqual(
    own({ startPosition: 44, endPosition: 46, ownGames: [game({ opponentStart: 30, access: true })] }, { lastPosition: 46 }),
    [accessLine("Ana Souza (30º)")]
  )
  // desafio antigo, sem a marca: 14 posições acima só no acesso
  assert.deepEqual(
    own({ startPosition: 44, endPosition: 46, ownGames: [game({ opponentStart: 30 })] }, { lastPosition: 46 }),
    [accessLine("Ana Souza (30º)")]
  )
  // licenciados no fim da foto: o último ativo não é a maior posição
  assert.deepEqual(own({ ownGames: [game({ access: true })], endPosition: 40 }, { lastPosition: 42 }), [
    accessLine("Ana Souza (12º)"),
  ])
  // marca gravada dizendo que não era acesso: nada de "último lugar"
  assert.match(own({ ownGames: [game({ access: false })], endPosition: 40 })[0].text, /podia cair até o 18º/)
  // W.O. no desafio de acesso
  assert.deepEqual(own({ ownGames: [game({ outcome: "walkover_given", access: true })], endPosition: 40 }), [
    {
      text: "Não compareceu contra Ana Souza (12º) num desafio de acesso (W.O.): foi para o último lugar.",
      rules: ["7.1"],
    },
  ])
  // entrou no meio do mês e perdeu o acesso
  assert.deepEqual(own({ startPosition: null, endPosition: 40, ownGames: [game({ access: true })] }), [
    accessLine("Ana Souza (12º)"),
  ])
  // entrou no meio do mês, sem limite de queda: só o fato, sem link da 7.4
  assert.deepEqual(own({ startPosition: null, endPosition: 40, ownGames: [game({ access: false })] }), [
    { text: "Desafiou Ana Souza (12º) e perdeu.", rules: [] },
  ])
})

test("outros jogos próprios", () => {
  assert.deepEqual(own({ ownGames: [game({ outcome: "double_walkover" })], endPosition: 16 }), [
    { text: "W.O. duplo com Ana Souza: podia cair até o 16º.", rules: ["7.4"] },
  ])
  assert.deepEqual(own({ ownGames: [game({ outcome: "won" })], endPosition: 12 }), [
    { text: "Desafiou Ana Souza (12º) e venceu.", rules: ["7.1"] },
  ])
  assert.deepEqual(own({ ownGames: [game({ role: "challenged", opponentStart: 18, outcome: "won" })], endPosition: 15 }), [
    { text: "Defendeu a posição contra Ana Souza (18º) e venceu.", rules: [] },
  ])
  assert.deepEqual(own({ ownGames: [game({ role: "challenged", opponentStart: 18, outcome: "lost" })], endPosition: 16 }), [
    { text: "Defendeu a posição contra Ana Souza (18º) e perdeu: fica atrás de quem o venceu.", rules: ["7.7"] },
  ])
  assert.deepEqual(own({ ownGames: [game({ role: "challenged", opponentStart: 18, outcome: "walkover_given" })], endPosition: 16 }), [
    { text: "Não compareceu contra Ana Souza (W.O.): fica atrás de quem o venceu.", rules: ["7.7"] },
  ])
  assert.deepEqual(own({ ownGames: [game({ outcome: "walkover_received" })], endPosition: 12 }), [
    { text: "Ana Souza (12º) não compareceu (vitória por W.O.).", rules: ["7.1"] },
  ])
  assert.deepEqual(own({ ownGames: [game({ role: "challenged", opponentStart: 18, outcome: "walkover_received" })], endPosition: 15 }), [
    { text: "Ana Souza (18º) não compareceu (vitória por W.O.).", rules: [] },
  ])
  assert.deepEqual(own({ ownGames: [game({ opponentStart: null, outcome: "won" })], endPosition: 12 }), [
    { text: "Desafiou Ana Souza e venceu.", rules: ["7.1"] },
  ])
})

test("penalidade: 2 seguidos, 3 no ano e as duas", () => {
  const penalty = (penaltyReasons: Array<"consecutive" | "year">) => own({}, { penaltyReasons })
  assert.deepEqual(penalty(["consecutive"]), [
    { text: "Perdeu 10 posições pela penalidade de W.O. (2 seguidos).", rules: ["7.8"] },
  ])
  assert.deepEqual(penalty(["year"]), [
    { text: "Perdeu 10 posições pela penalidade de W.O. (3 no ano).", rules: ["7.8"] },
  ])
  assert.deepEqual(penalty(["consecutive", "year"]), [
    { text: "Perdeu 10 posições pela penalidade de W.O. (2 seguidos e 3 no ano).", rules: ["7.8"] },
  ])
})

test("mês calculado pela regra anterior (antes de nov/2026): só os fatos", () => {
  const legacy = { month: "2026-10", penaltyReasons: ["consecutive" as const] }
  const text = describePositionChange(
    change({
      ownGames: [game()],
      endPosition: 19,
      passedAhead: [{ userId: 3, startPosition: 20, reason: { kind: "won", opponentId: 4, opponentStart: 16 } }],
      fellBehind: [{ userId: 2, startPosition: 13, reason: { kind: "lost_defense", opponentId: 3 } }],
    }),
    { ...context, ...legacy }
  )
  assert.equal(text.legacy, true)
  assert.deepEqual(text.own, [{ text: "Desafiou Ana Souza (12º) e perdeu.", rules: [] }])
  assert.equal(text.passedRule, null)
  assert.equal(text.fellBehind.title, "Caíram para trás:")
  assert.deepEqual(text.passedAhead.items, ["Carla Dias (era 20º) venceu Duda Reis (16º)"])
  assert.deepEqual(own({ ownGames: [game({ role: "challenged", outcome: "lost", opponentStart: 18 })] }, legacy), [
    { text: "Defendeu a posição contra Ana Souza (18º) e perdeu.", rules: [] },
  ])
  assert.deepEqual(own({ ownGames: [game({ outcome: "walkover_given" })] }, legacy), [
    { text: "Não compareceu contra Ana Souza (W.O.).", rules: [] },
  ])
  assert.deepEqual(own({ ownGames: [game({ outcome: "double_walkover" })] }, legacy), [
    { text: "W.O. duplo com Ana Souza.", rules: [] },
  ])
  assert.deepEqual(own({ movedWithoutGame: true }, legacy), [
    { text: "Mudança sem jogo no mês (licença ou ajuste da administração).", rules: [] },
  ])
  assert.equal(describePositionChange(change(), context).legacy, false)
})

test("itens das listas: um texto por motivo, com nome e sobrenome", () => {
  const item = (reason: CrossedPlayer["reason"], startPosition: number | null = 12) =>
    describePositionChange(change({ passedAhead: [{ userId: 1, startPosition, reason }] }), context)
      .passedAhead.items[0]
  assert.equal(item({ kind: "won", opponentId: 2, opponentStart: 14 }, 19), "Ana Souza (era 19º) venceu Bia Lima (14º)")
  assert.equal(item({ kind: "lost_challenge", opponentId: 2 }), "Ana Souza (era 12º) desafiou Bia Lima e perdeu")
  assert.equal(item({ kind: "lost_defense", opponentId: 2 }), "Ana Souza (era 12º) perdeu a posição para Bia Lima")
  assert.equal(item({ kind: "walkover", opponentId: 2 }), "Ana Souza (era 12º) não compareceu (W.O.)")
  assert.equal(item({ kind: "double_walkover", opponentId: 2 }), "Ana Souza (era 12º) teve W.O. duplo")
  assert.equal(item({ kind: "entered" }, null), "Ana Souza entrou no ranking")
  assert.equal(item({ kind: "left" }), "Ana Souza (era 12º) saiu do ranking")
  assert.equal(item({ kind: "other" }), "Ana Souza (era 12º): sem jogo no mês (licença ou ajuste da administração)")
})

test("lista longa: 5 nomes e mais N", () => {
  const passedAhead = Array.from({ length: 7 }, (_, index) => ({
    userId: 20 + index,
    startPosition: 20 + index,
    reason: { kind: "other" as const },
  }))
  const text = describePositionChange(change({ passedAhead }), context)
  assert.equal(text.passedAhead.items.length, 5)
  assert.equal(text.passedAhead.more, 2)
  assert.equal(text.fellBehind.more, 0)
})

test("regra 7.1 em quem passou à frente só quando alguém venceu", () => {
  const withWin = describePositionChange(
    change({
      passedAhead: [{ userId: 1, startPosition: 19, reason: { kind: "won", opponentId: 2, opponentStart: 14 } }],
    }),
    context
  )
  assert.equal(withWin.passedRule, "7.1")
  const withoutWin = describePositionChange(
    change({
      endPosition: 14,
      fellBehind: [{ userId: 1, startPosition: 12, reason: { kind: "lost_challenge", opponentId: 2 } }],
    }),
    context
  )
  assert.equal(withoutWin.passedRule, null)
})

test("nome e sobrenome (não o apelido) e link da regra", () => {
  assert.equal(playerFullName({ first_name: "Ana", last_name: "Souza", nickname: "Aninha" }, 1), "Ana Souza")
  assert.equal(playerFullName({ first_name: "Maiara ", last_name: " Menezes", nickname: null }, 2), "Maiara Menezes")
  assert.equal(playerFullName({ first_name: null, last_name: null, nickname: " Kako " }, 4), "Kako")
  assert.equal(playerFullName(undefined, 3), "Jogador 3")
  assert.equal(ruleHref("7.4"), "/regulamento#item-7-4")
})

// Mudanças registradas do período do mês (spec 2026-12-04-historico-acoes-design.md, R4).
test("registro do mês: troca o texto genérico e soma às linhas dos jogos", () => {
  const during = ["10/11 · subiu 1 (19º → 18º) · licença de um jogador acima de você"]
  const moved = describePositionChange(change({ endPosition: 14, movedWithoutGame: true }), {
    ...context,
    logged: { beforeRound: [], duringRound: during },
  })
  assert.deepEqual(moved.own, [{ text: during[0], rules: [] }])
  assert.equal(moved.beforeRound, undefined)

  const played = describePositionChange(change({ ownGames: [game({ outcome: "won" })] }), {
    ...context,
    logged: { beforeRound: [], duringRound: during },
  })
  assert.equal(played.own.at(-1)?.text, during[0])
  assert.ok(played.own.length >= 2)
})

test("registro do mês: antes de a rodada começar vai num campo próprio", () => {
  const before = ["03/11 · subiu 1 (19º → 18º) · licença de um jogador acima de você"]
  const text = describePositionChange(change({ endPosition: 15 }), {
    ...context,
    logged: { beforeRound: before, duringRound: [] },
  })
  assert.deepEqual(text.beforeRound, before)
  // Sem registro dentro da rodada, o resto continua igual.
  assert.deepEqual(text.own, [{ text: "Não jogou neste mês.", rules: [] }])
  const movedOnlyBefore = describePositionChange(change({ endPosition: 100, movedWithoutGame: true }), {
    ...context,
    logged: { beforeRound: before, duringRound: [] },
  })
  // O período tem registro: o texto genérico sai.
  assert.deepEqual(movedOnlyBefore.own, [])
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R7): quem voltou
// e perdeu o desafio de volta não cai por essa derrota (regulamento 7.10).
test("volta da licença: derrota, W.O. e W.O. duplo de quem voltou não fazem cair", () => {
  const back = (overrides: Partial<OwnGame>) =>
    own({ startPosition: 13, endPosition: 13, ownGames: [game({ licenseReturn: true, ...overrides })] })
  assert.deepEqual(back({}), [
    { text: "Desafiou Ana Souza (12º) no desafio de volta da licença e perdeu: não cai por essa derrota.", rules: ["7.10"] },
  ])
  assert.deepEqual(back({ outcome: "walkover_given" }), [
    {
      text: "Não compareceu contra Ana Souza (12º) no desafio de volta da licença (W.O.): não cai por essa derrota.",
      rules: ["7.10"],
    },
  ])
  assert.deepEqual(back({ outcome: "double_walkover" }), [
    { text: "W.O. duplo com Ana Souza no desafio de volta da licença: não cai por esse jogo.", rules: ["7.10"] },
  ])
  // vitória: como qualquer vitória
  assert.deepEqual(back({ outcome: "won" }), [{ text: "Desafiou Ana Souza (12º) e venceu.", rules: ["7.1"] }])
})

// Decisão do usuário em 04/12/2026: no W.O. duplo do jogo de volta, o adversário
// também não cai pelo jogo. Derrota e vitória dele seguem como em qualquer jogo.
test("volta da licença: o adversário no W.O. duplo não cai; nos outros resultados, como sempre", () => {
  const opponent = (overrides: Partial<OwnGame>) =>
    own({ startPosition: 12, endPosition: 12, ownGames: [game({ role: "challenged", opponentStart: 13, licenseReturn: true, ...overrides })] })
  assert.deepEqual(opponent({ outcome: "double_walkover" }), [
    { text: "W.O. duplo com Ana Souza no desafio de volta da licença: não cai por esse jogo.", rules: ["7.10"] },
  ])
  assert.deepEqual(opponent({ outcome: "won" }), [{ text: "Defendeu a posição contra Ana Souza (13º) e venceu.", rules: [] }])
  assert.deepEqual(own({ startPosition: 12, endPosition: 13, ownGames: [game({ role: "challenged", opponentStart: 13, licenseReturn: true })] }), [
    { text: "Defendeu a posição contra Ana Souza (13º) e perdeu: fica atrás de quem o venceu.", rules: ["7.7"] },
  ])
})
