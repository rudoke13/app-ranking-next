import assert from "node:assert/strict"
import { test } from "node:test"

import { forceServerUtc } from "./server-time-zone"

// O servidor roda em UTC: várias contas de mês leem a data "local" do
// processo. Se alguém puser outro fuso no painel, o app volta para UTC.
test("servidor com fuso de Brasília volta para UTC", () => {
  const before = process.env.TZ
  try {
    process.env.TZ = "America/Sao_Paulo"
    assert.equal(new Date(2026, 11, 1).toISOString(), "2026-12-01T03:00:00.000Z")
    forceServerUtc()
    assert.equal(process.env.TZ, "UTC")
    assert.equal(new Date(2026, 11, 1).toISOString(), "2026-12-01T00:00:00.000Z")
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})
