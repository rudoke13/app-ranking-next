import assert from "node:assert/strict"
import { test } from "node:test"

import type { CrossedPlayer, OwnGame, PositionChange } from "@/lib/domain/position-change"

import { describePositionChange, shortPlayerName } from "./position-change-text"

// Textos aprovados em 03/12/2026 (docs/superpowers/specs/2026-12-03-explicacao-posicao-design.md).
// Sem "você": a janela do Ranking mostra a explicação de outros jogadores.
const names: Record<number, string> = { 1: "Ana", 2: "Bia", 3: "Carla", 4: "Duda" }
const nameOf = (userId: number) => names[userId] ?? `J${userId}`
const context = { nameOf, penaltyReasons: [] as Array<"consecutive" | "year"> }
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

test("não jogou: uma linha só", () => {
  assert.deepEqual(describePositionChange(change(), context).own, ["Não jogou neste mês."])
})

test("mudou sem jogo (licença ou ajuste): diz isso, sem culpar ninguém", () => {
  const text = describePositionChange(change({ endPosition: 100, movedWithoutGame: true }), context)
  assert.deepEqual(text.own, ["Mudança sem jogo no mês (licença ou ajuste da administração)."])
  assert.deepEqual(text.passedAhead, { items: [], more: 0 })
})

test("jogos próprios: um texto por caso, inclusive dois jogos no mês", () => {
  const own = (games: OwnGame[]) => describePositionChange(change({ ownGames: games }), context).own
  assert.deepEqual(
    own([
      { role: "challenged", opponentId: 3, opponentStart: 19, outcome: "won" },
      { role: "challenged", opponentId: 4, opponentStart: 20, outcome: "walkover_received" },
    ]),
    ["Defendeu a posição contra Carla (19º) e venceu.", "Duda (20º) não compareceu (vitória por W.O.)."]
  )
  assert.deepEqual(own([{ role: "challenger", opponentId: 2, opponentStart: 14, outcome: "won" }]), [
    "Desafiou Bia (14º) e venceu.",
  ])
  assert.deepEqual(own([{ role: "challenger", opponentId: 2, opponentStart: 14, outcome: "lost" }]), [
    "Desafiou Bia (14º) e perdeu.",
  ])
  assert.deepEqual(own([{ role: "challenged", opponentId: 3, opponentStart: 19, outcome: "lost" }]), [
    "Defendeu a posição contra Carla (19º) e perdeu.",
  ])
  assert.deepEqual(
    own([{ role: "challenger", opponentId: 2, opponentStart: 14, outcome: "walkover_given" }]),
    ["Não compareceu contra Bia (W.O.)."]
  )
  assert.deepEqual(
    own([{ role: "challenger", opponentId: 2, opponentStart: 14, outcome: "double_walkover" }]),
    ["W.O. duplo com Bia."]
  )
  assert.deepEqual(own([{ role: "challenger", opponentId: 2, opponentStart: null, outcome: "won" }]), [
    "Desafiou Bia e venceu.",
  ])
  // Pedido do usuário em 03/12/2026: a vitória por W.O. mostra a posição do adversário.
  assert.deepEqual(
    own([{ role: "challenger", opponentId: 2, opponentStart: 7, outcome: "walkover_received" }]),
    ["Bia (7º) não compareceu (vitória por W.O.)."]
  )
})

test("penalidade: 2 seguidos, 3 no ano e as duas", () => {
  const own = (penaltyReasons: Array<"consecutive" | "year">, games: OwnGame[] = []) =>
    describePositionChange(change({ ownGames: games }), { nameOf, penaltyReasons }).own
  assert.deepEqual(own(["consecutive"]), [
    "Perdeu 10 posições pela penalidade de W.O. (2 seguidos).",
  ])
  assert.deepEqual(own(["year"]), ["Perdeu 10 posições pela penalidade de W.O. (3 no ano)."])
  assert.deepEqual(
    own(["consecutive", "year"], [
      { role: "challenger", opponentId: 2, opponentStart: 14, outcome: "walkover_given" },
    ]),
    [
      "Não compareceu contra Bia (W.O.).",
      "Perdeu 10 posições pela penalidade de W.O. (2 seguidos e 3 no ano).",
    ]
  )
})

test("itens das listas: um texto por motivo", () => {
  const item = (reason: CrossedPlayer["reason"], startPosition: number | null = 12) =>
    describePositionChange(
      change({ passedAhead: [{ userId: 1, startPosition, reason }] }),
      context
    ).passedAhead.items[0]
  assert.equal(item({ kind: "won", opponentId: 2, opponentStart: 14 }, 19), "Ana (era 19º) venceu Bia (14º)")
  assert.equal(item({ kind: "lost_challenge", opponentId: 2 }), "Ana (era 12º) desafiou Bia e perdeu")
  assert.equal(item({ kind: "lost_defense", opponentId: 2 }), "Ana (era 12º) perdeu a posição para Bia")
  assert.equal(item({ kind: "walkover", opponentId: 2 }), "Ana (era 12º) não compareceu (W.O.)")
  assert.equal(item({ kind: "double_walkover", opponentId: 2 }), "Ana (era 12º) teve W.O. duplo")
  assert.equal(item({ kind: "entered" }, null), "Ana entrou no ranking")
  assert.equal(item({ kind: "left" }), "Ana (era 12º) saiu do ranking")
  assert.equal(
    item({ kind: "other" }),
    "Ana (era 12º): sem jogo no mês (licença ou ajuste da administração)"
  )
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

test("regra só quando alguém passou à frente vencendo", () => {
  const withWin = describePositionChange(
    change({
      passedAhead: [
        { userId: 1, startPosition: 19, reason: { kind: "won", opponentId: 2, opponentStart: 14 } },
      ],
    }),
    context
  )
  assert.equal(withWin.showRule, true)
  const withoutWin = describePositionChange(
    change({
      endPosition: 14,
      fellBehind: [{ userId: 1, startPosition: 12, reason: { kind: "lost_challenge", opponentId: 2 } }],
    }),
    context
  )
  assert.equal(withoutWin.showRule, false)
})

test("nome curto: apelido, senão nome e sobrenome, sem espaço duplo", () => {
  assert.equal(shortPlayerName({ first_name: "Ana", last_name: "Souza", nickname: " Aninha " }, 1), "Aninha")
  assert.equal(shortPlayerName({ first_name: "Maiara ", last_name: " Menezes", nickname: null }, 2), "Maiara Menezes")
  assert.equal(shortPlayerName(undefined, 3), "Jogador 3")
})
