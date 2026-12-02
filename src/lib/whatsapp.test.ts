import assert from "node:assert/strict"
import { test } from "node:test"

import { isPlaceholderPhone } from "./whatsapp"

test("telefone de teste em qualquer formato", () => {
  for (const p of ["(11) 99999-0000", "11999990000", "+55 11 99999-0000", "5511999990000"]) {
    assert.equal(isPlaceholderPhone(p), true, p)
  }
  for (const p of ["(12) 99999-0000", null, "", undefined]) {
    assert.equal(isPlaceholderPhone(p), false, String(p))
  }
})
