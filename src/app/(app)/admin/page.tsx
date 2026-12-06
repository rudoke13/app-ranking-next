import Link from "next/link"
import { AlertCircle, CheckCircle2, ChevronRight } from "lucide-react"

import SectionTitle from "@/components/app/SectionTitle"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getSessionFromCookies } from "@/lib/auth/session"
import { loadAdminPanel } from "@/lib/domain/admin-panel-loader"
import { staffMoreLinks } from "@/lib/nav"

// Painel do admin (pedido do usuário, 06/12/2026): a página inicial da equipe.
// O layout do admin já barrou quem não é equipe.
export const dynamic = "force-dynamic"

export default async function AdminPanelPage() {
  const session = await getSessionFromCookies()
  if (!session) return null
  const panel = await loadAdminPanel(session, new Date())
  const shortcuts = staffMoreLinks(session.role).filter(
    (link) => link.href !== "/regulamento" && link.href !== "/admin/conta"
  )

  return (
    <div className="space-y-6">
      <SectionTitle title="Painel" subtitle="O que precisa da sua atenção" />

      <Card>
        <CardHeader>
          <CardTitle>Pendências</CardTitle>
          <CardDescription>Resolva tocando no item</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {panel.pending.length ? (
            panel.pending.map((item) => (
              <Link
                key={`${item.href}:${item.text}`}
                href={item.href}
                className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 transition-colors hover:bg-amber-500/20"
              >
                <span className="flex min-w-0 items-start gap-2 text-sm text-foreground">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{item.text}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
              Nada pendente agora.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Categorias</CardTitle>
          <CardDescription>Rodada atual e a próxima de cada categoria</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {panel.categories.length ? (
            panel.categories.map((category) => (
              <Link
                key={category.id}
                href={category.href}
                className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3 transition-colors hover:bg-muted"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-foreground">{category.name}</p>
                  <p className="text-xs text-muted-foreground">{category.summary}</p>
                  <p className="text-xs text-muted-foreground">{category.next}</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">Nenhuma categoria ativa.</p>
          )}
        </CardContent>
      </Card>

      {shortcuts.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Atalhos</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {shortcuts.map((link) => {
              const Icon = link.icon
              return (
                <Button key={link.href} asChild variant="outline">
                  <Link href={link.href}>
                    <Icon className="size-4" />
                    {link.label}
                  </Link>
                </Button>
              )
            })}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
