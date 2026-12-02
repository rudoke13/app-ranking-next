import assert from "node:assert/strict"
import { test } from "node:test"

import {
  TEMPORARY_PASSWORD_ALPHABET,
  generateTemporaryPassword,
  isBlockedPassword,
  validateNewPassword,
} from "./password-policy"

test("alfabeto da provisória não tem caracteres ambíguos", () => {
  for (const ch of ["0", "O", "1", "l", "I"]) {
    assert.ok(!TEMPORARY_PASSWORD_ALPHABET.includes(ch))
  }
})

test("provisória tem 10 caracteres do alfabeto e varia", () => {
  const values = new Set(
    Array.from({ length: 50 }, () => generateTemporaryPassword())
  )
  assert.equal(values.size, 50)
  for (const v of values) {
    assert.equal(v.length, 10)
    assert.ok([...v].every((ch) => TEMPORARY_PASSWORD_ALPHABET.includes(ch)))
    assert.equal(validateNewPassword(v).ok, true)
  }
})

test("player123 é bloqueada em qualquer caixa/espaço", () => {
  for (const v of ["player123", "Player123", " player123 ", "PLAYER123"]) {
    assert.equal(isBlockedPassword(v), true)
  }
  assert.equal(isBlockedPassword("player1234"), false)
})

test("tamanho conta depois do trim", () => {
  assert.deepEqual(validateNewPassword("  abc12  "), {
    ok: false,
    message: "A senha deve ter pelo menos 6 caracteres.",
  })
  assert.deepEqual(validateNewPassword(" abc123 "), { ok: true, value: "abc123" })
  assert.deepEqual(validateNewPassword("x".repeat(101)), {
    ok: false,
    message: "A senha deve ter no máximo 100 caracteres.",
  })
  assert.deepEqual(validateNewPassword("player123"), {
    ok: false,
    message: "Essa senha não pode ser usada. Escolha outra.",
  })
})
