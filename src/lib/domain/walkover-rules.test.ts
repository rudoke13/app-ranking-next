import assert from "node:assert/strict"
import { test } from "node:test"

import {
  playerWalkoverSummary,
  walkoverPenaltiesForMonth,
  walkoverPenaltyStatus,
  walkoversFromChallenges,
  type WalkoverEntry,
} from "./walkover-rules"

// Regras confirmadas em 02/12/2026: perde 10 posições quem levar 2 W.O. em
// rodadas seguidas OU chegar a 3 W.O. no ano civil (a conta do ano zera depois
// da penalidade); as duas juntas no mesmo mês = uma penalidade só.

const wo = (userId: number, month: string, justified = false): WalkoverEntry => ({
  userId,
  month,
  justified,
})

const decisionFor = (
  userId: number,
  month: string,
  walkovers: WalkoverEntry[],
  roundMonths: string[]
) =>
  walkoverPenaltiesForMonth({ month, roundMonths, walkovers }).find(
    (decision) => decision.userId === userId
  )

test("2 W.O. em rodadas seguidas penaliza", () => {
  const decision = decisionFor(7, "2026-11", [wo(7, "2026-10"), wo(7, "2026-11")], ["2026-09", "2026-10", "2026-11"])
  assert.deepEqual(decision?.reasons, ["consecutive"])
  assert.equal(decision?.previousRoundMonth, "2026-10")
})

test("nov e fev são seguidas quando dez e jan não têm rodada", () => {
  const decision = decisionFor(7, "2027-02", [wo(7, "2026-11"), wo(7, "2027-02")], ["2026-10", "2026-11", "2027-02"])
  assert.deepEqual(decision?.reasons, ["consecutive"])
})

test("W.O. em rodadas não seguidas não penaliza pela regra dos 2", () => {
  const decision = decisionFor(7, "2026-11", [wo(7, "2026-09"), wo(7, "2026-11")], ["2026-09", "2026-10", "2026-11"])
  assert.equal(decision, undefined)
})

test("3º W.O. no ano civil penaliza no mês em que chega a 3", () => {
  const rounds = ["2027-02", "2027-03", "2027-04", "2027-05"]
  const walkovers = [wo(7, "2027-02"), wo(7, "2027-04"), wo(7, "2027-05")]
  assert.equal(decisionFor(7, "2027-04", walkovers.slice(0, 2), rounds), undefined)
  // abr e mai são seguidas, então as duas regras valem juntas: uma penalidade só
  assert.deepEqual(decisionFor(7, "2027-05", walkovers, rounds)?.reasons, ["consecutive", "year"])
  const notConsecutive = [wo(7, "2027-02"), wo(7, "2027-03"), wo(7, "2027-06")]
  assert.deepEqual(decisionFor(7, "2027-06", notConsecutive, [...rounds, "2027-06"])?.reasons, ["year"])
})

test("depois da penalidade do ano a conta zera", () => {
  const rounds = ["2027-02", "2027-04", "2027-06", "2027-08", "2027-10", "2027-12"]
  // um W.O. a cada rodada, sempre com uma rodada sem W.O. no meio (meses ímpares)
  const allRounds = [...rounds, "2027-03", "2027-05", "2027-07", "2027-09", "2027-11"].sort()
  const walkovers = rounds.map((month) => wo(7, month))
  const penalized = rounds.filter((month) => decisionFor(7, month, walkovers, allRounds))
  assert.deepEqual(penalized, ["2027-06", "2027-12"])
})

test("2 W.O. no mesmo desafio-mês contam como 2 para a regra do ano", () => {
  const rounds = ["2027-02", "2027-03", "2027-04"]
  const walkovers = [wo(7, "2027-02"), wo(7, "2027-04"), wo(7, "2027-04")]
  assert.deepEqual(decisionFor(7, "2027-04", walkovers, rounds)?.reasons, ["year"])
})

test("W.O. de anos diferentes não somam", () => {
  const rounds = ["2026-10", "2026-11", "2027-02", "2027-03"]
  const walkovers = [wo(7, "2026-09"), wo(7, "2026-11"), wo(7, "2027-03")]
  assert.equal(decisionFor(7, "2027-03", walkovers, rounds), undefined)
})

test("W.O. justificado não conta em nenhuma regra", () => {
  const rounds = ["2026-10", "2026-11"]
  assert.equal(decisionFor(7, "2026-11", [wo(7, "2026-10", true), wo(7, "2026-11")], rounds), undefined)
  const year = [wo(7, "2027-02"), wo(7, "2027-04", true), wo(7, "2027-06"), wo(7, "2027-08")]
  const yearRounds = ["2027-02", "2027-03", "2027-04", "2027-05", "2027-06", "2027-07", "2027-08"]
  assert.equal(decisionFor(7, "2027-06", year, yearRounds), undefined)
  assert.deepEqual(decisionFor(7, "2027-08", year, yearRounds)?.reasons, ["year"])
})

