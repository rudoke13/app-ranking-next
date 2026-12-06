import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Envio 3 (spec 2026-12-04-blocos-6-7, 6.3 e 6.9): colunas novas e o tipo de
// notificação do lembrete. O SQL roda no banco real antes do código.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

test("SQL do Envio 3: colunas, valores iniciais e tipo novo, sem erro ao rodar de novo", () => {
  const sql = read("../../../prisma/envio3.sql")
  for (const line of [
    "ADD COLUMN IF NOT EXISTS challenge_range INTEGER NOT NULL DEFAULT 10",
    "ADD COLUMN IF NOT EXISTS has_access_challenge BOOLEAN NOT NULL DEFAULT false",
    "ADD COLUMN IF NOT EXISTS access_from_position INTEGER",
    "ADD COLUMN IF NOT EXISTS in_close_all BOOLEAN NOT NULL DEFAULT false",
    "ADD COLUMN IF NOT EXISTS challenger_walkover_justified BOOLEAN NOT NULL DEFAULT false",
    "ADD COLUMN IF NOT EXISTS challenged_walkover_justified BOOLEAN NOT NULL DEFAULT false",
    "ADD COLUMN IF NOT EXISTS deadline_reminder_sent_at TIMESTAMP(3)",
    "ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'match_deadline_reminder'",
  ]) {
    assert.ok(sql.includes(line), `falta: ${line}`)
  }
  assert.match(sql, /access_from_position = 30[\s\S]*?slug = 'ranking-masculino'/)
  assert.match(sql, /access_from_position = 10[\s\S]*?slug = 'ranking-feminino'/)
  assert.match(sql, /access_from_position = 20[\s\S]*?slug = 'ranking-master-45'/)
  assert.equal((sql.match(/has_access_challenge = true, access_from_position = \d+, in_close_all = true/g) ?? []).length, 3)
  // Só preenche o que ainda não foi configurado: rodar de novo não desfaz a tela.
  assert.equal((sql.match(/AND has_access_challenge = false AND access_from_position IS NULL AND in_close_all = false/g) ?? []).length, 3)
})

test("schema do Prisma com os mesmos campos", () => {
  const schema = read("../../../prisma/schema.prisma")
  const rankings = schema.slice(schema.indexOf("model rankings {"), schema.indexOf("}", schema.indexOf("model rankings {")))
  assert.match(rankings, /challenge_range\s+Int\s+@default\(10\)/)
  assert.match(rankings, /has_access_challenge\s+Boolean\s+@default\(false\)/)
  assert.match(rankings, /access_from_position\s+Int\?/)
  assert.match(rankings, /in_close_all\s+Boolean\s+@default\(false\)/)
  const challenges = schema.slice(schema.indexOf("model challenges {"), schema.indexOf("}", schema.indexOf("model challenges {")))
  assert.match(challenges, /challenger_walkover_justified\s+Boolean\s+@default\(false\)/)
  assert.match(challenges, /challenged_walkover_justified\s+Boolean\s+@default\(false\)/)
  assert.match(challenges, /deadline_reminder_sent_at\s+DateTime\?\s+@db\.Timestamp\(3\)/)
  const types = schema.slice(schema.indexOf("enum notification_type {"), schema.indexOf("}", schema.indexOf("enum notification_type {")))
  assert.match(types, /match_deadline_reminder/)
})
