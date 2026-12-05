import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

// "Verificar bloqueio" e "Destravar pendentes" (Admin → Usuários) olham a
// rodada certa: a aberta da categoria; sem rodada aberta, a última rodada
// (rodadas independentes: novembro e fevereiro não são meses seguidos).
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8")
const between = (source: string, start: string, end: string) => {
  const from = source.indexOf(start)
  assert.ok(from >= 0, start)
  return source.slice(from, source.indexOf(end, from))
}

test("tela: Verificar bloqueio e Destravar não perguntam o mês", () => {
  const page = read("src/app/(app)/admin/usuarios/page.tsx")
  const inspect = between(page, "const inspectChallengeLocks", "const unlockPendingChallenges")
  const unlock = between(page, "const unlockPendingChallenges", "const deleteBlockingChallenge")
  for (const body of [inspect, unlock]) {
    assert.doesNotMatch(body, /promptMonthKey\(/)
    assert.doesNotMatch(body, /\bmonth,/)
  }
  assert.match(inspect, /round_label/)
})

test("rota: sem mês, usa a rodada aberta ou a última rodada da categoria", () => {
  const route = read("src/app/api/admin/users/[id]/challenge-lock/route.ts")
  const resolve = between(route, "async function resolveMonthWindow", "function buildRoundPeriodFilter")
  assert.match(resolve, /findOpenRound\(rankingId\)/)
  assert.match(resolve, /status: \{ not: "draft" \}/)
  assert.doesNotMatch(resolve, /new Date\(\)/)
  assert.match(route, /round_label: /)
})
