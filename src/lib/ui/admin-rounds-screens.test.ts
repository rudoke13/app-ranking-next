import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "node:test"

// Spec 2026-12-04-rodadas-independentes-design.md, "Telas": a rodada é
// programada em Admin → Rodadas; o painel do Ranking só fecha a rodada aberta
// (não abre a próxima) e mostra a próxima programada.

const path = (relative: string) => new URL(relative, import.meta.url)
const source = (relative: string) => readFileSync(path(relative), "utf8")

test("painel do Ranking: fechar rodada sem escolher a próxima", () => {
  const list = source("../../components/ranking/RankingList.tsx")
  for (const gone of ["Abrir rodada em", "nextRoundMonth", "targetMonth", "closeTargetOptions", "Fechar mês", "/admin/config"]) {
    assert.equal(list.includes(gone), false, `ainda tem "${gone}"`)
  }
  for (const text of ["Fechar rodada", 'href="/admin/rodadas"', "Nenhuma rodada programada", "Programar rodadas", "roundState"]) {
    assert.ok(list.includes(text), `falta "${text}"`)
  }
})

test("painel do Ranking sem rodada aberta: Atualizar desligado e 'Agora' no seletor", () => {
  const list = source("../../components/ranking/RankingList.tsx")
  assert.match(list, /onClick=\{\(\) => runAdminAction\("recalculate"\)\}\s*disabled=\{\s*!hasOpenRound \|\|/)
  assert.match(list, /adminRoundOptionLabel\(\{/)
})

test("Ranking recebe a rodada aberta, a próxima e os nomes das rodadas", () => {
  const route = source("../../app/api/rankings/[id]/players/route.ts")
  assert.match(route, /roundState: await roundStateFor\(/)
  assert.match(route, /roundLabels: Object\.fromEntries\(/)
})

test("Programar datas antigo vai para Rodadas e a rota antiga sai", () => {
  const page = source("../../app/(app)/admin/config/page.tsx")
  assert.match(page, /redirect\("\/admin\/rodadas"\)/)
  assert.equal(page.includes("use client"), false)
  // Criava rodada já aberta (padrão do banco), sem as regras novas.
  assert.equal(existsSync(path("../../app/api/admin/config/route.ts")), false)
})

test("Admin → Rodadas: programar, editar, abrir agora e excluir", () => {
  const page = source("../../app/(app)/admin/rodadas/page.tsx")
  for (const text of [
    "Programar rodadas",
    "Editar datas",
    "Abrir agora",
    "Excluir",
    "Ajustar datas e abrir",
    "Ir para o Ranking",
    "Fechadas (últimas 12)",
    "cascade",
    "buildProgramRows",
    "editPreview",
    "lateSuggestion",
  ]) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
  assert.equal(page.includes("Criar rodada"), false)
})

test("Admin tem atalho para Rodadas", () => {
  assert.ok(source("../../app/(app)/admin/usuarios/page.tsx").includes('href="/admin/rodadas"'))
})
