import Link from "next/link"
import { ChevronRight } from "lucide-react"

import SectionTitle from "@/components/app/SectionTitle"
import { Card, CardContent } from "@/components/ui/card"
import { getSessionFromCookies } from "@/lib/auth/session"
import { hasAdminAccess } from "@/lib/domain/permissions"
import { countPendingRemovalRequests } from "@/lib/domain/removal-requests"
import { staffMoreLinks } from "@/lib/nav"

// "Mais" do menu da equipe (06/12/2026): as telas de admin que não cabem no
// menu de baixo. O colaborador vê só as que pode abrir.
export const dynamic = "force-dynamic"

export default async function AdminMorePage() {
  const session = await getSessionFromCookies()
  if (!session) return null
  const links = staffMoreLinks(session.role)
  const pendingRemovals = hasAdminAccess(session)
    ? await countPendingRemovalRequests().catch(() => 0)
    : 0

  return (
    <div className="space-y-6">
      <SectionTitle title="Mais" subtitle="Outras telas da administração" />
      <Card className="gap-0 py-1">
        <CardContent className="divide-y p-0">
          {links.map((link) => {
            const Icon = link.icon
            const count = link.href === "/admin/notificacoes" ? pendingRemovals : 0
            return (
              <Link
                key={link.href}
                href={link.href}
                className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon className="size-5 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">{link.label}</span>
                    <span className="block text-xs text-muted-foreground">{link.description}</span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {count > 0 ? (
                    <span
                      className="rounded-full bg-destructive px-2 text-xs font-semibold leading-5 text-white"
                      aria-label={`${count} pendentes`}
                    >
                      {count}
                    </span>
                  ) : null}
                  <ChevronRight className="size-4 text-muted-foreground" />
                </span>
              </Link>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}
