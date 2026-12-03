import assert from "node:assert/strict"
import { test } from "node:test"

import { verifyCurrentPassword } from "./current-password"
import { createLoginRateLimiter } from "./login-rate-limit"
import { hashPassword } from "./password"

const setup = async () => {
  const passwordHash = await hashPassword("certa123")
  const limiter = createLoginRateLimiter({ now: () => 0 })
  const base = { email: "fulano@x.com", ip: "1.1.1.1", passwordHash, limiter }
  return { base, limiter }
}

test("senha atual certa passa", async () => {
  const { base } = await setup()
  assert.deepEqual(await verifyCurrentPassword({ ...base, password: "certa123" }), { ok: true })
})

test("senha atual errada responde 400 'Senha atual incorreta.'", async () => {
  const { base } = await setup()
  assert.deepEqual(await verifyCurrentPassword({ ...base, password: "errada1" }), {
    ok: false,
    status: 400,
    message: "Senha atual incorreta.",
  })
})

test("5 erros bloqueiam: depois, nem a senha certa é conferida (429)", async () => {
  const { base } = await setup()
  for (let i = 0; i < 5; i += 1) {
    await verifyCurrentPassword({ ...base, password: `errada${i}` })
  }
  const result = await verifyCurrentPassword({ ...base, password: "certa123" })
  assert.equal(result.ok, false)
  assert.equal(result.ok === false && result.status, 429)
})

test("tentativas simultâneas: no máximo 5 conferem a senha", async () => {
  const { base } = await setup()
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      verifyCurrentPassword({ ...base, password: `errada${i}` })
    )
  )
  const statuses = results.map((result) => (result.ok ? 200 : result.status))
  assert.equal(statuses.filter((status) => status === 400).length, 5)
  assert.equal(statuses.filter((status) => status === 429).length, 5)
})

test("acerto zera o contador do e-mail", async () => {
  const { base } = await setup()
  for (let i = 0; i < 4; i += 1) {
    await verifyCurrentPassword({ ...base, password: `errada${i}` })
  }
  await verifyCurrentPassword({ ...base, password: "certa123" })
  for (let i = 0; i < 4; i += 1) {
    await verifyCurrentPassword({ ...base, password: `errada${i}` })
  }
  assert.deepEqual(await verifyCurrentPassword({ ...base, password: "certa123" }), { ok: true })
})
