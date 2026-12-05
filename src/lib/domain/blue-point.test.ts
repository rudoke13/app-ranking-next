import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Ponto azul no banco (spec 2026-12-04-blocos-6-7-design.md, A1). A prova com o
// banco fica no fluxo de teste e na conferência de fevereiro; aqui só a forma.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

test("Salvar e Modo edição avaliam o ponto azul depois da rodada salva, contando ela", () => {
  const actions = source("./round-actions.ts")
  const evaluate = actions.slice(actions.indexOf("const evaluateBluePoints"), actions.indexOf("export class MonthFlowError"))
  assert.match(evaluate, /evaluateBluePointAfterRound\(\{/)
  assert.match(evaluate, /roundMonth: monthStart/)
})

test("a avaliação usa a regra pura e o registro da abertura", () => {
  const blue = source("./blue-point.ts")
  assert.match(blue, /export async function evaluateBluePointAfterRound\(/)
  assert.match(blue, /export async function loadBlueRounds\(/)
  assert.match(blue, /blueStreaks\(/)
  assert.match(blue, /noReachableOpponent\(\{/)
  assert.match(blue, /blueDecision\(\{/)
  assert.match(blue, /BLUE_RECORD_FROM/)
  assert.match(blue, /blue_point_history\.findMany/)
  // "ponto azul não desafia ponto azul" não entra mais no "sem adversário"
  assert.doesNotMatch(blue, /member\.is_blue_point && target\.is_blue_point/)
  // os meses da sequência vão até a rodada R, inclusive
  assert.match(blue, /lte: monthKey/)
})

test("rodadas seguidas vêm da lista de rodadas, não de fotos soltas", () => {
  const blue = source("./blue-point.ts")
  const months = blue.slice(
    blue.indexOf("const resolveRecentReferenceMonthKeys"),
    blue.indexOf("export type BluePointReason")
  )
  // Foto de início solta (ex.: dezembro/2026 na categoria 3, sem rodada) não vira rodada.
  assert.doesNotMatch(months, /ranking_snapshots/)
  // Rodadas antigas sem categoria valem para todas.
  assert.match(months, /\{ ranking_id: null \}/)
})

test("painel do admin: com rodada aberta, avalia a própria rodada (bate com o Salvar)", () => {
  const route = source("../../app/api/admin/blue-point-history/route.ts")
  // Com rodada aberta: a mesma conta do Salvar (depois da rodada, contando ela).
  assert.match(route, /evaluateBluePointAfterRound\(\{\s*rankingId: ranking\.id,\s*roundMonth: openMonth,/)
  assert.match(route, /resolveSnapshotPositions\(ranking\.id, openMonth\)/)
  // Sem rodada aberta: o que vale agora (depois da última rodada).
  assert.match(route, /: await getBluePointEvaluation\(\{ rankingId: ranking\.id, monthStart: fallbackMonth \}\)/)
})