test("walkoversFromChallenges: W.O. duplo conta para os dois, no mês da rodada do jogo", () => {
  const round = (month: string) => ({ reference_month: new Date(`${month}-01T00:00:00Z`) })
  const entries = walkoversFromChallenges([
    {
      challenger_id: 1,
      challenged_id: 2,
      challenger_walkover: true,
      challenged_walkover: true,
      rounds: round("2026-11"),
    },
    {
      challenger_id: 3,
      challenged_id: 4,
      challenger_walkover: false,
      challenged_walkover: true,
      rounds: round("2026-10"),
    },
    {
      challenger_id: 5,
      challenged_id: 6,
      challenger_walkover: false,
      challenged_walkover: false,
      rounds: round("2026-10"),
    },
    // Jogo sem rodada (antigo, não ligado): não conta, como hoje.
    {
      challenger_id: 7,
      challenged_id: 8,
      challenger_walkover: true,
      challenged_walkover: false,
      rounds: null,
    },
  ])
  assert.deepEqual(entries, [
    { userId: 1, month: "2026-11" },
    { userId: 2, month: "2026-11" },
    { userId: 4, month: "2026-10" },
  ])
})

// Antes, o mês do W.O. saía da data marcada em UTC: jogo de 30/11 às 22:00 de
// Brasília (01/12 01:00 UTC) contava em dezembro. Agora é o mês da rodada.
test("walkoversFromChallenges: W.O. de 30/11 às 22h da rodada de novembro conta em novembro", () => {
  const entries = walkoversFromChallenges([
    {
      challenger_id: 1,
      challenged_id: 2,
      challenger_walkover: true,
      challenged_walkover: false,
      rounds: { reference_month: new Date("2026-11-01T00:00:00Z") },
    },
  ])
  assert.deepEqual(entries, [{ userId: 1, month: "2026-11" }])
})

// Decidido em 02/12/2026: a regra dos 3 no ano começa em janeiro de 2027. Em 2026,
// quando ela ainda não existia, 4 jogadores chegaram a 3 W.O. sem perder posições.
test("regra dos 3 no ano só vale a partir de janeiro de 2027", () => {
  const rounds = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]
  const walkovers = [wo(7, "2026-02"), wo(7, "2026-05"), wo(7, "2026-09")]
  assert.equal(decisionFor(7, "2026-09", walkovers, rounds), undefined)
  const december = [wo(7, "2026-12"), wo(7, "2026-12"), wo(7, "2026-12")]
  assert.equal(decisionFor(7, "2026-12", december, ["2026-11", "2026-12"]), undefined)
  const january = [wo(7, "2027-01"), wo(7, "2027-01"), wo(7, "2027-01")]
  assert.deepEqual(decisionFor(7, "2027-01", january, ["2026-12", "2027-01"])?.reasons, ["year"])
})

// Perfil do jogador (02/12/2026): mostra os W.O. que ele deu e a penalidade de cada
// mês pela mesma regra do cálculo do ranking (regulamento, item 7.8).
const shown = (...pairs: Array<[string, string | null]>) =>
  pairs.map(([month, previousRoundMonth]) => ({ month, previousRoundMonth }))

test("perfil: 2 W.O. em rodadas seguidas aparecem como penalidade no mês do 2º", () => {
  const summary = playerWalkoverSummary({
    userId: 1,
    months: shown(["2027-04", "2027-03"], ["2027-03", "2027-02"]),
    walkovers: [wo(1, "2027-03"), wo(1, "2027-04"), wo(2, "2027-04")],
  })
  assert.deepEqual(summary.months, [
    { month: "2027-04", walkoverCount: 1, penaltyReasons: ["consecutive"] },
    { month: "2027-03", walkoverCount: 1, penaltyReasons: [] },
  ])
  assert.equal(summary.consecutive, 2)
  assert.equal(summary.yearCount, 2)
})

test("perfil: W.O. só na rodada anterior conta 1 de 2 seguidos", () => {
  const summary = playerWalkoverSummary({
    userId: 1,
    months: shown(["2027-05", "2027-04"], ["2027-04", "2027-03"]),
    walkovers: [wo(1, "2027-04")],
  })
  assert.equal(summary.consecutive, 1)
  assert.deepEqual(summary.months[0], { month: "2027-05", walkoverCount: 0, penaltyReasons: [] })
})

test("perfil: o 3º W.O. do ano penaliza e a conta recomeça no mês seguinte", () => {
  const walkovers = [wo(1, "2027-02"), wo(1, "2027-05"), wo(1, "2027-08"), wo(1, "2027-11")]
  const august = playerWalkoverSummary({
    userId: 1,
    months: shown(["2027-08", "2027-07"]),
    walkovers,
  })
  assert.deepEqual(august.months[0].penaltyReasons, ["year"])
  assert.equal(august.yearCount, 3)

  const november = playerWalkoverSummary({
    userId: 1,
    months: shown(["2027-11", "2027-10"], ["2027-08", "2027-07"]),
    walkovers,
  })
  assert.deepEqual(november.months[0].penaltyReasons, [])
  assert.deepEqual(november.months[1].penaltyReasons, ["year"])
  assert.equal(november.yearCount, 1)
})

