import assert from "node:assert/strict"
import { test } from "node:test"

import { challengeReferenceDate, challengesInPeriod } from "./challenge-month"
import { resolveChallengeMonthValue } from "./walkover-penalty"

// Caso real (Master 45+, desafio #776): criado em 04/11, resultado lançado em 01/12.
const lateResult = {
  challenger_id: 1,
  challenged_id: 2,
  scheduled_for: new Date("2026-11-04T21:37:53Z"),
  played_at: new Date("2026-12-01T21:37:39Z"),
  challenger_walkover: false,
  challenged_walkover: false,
}

test("resultado lançado no mês seguinte continua no mês do desafio", () => {
  assert.equal(
    challengeReferenceDate(lateResult).toISOString(),
    "2026-11-04T21:37:53.000Z"
  )
})

test("o período do mês filtra pela data do desafio, nunca pela data do resultado", () => {
  const start = new Date("2026-11-01T00:00:00Z")
  const end = new Date("2026-12-01T00:00:00Z")
  assert.deepEqual(challengesInPeriod(start, end), {
    scheduled_for: { gte: start, lt: end },
  })
})

test("W.O. conta no mês do desafio, mesmo com resultado lançado no mês seguinte", () => {
  assert.equal(
    resolveChallengeMonthValue({ ...lateResult, challenger_walkover: true }),
    "2026-11"
  )
})
