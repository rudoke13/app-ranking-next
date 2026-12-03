import assert from "node:assert/strict"
import { test } from "node:test"

import { buildTemporaryPasswordMessage } from "./temporary-password-message"

const expected =
  "Olá, Ana! Seu acesso ao ranking:\nE-mail: ana@x.com\nSenha provisória: AbC234xyzK\nNo primeiro acesso você vai criar a sua própria senha.\nhttps://app.exemplo/login"

test("mensagem da provisória", () => {
  assert.equal(
    buildTemporaryPasswordMessage({
      firstName: "Ana",
      email: "ana@x.com",
      password: "AbC234xyzK",
      appUrl: "https://app.exemplo",
    }),
    expected
  )
})

test("mensagem da provisória com barra no fim do endereço", () => {
  assert.equal(
    buildTemporaryPasswordMessage({
      firstName: "Ana",
      email: "ana@x.com",
      password: "AbC234xyzK",
      appUrl: "https://app.exemplo/",
    }),
    expected
  )
})
