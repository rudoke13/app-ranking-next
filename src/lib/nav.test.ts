import assert from "node:assert/strict"
import { test } from "node:test"

import { config } from "../proxy"
import { adminRouteRedirect, homePathFor } from "./admin-routes"
import { getNavItems, isNavItemActive, staffMoreLinks } from "./nav"

test("menu do jogador não muda: Geral, Ranking, Desafios, Regras, Perfil", () => {
  assert.deepEqual(
    getNavItems("player").map((item) => item.label),
    ["Geral", "Ranking", "Desafios", "Regras", "Perfil"]
  )
  assert.deepEqual(
    getNavItems("member").map((item) => item.label),
    ["Geral", "Ranking", "Desafios", "Regras", "Perfil"]
  )
  assert.equal(getNavItems("player").find((item) => item.label === "Regras")?.href, "/regulamento")
})

// Pedido do usuário (06/12/2026): o admin tem um menu só de admin, sem as
// páginas de jogador (Geral e Perfil).
test("menu da equipe: Painel, Ranking, Desafios, Rodadas, Usuários, Mais", () => {
  for (const role of ["admin", "collaborator"] as const) {
    const items = getNavItems(role)
    assert.deepEqual(
      items.map((item) => item.label),
      ["Painel", "Ranking", "Desafios", "Rodadas", "Usuários", "Mais"]
    )
    assert.deepEqual(
      items.map((item) => item.href),
      ["/admin", "/ranking", "/desafios", "/admin/rodadas", "/admin/usuarios", "/admin/mais"]
    )
    assert.ok(!items.some((item) => item.href === "/dashboard" || item.href === "/perfil"))
  }
})

// Revisão (06/12/2026): o Painel e o Mais mostram pendências; guardados por um
// pré-carregamento, ficavam até 5 minutos sem o que já foi resolvido.
test("menu da equipe: Painel e Mais sempre carregam na hora (sem pré-carregar)", () => {
  const items = getNavItems("admin")
  assert.deepEqual(
    items.filter((item) => item.prefetch === false).map((item) => item.label),
    ["Painel", "Mais"]
  )
  assert.ok(getNavItems("player").every((item) => item.prefetch !== false))
})

test("menu da equipe: cada página acende um item só", () => {
  const items = getNavItems("admin")
  const activeOn = (pathname: string) =>
    items.filter((item) => isNavItemActive(item, pathname)).map((item) => item.label)
  assert.deepEqual(activeOn("/admin"), ["Painel"])
  assert.deepEqual(activeOn("/admin/usuarios"), ["Usuários"])
  assert.deepEqual(activeOn("/admin/rodadas"), ["Rodadas"])
  assert.deepEqual(activeOn("/ranking"), ["Ranking"])
  for (const pathname of [
    "/admin/mais",
    "/admin/ponto-azul",
    "/admin/historico",
    "/admin/notificacoes",
    "/admin/configuracoes",
    "/admin/conta",
    "/regulamento",
  ]) {
    assert.deepEqual(activeOn(pathname), ["Mais"], pathname)
  }
  const player = getNavItems("player")
  assert.deepEqual(
    player.filter((item) => isNavItemActive(item, "/dashboard")).map((item) => item.label),
    ["Geral"]
  )
})

test("Mais: o admin vê tudo; o colaborador só o que pode abrir", () => {
  assert.deepEqual(
    staffMoreLinks("admin").map((link) => link.href),
    ["/admin/ponto-azul", "/admin/historico", "/admin/notificacoes", "/admin/configuracoes", "/regulamento", "/admin/conta"]
  )
  assert.deepEqual(
    staffMoreLinks("collaborator").map((link) => link.href),
    ["/admin/historico", "/regulamento", "/admin/conta"]
  )
  for (const href of staffMoreLinks("collaborator").map((link) => link.href)) {
    if (href.startsWith("/admin")) assert.equal(adminRouteRedirect(href, "collaborator"), null, href)
  }
})

test("página inicial: equipe no Painel, jogador no Geral", () => {
  assert.equal(homePathFor("admin"), "/admin")
  assert.equal(homePathFor("collaborator"), "/admin")
  assert.equal(homePathFor("player"), "/dashboard")
  assert.equal(homePathFor("member"), "/dashboard")
  assert.equal(homePathFor(undefined), "/dashboard")
})

test("rotas do admin: o Painel passa para quem está logado (o layout confere no banco)", () => {
  // Sem volta em círculo: o papel do cookie e o do banco podem divergir; o
  // layout do admin decide pelo banco e manda quem não é equipe para /dashboard.
  for (const role of ["admin", "collaborator", "player", "member"] as const) {
    assert.equal(adminRouteRedirect("/admin", role), null, role)
  }
  assert.equal(adminRouteRedirect("/admin/ponto-azul", "admin"), null)
  assert.equal(adminRouteRedirect("/admin/ponto-azul", "collaborator"), "/admin")
  assert.equal(adminRouteRedirect("/admin/configuracoes", "collaborator"), "/admin")
  assert.equal(adminRouteRedirect("/admin/notificacoes", "collaborator"), "/admin")
  for (const path of ["/admin/usuarios", "/admin/rodadas", "/admin/historico", "/admin/config", "/admin/mais", "/admin/conta"]) {
    assert.equal(adminRouteRedirect(path, "collaborator"), null, path)
  }
  assert.equal(adminRouteRedirect("/admin/usuarios", "player"), "/dashboard")
  assert.equal(adminRouteRedirect("/admin/mais", "member"), "/dashboard")
  assert.equal(adminRouteRedirect("/ranking", "player"), null)
})

test("a página do regulamento e o Painel exigem login", () => {
  assert.ok(config.matcher.includes("/regulamento/:path*"))
  assert.ok(config.matcher.includes("/admin/:path*"))
  assert.ok(config.matcher.includes("/historico/:path*"))
})
