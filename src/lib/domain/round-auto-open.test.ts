import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { shouldRunAutoOpen } from "./round-auto-open"

// Spec 2026-12-04-rodadas-independentes-design.md (R5): a rodada programada abre
// sozinha na data. Um relógio no servidor e as telas que leem a rodada conferem.

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

test("abrir sozinha: no máximo uma conferência a cada 30 s", () => {
  const now = 1_800_000_000_000
  assert.equal(shouldRunAutoOpen(null, now, 30_000), true)
  assert.equal(shouldRunAutoOpen(now - 29_000, now, 30_000), false)
  assert.equal(shouldRunAutoOpen(now - 30_000, now, 30_000), true)
})

test("o relógio só liga no servidor Node", () => {
  const instrumentation = source("../../instrumentation.ts")
  const guard = instrumentation.indexOf('if (process.env.NEXT_RUNTIME !== "nodejs") return')
  const start = instrumentation.indexOf("startRoundAutoOpen()")
  assert.ok(guard >= 0, "sem a checagem do runtime")
  assert.ok(start > guard, "startRoundAutoOpen antes da checagem do runtime")
})

test("as telas que leem a rodada conferem a abertura antes", () => {
  const routes: Array<[string, string]> = [
    ["../../app/api/rankings/[id]/players/route.ts", "const [openRankingRound, openGlobalRound, canManage]"],
    ["../../app/api/dashboard/route.ts", "openGlobalRound, receivedChallenges"],
    ["../../app/api/challenges/months/route.ts", "const [rounds, challenges, openRounds, challengeMonths, roundMonthRows, drafts]"],
    ["../../app/api/challenges/route.ts", "const openRound = await findOpenRound(rankingId)"],
  ]
  for (const [path, roundRead] of routes) {
    const text = source(path)
    const ensure = text.indexOf("await ensureRoundsOpened()")
    const read = text.indexOf(roundRead)
    assert.ok(ensure >= 0, `${path}: sem ensureRoundsOpened`)
    assert.ok(read > ensure, `${path}: lê a rodada antes de conferir a abertura`)
  }
})
