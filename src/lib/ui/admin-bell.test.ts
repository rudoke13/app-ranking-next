import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { adminBellCount } from "./admin-bell"

// Notificações e configurações (spec 2026-12-04-blocos-6-7, 6.8).
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8")

test("sino do admin: não lidas + pedidos pendentes", () => {
  assert.equal(adminBellCount({ unread: 1, pendingRemovals: 2 }), 3)
  assert.equal(adminBellCount({ unread: 0, pendingRemovals: 0 }), 0)
})

test("rota manda os pendentes ao admin e não conta o pedido duas vezes (forma)", () => {
  const route = read("../../app/api/notifications/route.ts")
  assert.match(route, /pendingRemovals/)
  assert.match(route, /hasAdminAccess\(session\)/)
  assert.match(route, /excludeTypes: \["removal_requested"\]/)
})

test("sino leva o pedido para a tela de pedidos; Mais mostra o número (forma)", () => {
  const bell = read("../../components/app/NotificationBell.tsx")
  assert.match(bell, /adminBellCount\(/)
  assert.match(bell, /removal_requested/)
  assert.match(bell, /href="\/admin\/notificacoes"/)
  assert.match(bell, /Ver pedidos/)
  // Painel do admin (06/12/2026): o número fica no "Pedidos de saída" do Mais.
  const more = read("../../app/(app)/admin/mais/page.tsx")
  assert.match(more, /countPendingRemovalRequests\(\)/)
})

test("manutenção: selo do estado, botão que diz o que faz, confirmação e grava na hora (forma)", () => {
  const page = read("../../app/(app)/admin/configuracoes/page.tsx")
  for (const text of ["App no ar", "Em manutenção", "Colocar em manutenção", "Voltar ao ar", "dialog.confirm("]) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
  assert.match(page, /apiPatch<AppSettingsData>\("\/api\/admin\/app-settings", \{ maintenanceEnabled: next \}\)/)
  // O "Salvar configurações" não manda a manutenção: uma aba aberta antes da
  // mudança desfaria a manutenção sem a confirmação (a rota mantém a atual).
  const save = page.slice(page.indexOf("const handleSave = async"), page.indexOf("if (!response.ok)", page.indexOf("const handleSave = async")))
  assert.ok(save.includes("maintenanceMessage: settings.maintenanceMessage"), "o Salvar continua mandando a mensagem")
  assert.doesNotMatch(save, /maintenanceEnabled/)
  const route = read("../../app/api/admin/app-settings/route.ts")
  assert.match(route, /parsed\.data\.maintenanceEnabled \?\? existing\?\.maintenance_enabled/)
})
