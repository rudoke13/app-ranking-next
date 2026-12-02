import assert from "node:assert/strict"
import { test } from "node:test"

import {
  createSessionRecordCache,
  resolveSession,
  type SessionRecord,
} from "./session-state"
import type { SessionPayload } from "./types"

const payload: SessionPayload = {
  userId: "7",
  name: "A",
  email: "a@x",
  role: "admin",
  sessionToken: "t1",
}
const rec = (overrides: Partial<SessionRecord> = {}): SessionRecord => ({
  sessionToken: "t1",
  role: "player",
  mustResetPassword: false,
  ...overrides,
})

test("papel vem do banco, não do cookie", () => {
  assert.deepEqual(resolveSession(payload, rec()), {
    ...payload,
    role: "player",
    mustResetPassword: false,
  })
})

test("token diferente ou registro ausente → null", () => {
  assert.equal(resolveSession(payload, rec({ sessionToken: "t2" })), null)
  assert.equal(resolveSession(payload, rec({ sessionToken: null })), null)
  assert.equal(resolveSession(payload, null), null)
})

test("troca pendente só passa com a opção", () => {
  assert.equal(resolveSession(payload, rec({ mustResetPassword: true })), null)
  assert.equal(
    resolveSession(payload, rec({ mustResetPassword: true }), {
      allowPendingPasswordReset: true,
    })?.mustResetPassword,
    true
  )
})

test("cache expira no TTL", () => {
  let t = 0
  const c = createSessionRecordCache({ ttlMs: 1000, maxEntries: 10, now: () => t })
  c.set(7, rec())
  t = 999
  assert.ok(c.get(7))
  t = 1000
  assert.equal(c.get(7), null)
})

test("clear invalida leituras iniciadas antes dele", () => {
  const c = createSessionRecordCache({ ttlMs: 1000, maxEntries: 10 })
  const g = c.generation(7)
  c.clear(7)
  c.set(7, rec(), g)
  assert.equal(c.get(7), null)
  c.set(7, rec(), c.generation(7))
  assert.ok(c.get(7))
})

test("token nulo não é cacheado", () => {
  const c = createSessionRecordCache({ ttlMs: 1000, maxEntries: 10 })
  c.set(7, rec())
  c.set(7, rec({ sessionToken: null }))
  assert.equal(c.get(7), null)
})

test("ttl 0 desliga o cache", () => {
  const c = createSessionRecordCache({ ttlMs: 0, maxEntries: 10 })
  c.set(7, rec())
  assert.equal(c.get(7), null)
})

test("maxEntries descarta o mais antigo", () => {
  const c = createSessionRecordCache({ ttlMs: 1000, maxEntries: 2 })
  c.set(1, rec())
  c.set(2, rec())
  c.set(3, rec())
  assert.equal(c.get(1), null)
  assert.ok(c.get(2))
  assert.ok(c.get(3))
})
