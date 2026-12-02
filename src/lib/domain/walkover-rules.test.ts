import assert from "node:assert/strict"
import { test } from "node:test"

import {
  walkoverPenaltiesForMonth,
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

test("walkoversFromChallenges: W.O. duplo conta para os dois, no mês do desafio", () => {
  const entries = walkoversFromChallenges([
    {
      challenger_id: 1,
      challenged_id: 2,
      challenger_walkover: true,
      challenged_walkover: true,
      scheduled_for: new Date("2026-11-20T15:00:00Z"),
    },
    {
      challenger_id: 3,
      challenged_id: 4,
      challenger_walkover: false,
      challenged_walkover: true,
      scheduled_for: new Date("2026-10-05T15:00:00Z"),
    },
    {
      challenger_id: 5,
      challenged_id: 6,
      challenger_walkover: false,
      challenged_walkover: false,
      scheduled_for: new Date("2026-10-05T15:00:00Z"),
    },
  ])
  assert.deepEqual(entries, [
    { userId: 1, month: "2026-11" },
    { userId: 2, month: "2026-11" },
    { userId: 4, month: "2026-10" },
  ])
})
