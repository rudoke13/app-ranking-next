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

test("5 tentativas no e-mail passam; a 6ª é bloqueada por 15 min", () => {
  const { state, now } = clock()
  const limiter = createLoginRateLimiter({ now })
  const input = { email: "a@x.com", ip: "1.1.1.1" }
  for (let i = 0; i < 5; i += 1) {
    assert.deepEqual(limiter.registerAttempt(input), { allowed: true })
  }
  assert.deepEqual(limiter.registerAttempt(input), { allowed: false, retryAfterMs: 15 * MIN })
  state.t += 15 * MIN
  assert.deepEqual(limiter.registerAttempt(input), { allowed: true })
})

test("tentativas simultâneas: só 5 passam antes de qualquer resultado", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  // Todas chegam antes de o bcrypt da primeira terminar: nenhuma registrou
  // resultado ainda. Contar na entrada é o que segura o limite.
  const allowed = Array.from({ length: 40 }, (_, i) =>
    limiter.registerAttempt({ email: "alvo@x.com", ip: `10.0.0.${i}` })
  ).filter((result) => result.allowed).length
  assert.equal(allowed, 5)
})

test("tentativas espaçadas além da janela não somam", () => {
  const { state, now } = clock()
  const limiter = createLoginRateLimiter({ now })
  const input = { email: "a@x.com", ip: "1.1.1.1" }
  for (let i = 0; i < 4; i += 1) limiter.registerAttempt(input)
  state.t += 15 * MIN + 1
  limiter.registerAttempt(input)
  assert.deepEqual(limiter.registerAttempt(input), { allowed: true })
})

test("sucesso na 5ª tentativa libera o e-mail", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  const input = { email: "x@x.com", ip: "1.1.1.1" }
  for (let i = 0; i < 5; i += 1) limiter.registerAttempt(input)
  limiter.recordSuccess(input)
  assert.deepEqual(limiter.registerAttempt({ ...input, ip: "2.2.2.2" }), { allowed: true })
})

test("sucesso devolve a tentativa ao IP, sem zerar as falhas dele", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  const ip = "1.1.1.1"
  for (let i = 0; i < 29; i += 1) limiter.registerAttempt({ email: `e${i}@x.com`, ip })
  // 30ª tentativa bloquearia o IP, mas deu certo: não conta.
  limiter.registerAttempt({ email: "certo@x.com", ip })
  limiter.recordSuccess({ email: "certo@x.com", ip })
  assert.deepEqual(limiter.registerAttempt({ email: "novo@x.com", ip }), { allowed: true })
  assert.equal(limiter.registerAttempt({ email: "outro@x.com", ip }).allowed, false)
})

test("e-mail normalizado soma no mesmo contador", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  for (let i = 0; i < 3; i += 1) limiter.registerAttempt({ email: " Fulano@X.com", ip: `10.0.0.${i}` })
  for (let i = 0; i < 2; i += 1) limiter.registerAttempt({ email: "fulano@x.com", ip: `10.0.1.${i}` })
  assert.equal(limiter.registerAttempt({ email: "FULANO@x.com ", ip: "9.9.9.9" }).allowed, false)
})

test("30 tentativas do mesmo IP com e-mails diferentes bloqueiam o IP", () => {
  const limiter = createLoginRateLimiter({ now: () => 0 })
  const ip = "1.1.1.1"
  for (let i = 0; i < 30; i += 1) {
    assert.equal(limiter.registerAttempt({ email: `e${i}@x.com`, ip }).allowed, true)
  }
  assert.equal(limiter.registerAttempt({ email: "novo@x.com", ip }).allowed, false)
})

test("maxEntries descarta entradas antigas", () => {
  const limiter = createLoginRateLimiter({ now: () => 0, maxEntries: 3, maxPerEmail: 2 })
  const ip = "1.1.1.1"
  limiter.registerAttempt({ email: "a@x.com", ip })
  for (const email of ["b@x.com", "c@x.com", "d@x.com"]) limiter.registerAttempt({ email, ip })
  // "a" foi descartado: a segunda tentativa volta a contar 1, abaixo do máximo (2).
  limiter.registerAttempt({ email: "a@x.com", ip })
  assert.deepEqual(limiter.registerAttempt({ email: "a@x.com", ip: "2.2.2.2" }), { allowed: true })
})

test("chaves gigantes são cortadas: e-mail em 254 e IP em 64 caracteres", () => {
  const limiter = createLoginRateLimiter({ now: () => 0, maxPerEmail: 2, maxPerIp: 2 })
  const longEmail = `${"a".repeat(300)}@x.com`
  limiter.registerAttempt({ email: `${longEmail}1`, ip: "1.1.1.1" })
  limiter.registerAttempt({ email: `${longEmail}2`, ip: "2.2.2.2" })
  // Mesmos 254 primeiros caracteres: mesmo contador.
  assert.equal(limiter.registerAttempt({ email: `${longEmail}3`, ip: "3.3.3.3" }).allowed, false)

  const longIp = "9".repeat(200)
  limiter.registerAttempt({ email: "p@x.com", ip: `${longIp}1` })
  limiter.registerAttempt({ email: "q@x.com", ip: `${longIp}2` })
  assert.equal(limiter.registerAttempt({ email: "r@x.com", ip: `${longIp}3` }).allowed, false)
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
