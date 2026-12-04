import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { noRoundWindowState, pickOpenRound, resolveChallengeWindows } from "./challenges"
import { isOpenMonthValue } from "./round-lifecycle"

// Spec 2026-12-04-rodadas-independentes-design.md (R1, R5, R7, R9).

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

test("mês aberto: só o da rodada aberta; sem rodada aberta, nenhum", () => {
  assert.equal(isOpenMonthValue("2027-02", "2027-02"), true)
  assert.equal(isOpenMonthValue("2027-02", "2027-03"), false)
  // Antes, sem rodada aberta, qualquer mês contava como aberto.
  assert.equal(isOpenMonthValue(null, "2027-02"), false)
})

test("abrir usa trava por categoria e update condicional", () => {
  const lifecycle = source("./round-lifecycle.ts")
  assert.match(lifecycle, /pg_advisory_xact_lock\(CAST\(\$\{ROUND_OPEN_LOCK_NAMESPACE\} AS integer\), CAST\(\$\{rankingId\} AS integer\)\)/)
  // Só abre o que ainda está programado (duas aberturas ao mesmo tempo não abrem duas).
  assert.match(lifecycle, /updateMany\(\{\s*where: \{ id: [^}]*status: "draft" \}/)
  assert.doesNotMatch(lifecycle, /ROUND_OPEN_LOCK_NAMESPACE = 2_000_000_001\b/)
})

test("fechar rodada não abre a próxima por conta própria", () => {
  const actions = source("./round-actions.ts")
  assert.doesNotMatch(actions, /export async function rolloverRound/)
  assert.doesNotMatch(actions, /export async function closeMonth/)
  assert.match(actions, /export async function closeRound/)
  // Depois de fechar, só abre a programada cuja data já chegou (R5).
  assert.match(actions, /openDueRounds\(new Date\(\), /)
  const route = source("../../app/api/admin/rankings/[id]/rollover/route.ts")
  assert.match(route, /closeRound\(/)
  assert.doesNotMatch(route, /targetMonth/)
})

test("rodada aberta: a da categoria, senão a geral; nenhuma = sem rodada", () => {
  const category = { reference_month: new Date("2027-02-01T00:00:00Z") }
  const general = { reference_month: new Date("2027-01-01T00:00:00Z") }
  assert.equal(pickOpenRound(category, general), category)
  assert.equal(pickOpenRound(null, general), general)
  assert.equal(pickOpenRound(null, null), null)
})

test("sem rodada aberta não há janela de desafio (nada do calendário)", async () => {
  const window = await resolveChallengeWindows(1, new Date("2027-02-10T12:00:00Z"), {
    openRankingRound: null,
    openGlobalRound: null,
  })
  assert.equal(window, null)
})

test("sem rodada aberta: fase fechada, ninguém desafia, texto Sem rodada aberta", () => {
  assert.deepEqual(noRoundWindowState(), {
    phase: "closed",
    canChallenge: false,
    requiresBlue: false,
    requiresRegular: false,
    message: "Sem rodada aberta",
    unlockAt: null,
  })
  // Ranking e Início usam esse estado quando não há janela.
  const players = source("../../app/api/rankings/[id]/players/route.ts")
  assert.match(players, /noRoundWindowState\(\)/)
  const dashboard = source("./dashboard-player-loader.ts")
  assert.match(dashboard, /noRoundWindowState\(\)/)
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R3): as duas
// aberturas aplicam as voltas na mesma transação, só quando abriram a rodada
// de fato, e a foto de início e os avisos vêm depois do commit.
test("abertura da rodada aplica as voltas da licença nos dois caminhos", () => {
  const lifecycle = source("./round-lifecycle.ts")
  const slice = (from: string, to: string) => lifecycle.slice(lifecycle.indexOf(from), lifecycle.indexOf(to))
  const due = slice("export async function openDueRounds", "export async function openRoundNow")
  const now = slice("export async function openRoundNow", "async function categoryRoundMonths")
  for (const body of [due, now]) {
    assert.ok(body.indexOf("updated.count") < body.indexOf("applyLicenseReturns(tx"), "aplica depois de abrir")
    assert.ok(body.indexOf("applyLicenseReturns(tx") < body.indexOf("afterLicenseReturns("), "foto e aviso depois")
    assert.match(body, /timeout: 60_000/)
  }
})
