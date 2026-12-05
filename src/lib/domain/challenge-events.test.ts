import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { licenseReturnFromCreatedEvent } from "./month-flow"

// No banco real, challenge_events.payload é texto (no de teste é jsonb). Busca
// "dentro" do JSON (payload: { path: [...] }) quebra lá com "operator does not
// exist: text #> text[]". A marca do jogo de volta é lida no app.

test("marca do jogo de volta lida do evento, objeto ou texto", () => {
  assert.equal(licenseReturnFromCreatedEvent({ license_return: true }), true)
  assert.equal(licenseReturnFromCreatedEvent('{"license_return":true,"access":false}'), true)
  assert.equal(licenseReturnFromCreatedEvent('{"access":true}'), false)
  assert.equal(licenseReturnFromCreatedEvent("não é json"), false)
  assert.equal(licenseReturnFromCreatedEvent(null), false)
})

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : []
  })

test("nenhuma busca por caminho dentro do payload dos eventos", () => {
  const root = path.join(process.cwd(), "src")
  const offenders = sourceFiles(root).filter((file) => /payload:\s*\{\s*path:/.test(readFileSync(file, "utf8")))
  assert.deepEqual(offenders.map((file) => path.relative(process.cwd(), file)), [])
})

test("lista de Desafios, cancelar e Início usam a leitura no app", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8")
  for (const file of [
    "src/app/api/challenges/route.ts",
    "src/app/api/challenges/[id]/cancel/route.ts",
    "src/lib/domain/dashboard-player-loader.ts",
  ]) {
    assert.match(read(file), /licenseReturnChallengeIds\(/, file)
  }
  assert.match(read("src/lib/domain/license-return.ts"), /export async function licenseReturnChallengeIds\(/)
})
