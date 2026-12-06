import { redirect } from "next/navigation"

import DashboardCards from "@/components/dashboard/DashboardCards"
import { getSessionFromCookies } from "@/lib/auth/session"
import { hasStaffAccess } from "@/lib/domain/permissions"

// O Geral é do jogador; a equipe começa no Painel (pedido do usuário,
// 06/12/2026). O papel vem do banco, o mesmo que o layout do admin usa.
export default async function DashboardPage() {
  const session = await getSessionFromCookies()
  if (hasStaffAccess(session)) redirect("/admin")
  return <DashboardCards />
}
