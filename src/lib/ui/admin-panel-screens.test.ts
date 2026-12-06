import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "node:test"

// Painel do admin (pedido do usuário, 06/12/2026): o admin fica só com as
// telas de admin; Geral, Perfil e Meu histórico são do jogador.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

test("equipe que abre Geral, Perfil ou Meu histórico vai para o Painel ou Minha conta (forma)", () => {
  // O papel vem do banco (getSessionFromCookies), o mesmo que o layout do
  // admin usa: os dois nunca mandam um para o outro em círculo.
  const dashboard = source("../../app/(app)/dashboard/page.tsx")
  assert.match(dashboard, /if \(hasStaffAccess\(session\)\) redirect\("\/admin"\)/)
  const profile = source("../../app/(app)/perfil/page.tsx")
  assert.match(profile, /if \(hasStaffAccess\(session\)\) redirect\("\/admin\/conta"\)/)
  const history = source("../../app/(app)/historico/page.tsx")
  assert.match(history, /if \(hasStaffAccess\(session\)\) redirect\("\/admin"\)/)
  const layout = source("../../app/(app)/admin/layout.tsx")
  assert.match(layout, /redirect\("\/dashboard"\)/)
})

test("proxy usa as regras de rota do admin e não manda mais /admin para Usuários (forma)", () => {
  const proxy = source("../../proxy.ts")
  assert.match(proxy, /adminRouteRedirect\(pathname, session\.role\)/)
  assert.doesNotMatch(proxy, /redirect\(new URL\("\/admin\/usuarios"/)
})

test("Painel: página com pendências, categorias e atalhos (forma)", () => {
  const page = source("../../app/(app)/admin/page.tsx")
  for (const text of ["loadAdminPanel(", "Pendências", "Nada pendente agora.", "Categorias", "Atalhos", 'export const dynamic = "force-dynamic"']) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
  const loader = source("../domain/admin-panel-loader.ts")
  for (const text of ["ensureRoundsOpened(", "getAllowedRankingIds(", "loadCategorySummaries(", "roundStateFor(", "findOpenRound(", "countPendingRemovalRequests(", "adminPanelView("]) {
    assert.ok(loader.includes(text), `falta "${text}"`)
  }
  // Pedidos de saída: só o admin (o colaborador não abre essa tela).
  assert.match(loader, /hasAdminAccess\(session\)/)
  // Só o admin muda datas de rodada.
  assert.match(loader, /canEditRounds: hasAdminAccess\(session\)/)
})

test("Mais e Minha conta existem; a conta tem os dados e a senha (forma)", () => {
  const more = source("../../app/(app)/admin/mais/page.tsx")
  assert.match(more, /staffMoreLinks\(/)
  const account = source("../../app/(app)/admin/conta/page.tsx")
  assert.match(account, /<ProfileForm/)
  assert.match(account, /<AvatarUploader/)
  assert.ok(account.includes("Minha conta"))
})

test("topo: o logo leva à página inicial do papel; a equipe abre Minha conta pelo nome (forma)", () => {
  const header = source("../../components/app/AppHeader.tsx")
  assert.match(header, /href=\{homePathFor\(role\)\}/)
  // O logo da equipe leva ao Painel: sem pré-carregar (pendências na hora).
  assert.match(header, /prefetch=\{!isStaffRole\(role\)\}/)
  const bottom = source("../../components/app/BottomNav.tsx")
  assert.match(bottom, /prefetch=\{item\.prefetch \?\? true\}/)
  assert.match(header, /href="\/admin\/conta"/)
})

test("Entrar e Sair recarregam a página: nada do usuário anterior fica na aba (forma)", () => {
  const logout = source("../../components/app/LogoutButton.tsx")
  assert.match(logout, /window\.location\.assign\("\/login"\)/)
  assert.doesNotMatch(logout, /router\.push/)
  const login = source("../../components/auth/LoginCard.tsx")
  assert.match(login, /window\.location\.assign\(data\.mustResetPassword \? "\/criar-senha" : homePathFor\(data\.user\?\.role\)\)/)
})

test("Usuários: sem os botões soltos; fica só o Novo usuário (forma)", () => {
  const users = source("../../app/(app)/admin/usuarios/page.tsx")
  for (const gone of ['href="/admin/rodadas"', 'href="/admin/historico"', 'href="/admin/notificacoes"', 'href="/admin/ponto-azul"', 'href="/admin/configuracoes"', "pendingRemovals"]) {
    assert.equal(users.includes(gone), false, `ainda tem ${gone}`)
  }
  assert.ok(users.includes("Novo usuário"))
})

test("páginas novas existem", () => {
  for (const path of ["../../app/(app)/admin/page.tsx", "../../app/(app)/admin/mais/page.tsx", "../../app/(app)/admin/conta/page.tsx"]) {
    assert.ok(existsSync(new URL(path, import.meta.url)), path)
  }
})

// Pedido do usuário (06/12/2026): a equipe troca a própria senha em
// "Minha conta"; o texto antigo mandava para o Perfil.
test("Usuários: a própria senha e o e-mail mudam em Minha conta (texto)", () => {
  const users = source("../../app/(app)/admin/usuarios/page.tsx")
  const route = source("../../app/api/admin/users/[id]/route.ts")
  for (const file of [users, route]) {
    assert.ok(file.includes("Para alterar sua própria senha ou e-mail, use Minha conta."))
    assert.ok(!file.includes("use a tela Perfil"))
  }
})

// Pedido do usuário (06/12/2026): sem passar pelo Geral; cada um vai direto à
// página inicial do seu papel.
test("telas que barram ou terminam mandam direto à página inicial do papel (forma)", () => {
  for (const path of ["../../app/(app)/admin/ponto-azul/page.tsx", "../../app/(app)/admin/notificacoes/page.tsx"]) {
    const page = source(path)
    assert.match(page, /redirect\(homePathFor\(session\?\.role\)\)/, path)
    assert.ok(!page.includes('redirect("/dashboard")'), path)
  }
  const createPage = source("../../app/(public)/criar-senha/page.tsx")
  assert.match(createPage, /redirect\(homePathFor\(session\.role\)\)/)
  assert.match(createPage, /homePath=\{homePathFor\(session\.role\)\}/)
  const form = source("../../components/auth/CreatePasswordForm.tsx")
  assert.ok(!form.includes('"/dashboard"'), "o formulário ainda manda para o Geral")
  assert.match(form, /window\.location\.assign\(homePath\)/)
  // Sair daqui também recarrega a página, como o Sair do topo.
  assert.match(form, /window\.location\.assign\("\/login"\)/)
})
