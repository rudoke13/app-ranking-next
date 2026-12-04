import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

// Spec 2026-12-04-rodadas-independentes-design.md (R2): o mês de um jogo é o
// mês da rodada dele (challenges.round_id → rounds.reference_month). Nenhuma
// tela ou cálculo decide o mês pela data marcada ou pela data do resultado.

const SRC = fileURLToPath(new URL("../../", import.meta.url))

const FORBIDDEN: Array<[string, RegExp]> = [
  ["challengeReferenceDate", /challengeReferenceDate/],
  ["date_trunc pela data do jogo", /date_trunc\('month',\s*(c\.)?(scheduled_for|played_at)/],
  ["to_char pela data do jogo", /to_char\((c\.)?(scheduled_for|played_at)/],
  ["appMonthOf da data do jogo", /appMonthOf\((new Date\()?[\w.]*(scheduled_for|scheduledFor|played_at|playedAt)/],
  ["mês pelo texto da data", /scheduledFor\.slice\(0, 7\)/],
  ["monthStartFrom da data do jogo", /monthStartFrom\([\w.]*(scheduled_for|scheduledFor|scheduledFor)/],
  ["período do mês pela data marcada", /scheduled_for: \{\s*gte:/],
  ["período do mês pela data do resultado", /played_at: \{\s*gte:/],
]

// Única exceção: a migração que liga os jogos antigos à rodada (round_id) usa
// o mês da data marcada, que era como eles contavam antes.
const ALLOWED = new Set(["lib/domain/round-backfill.ts"])

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.ts$/.test(name)) return []
    return [path]
  })

test("nada em src decide o mês do jogo pela data", () => {
  const found: string[] = []
  for (const file of sourceFiles(SRC)) {
    if (ALLOWED.has(relative(SRC, file))) continue
    const text = readFileSync(file, "utf8")
    for (const [label, pattern] of FORBIDDEN) {
      if (pattern.test(text)) found.push(`${relative(SRC, file)}: ${label}`)
    }
  }
  assert.deepEqual(found, [])
})

// Rodada programada (ainda não aberta) não é mês jogado: não entra nas listas
// de meses, na "rodada anterior" do W.O. nem nos meses do ponto azul.
test("listas de meses ignoram rodadas programadas", () => {
  const expected: Array<[string, number]> = [
    ["app/api/rankings/[id]/players/[userId]/history/route.ts", 1],
    ["app/api/rankings/[id]/players/route.ts", 1],
    ["app/api/challenges/months/route.ts", 1],
    ["lib/domain/blue-point.ts", 1],
    ["lib/domain/walkover-penalty.ts", 2],
    ["lib/domain/player-history-loader.ts", 1],
  ]
  for (const [file, count] of expected) {
    const text = readFileSync(join(SRC, file), "utf8")
    assert.equal(text.match(/status: \{ not: "draft" \}/g)?.length ?? 0, count, file)
  }
})
