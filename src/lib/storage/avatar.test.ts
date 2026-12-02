import assert from "node:assert/strict"
import { test } from "node:test"

import { isOwnAvatarUrl } from "./avatar"

const P = "https://s3.x/bucket/avatars/1/"

test("aceita a foto do próprio usuário nos formatos enviados", () => {
  for (const ext of ["png", "jpg", "jpeg", "webp"]) {
    assert.equal(isOwnAvatarUrl({ url: `${P}1733150000000.${ext}`, userPrefixUrl: P }), true, ext)
  }
})

test("recusa foto de outro usuário com prefixo parecido", () => {
  assert.equal(
    isOwnAvatarUrl({ url: "https://s3.x/bucket/avatars/12/1.png", userPrefixUrl: P }),
    false
  )
})

test("recusa caminho com ../, query string ou extensão fora da lista", () => {
  assert.equal(isOwnAvatarUrl({ url: `${P}../2/1.png`, userPrefixUrl: P }), false)
  assert.equal(isOwnAvatarUrl({ url: `${P}1.png?x=1`, userPrefixUrl: P }), false)
  assert.equal(isOwnAvatarUrl({ url: `${P}1.gif`, userPrefixUrl: P }), false)
})

test("recusa outro host", () => {
  assert.equal(
    isOwnAvatarUrl({ url: "https://evil.x/bucket/avatars/1/1.png", userPrefixUrl: P }),
    false
  )
})
