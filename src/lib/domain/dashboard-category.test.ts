import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { pickDashboardCategory } from "./dashboard-category"

// B3 (spec 2026-12-04-blocos-6-7): quem joga em 2 categorias escolhe qual ver no Início.
test("categoria do Início: a pedida, se for dele; senão a de menor número", () => {
  const memberships = [{ rankingId: 3 }, { rankingId: 1 }]
  assert.equal(pickDashboardCategory(memberships, 3), 3)
  assert.equal(pickDashboardCategory(memberships, 9), 1)
  assert.equal(pickDashboardCategory(memberships, null), 1)
  assert.equal(pickDashboardCategory([], 2), null)
})

test("Início: rota e tela separam a categoria (pedido e guarda)", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8")
  const route = read("src/app/api/dashboard/route.ts")
  assert.match(route, /searchParams\.get\("categoria"\)/)
  assert.match(route, /const cacheKey = `\$\{session\.role\}:\$\{userId\}:\$\{/)
  assert.match(route, /pickDashboardCategory\(/)
  assert.match(route, /myCategories/)
  const screen = read("src/components/dashboard/DashboardCards.tsx")
  assert.match(screen, /\/api\/dashboard\?categoria=/)
  assert.match(screen, /dashboardCache\.key === /)
  assert.match(screen, /router\.replace\(/)
  assert.match(screen, /myCategories/)
})
