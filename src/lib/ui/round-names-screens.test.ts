import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Spec 2026-12-04-rodadas-independentes-design.md (R9 e R11): sem rodada aberta,
// Ranking, Início e Desafios avisam e mostram a próxima; onde aparecia só o mês
// da rodada, aparece "Nª rodada de AAAA · <mês>".

const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8")

test("Ranking: aviso sem rodada acima da lista e nomes no seletor", () => {
  const list = source("../../components/ranking/RankingList.tsx")
  assert.match(list, /noRoundText\(nextRound\)/)
  assert.match(list, /playersData\?\.roundLabels \?\? \{\}/)
  assert.match(list, /rankingRowActions\(\{ canManage, editing, isPastMonth, hasOpenRound \}\)/)
})

test("Desafios: aviso acima do filtro e nomes das rodadas", () => {
  const client = source("../../components/challenges/DesafiosClient.tsx")
  assert.match(client, /setNoRound\(noRoundFor\(data\)\)/)
  assert.match(client, /mapMonthsToOptions\(data\.months, data\.labels\)/)
  const route = source("../../app/api/challenges/months/route.ts")
  assert.match(route, /labels: challengeMonthLabels\(/)
  assert.match(route, /nextRound: currentMonth/)
})

test("Início: próxima rodada e nomes", () => {
  const loader = source("../domain/dashboard-player-loader.ts")
  assert.match(loader, /roundLabel: roundLabels\.get\(roundMonth\)/)
  assert.match(loader, /nextRound,/)
  assert.match(source("../domain/dashboard-categories-loader.ts"), /roundLabel: roundMonth \?/)
})

test("Histórico: blocos com o nome da rodada", () => {
  assert.match(
    source("../domain/player-history-loader.ts"),
    /label: roundLabels\.get\(item\.month\) \?\? formatMonthYearPt\(item\.month\)/
  )
})
