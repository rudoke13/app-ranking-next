import { redirect } from "next/navigation"

import SectionTitle from "@/components/app/SectionTitle"
import RemovalRequestsAdmin from "@/components/admin/RemovalRequestsAdmin"
import { homePathFor } from "@/lib/admin-routes"
import { getSessionFromCookies } from "@/lib/auth/session"
import { hasAdminAccess } from "@/lib/domain/permissions"

export default async function AdminNotificacoesPage() {
  const session = await getSessionFromCookies()
  if (!hasAdminAccess(session)) {
    redirect(homePathFor(session?.role))
  }

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Central de notificações"
        subtitle="Pedidos de saída de ranking para aprovar"
      />
      <div className="space-y-2">
        <p className="text-sm font-semibold text-foreground">
          Pedidos de saída pendentes
        </p>
        <RemovalRequestsAdmin />
      </div>
    </div>
  )
}
