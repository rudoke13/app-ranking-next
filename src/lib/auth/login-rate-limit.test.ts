import assert from "node:assert/strict"
import { test } from "node:test"

import {
  createLoginRateLimiter,
  formatRetryMessage,
  getClientIp,
} from "./login-rate-limit"

const MIN = 60_000

const clock = () => {
  const state = { t: 0 }
  return { state, now: () => state.t }
}

test("5 falhas no e-mail bloqueiam por 15 min", () => {
  const { state, now } = clock()
  const limiter = createLoginRateLimiter({ now })
  const input = { email: "a@x.com", ip: "1.1.1.1" }
  for (let i = 0; i < 4; i += 1) limiter.recordFailure(input)
  assert.deepEqual(limiter.check(input), { allowed: true })
  limiter.recordFailure(input)
  assert.deepEqual(limiter.check(input), { allowed: false, retryAfterMs: 15 * MIN })
  state.t += 15 * MIN
  assert.deepEqual(limiter.check(input), { allowed: true })
})

test("falhas espaçadas além da janela não somam", () => {
  const { state, now } = clock()
  const limiter = createLoginRateLimiter({ now })
  const input = { email: "a@x.com", ip: "1.1.1.1" }
  for (let i = 0; i < 4; i += 1) limiter.recordFailure(input)
  state.t += 15 * MIN + 1
  limiter.recordFailure(input)
  assert.deepEqual(limiter.check(input), { allowed: true })
})

test("sucesso zera o e-mail mas não o IP", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  const ip = "1.1.1.1"
  for (let i = 0; i < 25; i += 1) limiter.recordFailure({ email: `e${i}@x.com`, ip })
  for (let i = 0; i < 4; i += 1) limiter.recordFailure({ email: "x@x.com", ip })
  limiter.recordSuccess({ email: "x@x.com" })
  limiter.recordFailure({ email: "x@x.com", ip })
  assert.deepEqual(limiter.check({ email: "x@x.com", ip: "2.2.2.2" }), { allowed: true })
  assert.equal(limiter.check({ email: "outro@x.com", ip }).allowed, false)
})

test("e-mail normalizado soma no mesmo contador", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  for (let i = 0; i < 3; i += 1) limiter.recordFailure({ email: " Fulano@X.com", ip: `10.0.0.${i}` })
  for (let i = 0; i < 2; i += 1) limiter.recordFailure({ email: "fulano@x.com", ip: `10.0.1.${i}` })
  assert.equal(limiter.check({ email: "FULANO@x.com ", ip: "9.9.9.9" }).allowed, false)
})

test("30 falhas do mesmo IP com e-mails diferentes bloqueiam o IP", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  const ip = "1.1.1.1"
  for (let i = 0; i < 29; i += 1) limiter.recordFailure({ email: `e${i}@x.com`, ip })
  assert.deepEqual(limiter.check({ email: "novo@x.com", ip }), { allowed: true })
  limiter.recordFailure({ email: "e29@x.com", ip })
  assert.equal(limiter.check({ email: "novo@x.com", ip }).allowed, false)
})

test("maxEntries descarta entradas antigas", () => {
  const limiter = createLoginRateLimiter({ now: () => 0, maxEntries: 3, maxPerEmail: 2 })
  const ip = "1.1.1.1"
  limiter.recordFailure({ email: "a@x.com", ip })
  for (const email of ["b@x.com", "c@x.com", "d@x.com"]) limiter.recordFailure({ email, ip })
  // "a" foi descartado: a segunda falha volta a contar 1, abaixo do máximo (2).
  limiter.recordFailure({ email: "a@x.com", ip })
  assert.deepEqual(limiter.check({ email: "a@x.com", ip: "2.2.2.2" }), { allowed: true })
})

test("getClientIp usa o primeiro x-forwarded-for, depois x-real-ip", () => {
  assert.equal(
    getClientIp(new Headers({ "x-forwarded-for": " 203.0.113.5 , 10.0.0.1" })),
    "203.0.113.5"
  )
  assert.equal(getClientIp(new Headers({ "x-real-ip": "198.51.100.2" })), "198.51.100.2")
  assert.equal(getClientIp(new Headers()), "unknown")
})

test("formatRetryMessage arredonda para cima em minutos", () => {
  assert.equal(formatRetryMessage(MIN), "Muitas tentativas. Tente novamente em 1 minuto.")
  assert.equal(
    formatRetryMessage(14 * MIN + 1),
    "Muitas tentativas. Tente novamente em 15 minutos."
  )
})
