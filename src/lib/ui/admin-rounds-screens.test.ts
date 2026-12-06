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

// Painel do admin (06/12/2026): Rodadas fica no menu de baixo da equipe.
test("Admin tem atalho para Rodadas (no menu)", () => {
  assert.ok(source("../nav.ts").includes('href: "/admin/rodadas"'))
})

// Spec 2026-12-04-historico-acoes-design.md, R5: Ordenação manual pede o motivo
// (o jogador vai ver) e grava tudo numa transação com o registro.
test("Ordenação manual: motivo obrigatório na tela e no servidor", () => {
  const list = source("../../components/ranking/RankingList.tsx")
  assert.match(list, /title: "Motivo do ajuste"/)
  assert.match(list, /O jogador vai ver este motivo\./)
  assert.match(list, /orderedUserIds[\s\S]{0,200}reason/)

  const route = source("../../app/api/admin/rankings/[id]/reorder/route.ts")
  assert.match(route, /REASON_REQUIRED_MESSAGE/)
  assert.match(route, /cleanReason\(/)
  assert.match(route, /\$transaction\(/)
  assert.match(route, /action: "manual_order"/)
})

test("Salvar, Restaurar, Fechar mês e rodadas gravam o registro", () => {
  const actions = source("../domain/round-actions.ts")
  for (const code of ["month_saved", "month_restored", "month_closed"]) {
    assert.match(actions, new RegExp(`action: "${code}"`))
  }
  const lifecycle = source("../domain/round-lifecycle.ts")
  assert.match(lifecycle, /action: "round_opened"/)
  assert.match(source("../../app/api/admin/rounds/route.ts"), /action: "rounds_programmed"/)
  const roundRoute = source("../../app/api/admin/rounds/[id]/route.ts")
  assert.match(roundRoute, /action: "round_edited"/)
  assert.match(roundRoute, /action: "round_deleted"/)
  assert.match(source("../../app/api/admin/rankings/route.ts"), /action: "category_created"/)
  assert.match(source("../../app/api/admin/rankings/[id]/route.ts"), /action: "category_edited"/)
  assert.match(source("../../app/api/admin/app-settings/route.ts"), /action: "settings_changed"/)
})

test("Histórico de ações: link no Mais, tela e acesso do colaborador", () => {
  const nav = source("../nav.ts")
  assert.ok(nav.includes('href: "/admin/historico"'), "falta o link")
  assert.ok(nav.includes("Histórico de ações"), "falta o texto do link")
  // As telas do colaborador ficam nas regras de rota que o proxy usa.
  const routes = source("../admin-routes.ts")
  assert.match(routes, /"\/admin\/historico"/)
  const page = source("../../app/(app)/admin/historico/page.tsx")
  for (const text of [
    "/api/admin/actions",
    "Carregar mais",
    "Ver posições",
    "Registrado depois · sem data",
    "Automático",
    "Jogadores",
    "Desafios",
    "Ranking e rodadas",
    "Configurações",
  ]) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
})

test("Programar datas: nomes do regulamento e aplicar às outras categorias (6.4)", async () => {
  const { ROUND_DATE_FIELDS } = await import("./admin-rounds-view")
  assert.deepEqual(ROUND_DATE_FIELDS.map((field) => field.label), [
    "Abertura",
    "Janela do ponto azul: início",
    "Janela do ponto azul: fim",
    "Desafios livres a partir de",
    "Desafios livres até",
    "Prazo dos jogos (encerramento)",
  ])
  const route = source("../../app/api/admin/rounds/[id]/route.ts")
  assert.match(route, /applyToOthers: z\.boolean\(\)\.optional\(\)/)
  assert.match(route, /planSameDatesForOthers\(/)
  assert.match(route, /\.sort\(\(a, b\) => a - b\)\) await lockCategory\(tx, id\)/)
  assert.match(route, /planEdit\([\s\S]*?false\s*\)/)
  // A tela usa as mesmas categorias ativas da rota (o admin recebe também as inativas em /api/rankings).
  const list = source("../../app/api/admin/rounds/route.ts")
  assert.match(list, /activeCategories/)
  const page = source("../../app/(app)/admin/rodadas/page.tsx")
  assert.match(page, /activeCategories/)
  assert.match(page, /Aplicar as mesmas datas à rodada de/)
  assert.match(page, /applyToOthers/)
  assert.match(page, /Ficam de fora:/)
  // Todas as outras de fora: o app avisa mesmo sem a opção de aplicar.
  assert.match(page, /Nenhuma outra categoria pode receber as mesmas datas de \$?\{sameDates\.when\}/)
  assert.match(page, /sameDates && sameDates\.skipped\.length > 0 \?/)
  assert.doesNotMatch(page, /sameDates\.names\.length > 0 && sameDates\.skipped\.length > 0/)
})

// Pedido do usuário (06/12/2026): o "Abrir agora" também no quadro
// "Administração da rodada" do Ranking. Abre com as datas programadas (as
// datas não mudam), só para o admin, e só para a rodada programada.
test("Ranking: Abrir agora na próxima rodada programada (forma)", () => {
  const list = readFileSync(new URL("../../components/ranking/RankingList.tsx", import.meta.url), "utf8")
  assert.match(list, /`\/api\/admin\/rounds\/\$\{nextRound\.id\}\/open`/)
  assert.match(list, /nextRound\.state === "programada" && canManageAll && !hasOpenRound/)
  assert.ok(list.includes("As datas não mudam"), "o aviso diz que as datas não mudam")
  assert.match(list, /adminActionLoading === "open"/)
})

// Revisão (06/12/2026): depois de "Fechar rodada", a tela fica presa no mês que
// fechou. Ao abrir a próxima, a tela tem de soltar esse mês e mostrar a rodada
// aberta; senão volta para a fechada quando a fase muda.
test("Ranking: Abrir agora solta o mês fechado e mostra a rodada aberta", () => {
  const list = readFileSync(new URL("../../components/ranking/RankingList.tsx", import.meta.url), "utf8")
  const start = list.indexOf("const handleOpenRoundNow")
  const body = list.slice(start, list.indexOf("const categoryCards", start))
  assert.match(body, /setAdminMonth\(""\)/)
  assert.match(body, /refreshPlayers\(playersData\.ranking\.id, "", \{ bypassCache: true \}\)/)
  assert.doesNotMatch(body, /refreshPlayers\(playersData\.ranking\.id, nextRound\.referenceMonth/)
})