test("perfil: em 2026 a conta do ano não aparece e os 3 no ano não penalizam", () => {
  const summary = playerWalkoverSummary({
    userId: 1,
    months: shown(["2026-12", "2026-11"], ["2026-09", "2026-08"]),
    walkovers: [wo(1, "2026-03"), wo(1, "2026-05"), wo(1, "2026-09")],
  })
  assert.equal(summary.yearCount, null)
  assert.deepEqual(summary.months[1], { month: "2026-09", walkoverCount: 1, penaltyReasons: [] })
})

test("perfil: ano novo começa a conta do zero, mas os seguidos atravessam o ano", () => {
  const summary = playerWalkoverSummary({
    userId: 1,
    months: shown(["2027-01", "2026-12"]),
    walkovers: [wo(1, "2026-11"), wo(1, "2026-12"), wo(1, "2027-01")],
  })
  assert.deepEqual(summary.months[0].penaltyReasons, ["consecutive"])
  assert.equal(summary.yearCount, 1)
  assert.equal(summary.consecutive, 2)
})

test("perfil: W.O. justificado e W.O. de outro jogador não contam", () => {
  const summary = playerWalkoverSummary({
    userId: 1,
    months: shown(["2027-04", "2027-03"]),
    walkovers: [wo(1, "2027-03", true), wo(1, "2027-04"), wo(2, "2027-03")],
  })
  assert.deepEqual(summary.months[0], { month: "2027-04", walkoverCount: 1, penaltyReasons: [] })
  assert.equal(summary.consecutive, 1)
  assert.equal(summary.yearCount, 1)
})

test("perfil: penalidade igual à do cálculo do mês em todos os meses mostrados", () => {
  const walkovers = [
    wo(1, "2026-11"), wo(1, "2026-12"),
    wo(1, "2027-01"), wo(1, "2027-03"), wo(1, "2027-04"), wo(1, "2027-04"),
    wo(1, "2027-07"), wo(1, "2027-09"), wo(1, "2027-10"),
  ]
  const months = shown(
    ["2027-10", "2027-09"], ["2027-09", "2027-07"], ["2027-07", "2027-04"],
    ["2027-04", "2027-03"], ["2027-03", "2027-01"], ["2027-01", "2026-12"],
    ["2026-12", "2026-11"], ["2026-11", null],
  )
  const summary = playerWalkoverSummary({ userId: 1, months, walkovers })
  for (const [index, { month, previousRoundMonth }] of months.entries()) {
    const expected =
      decisionFor(1, month, walkovers, previousRoundMonth ? [previousRoundMonth, month] : [month])
        ?.reasons ?? []
    assert.deepEqual(summary.months[index].penaltyReasons, expected, month)
  }
})

// Revisão de 03/12/2026: a penalidade só acontece no Salvar do mês. Antes disso o
// Perfil avisa que vai perder; em mês sem rodada o cálculo nunca roda.
test("perfil: mês já salvo mostra a penalidade como aplicada", () => {
  assert.equal(
    walkoverPenaltyStatus({ penaltyReasons: ["consecutive"], monthSaved: true, roundExists: true }),
    "applied"
  )
})

test("perfil: mês com rodada ainda não salvo avisa que vai perder", () => {
  assert.equal(
    walkoverPenaltyStatus({ penaltyReasons: ["year"], monthSaved: false, roundExists: true }),
    "pending"
  )
})

test("perfil: mês sem rodada não mostra penalidade", () => {
  assert.equal(
    walkoverPenaltyStatus({ penaltyReasons: ["consecutive"], monthSaved: false, roundExists: false }),
    null
  )
  assert.equal(
    walkoverPenaltyStatus({ penaltyReasons: [], monthSaved: true, roundExists: true }),
    null
  )
})

// Dashboard (linha "Situação"): só precisa de "seguidos" e "no ano", que dependem
// só do mês mais recente; por isso busca 1 mês em vez de 6 (menos consultas).
test("situação: o mês mais recente sozinho dá os mesmos seguidos e no ano que 6 meses", () => {
  const six = shown(
    ["2027-11", "2027-10"],
    ["2027-10", "2027-09"],
    ["2027-09", "2027-08"],
    ["2027-08", "2027-07"],
    ["2027-07", "2027-06"],
    ["2027-06", "2027-05"]
  )
  const cases: WalkoverEntry[][] = [
    [],
    [wo(1, "2027-10"), wo(1, "2027-11")],
    [wo(1, "2027-10")],
    [wo(1, "2027-02"), wo(1, "2027-05"), wo(1, "2027-08"), wo(1, "2027-11")],
    [wo(1, "2027-01"), wo(1, "2027-03", true), wo(1, "2027-11"), wo(2, "2027-11")],
    [wo(1, "2026-12"), wo(1, "2027-06"), wo(1, "2027-07")],
  ]
  for (const walkovers of cases) {
    const full = playerWalkoverSummary({ userId: 1, months: six, walkovers })
    const latest = playerWalkoverSummary({ userId: 1, months: six.slice(0, 1), walkovers })
    assert.deepEqual(
      { consecutive: latest.consecutive, yearCount: latest.yearCount },
      { consecutive: full.consecutive, yearCount: full.yearCount }
    )
  }
})
