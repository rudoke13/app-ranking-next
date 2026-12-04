import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// O jogador vê o motivo das mudanças da própria posição
// (spec 2026-12-04-historico-acoes-design.md, R4): Dashboard e "Por que mudou?".

const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8")

test("Dashboard: bloco 'Depois de <mês>' abaixo do Ver por quê", () => {
  const loader = source("../domain/dashboard-player-loader.ts")
  assert.match(loader, /loadPositionLog\(rankingId, userId\)/)
  assert.match(loader, /openPeriodBlock\(/)
  const page = source("../../components/dashboard/PlayerDashboard.tsx")
  assert.ok(page.includes("positionLog.title"), "falta o título do bloco")
  assert.ok(page.indexOf("Ver por quê") < page.indexOf("positionLog.title"), "o bloco fica abaixo do Ver por quê")
})

test("Por que mudou?: registro só quando o próprio jogador olha", () => {
  const loader = source("../domain/position-change-loader.ts")
  assert.match(loader, /withLog/)
  assert.match(loader, /monthPeriodLines\(/)
  const route = source("../../app/api/rankings/[id]/players/[userId]/history/route.ts")
  assert.match(route, /withLog: viewerId === targetUserId/)
  const history = source("../domain/player-history-loader.ts")
  assert.match(history, /withLog: isSelf/)
})

test("Por que mudou?: grupo 'Antes de a rodada começar' na explicação usada pelas telas", () => {
  const details = source("../../components/ranking/PositionChangeDetails.tsx")
  assert.ok(details.includes("Antes de a rodada começar"))
  assert.match(details, /change\.beforeRound/)
  // O histórico e o Dashboard usam a mesma explicação.
  assert.match(source("../../components/history/PlayerHistory.tsx"), /<PositionChangeExplanation change=/)
  assert.match(source("../../components/dashboard/PlayerDashboard.tsx"), /<PositionChangeExplanation change=/)
})

test("loader: mudanças com a mesma hora saem na ordem em que foram gravadas", () => {
  assert.match(source("../domain/position-log-loader.ts"), /orderBy: \{ action_id: "asc" \}/)
})
