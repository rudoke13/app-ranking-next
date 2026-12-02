import { redirect } from "next/navigation"

import { getSessionFromCookies } from "@/lib/auth/session"
import { hasStaffAccess } from "@/lib/domain/permissions"

/**
 * O proxy filtra /admin pelo papel do cookie (que dura 1 ano). Aqui o papel
 * vem do banco: quem perdeu o acesso de equipe não vê mais as telas de admin.
 * O controle fino do colaborador (quais telas) continua no proxy.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await getSessionFromCookies()
  if (!hasStaffAccess(session)) {
    redirect("/dashboard")
  }
  return children
}
