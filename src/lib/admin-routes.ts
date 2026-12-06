import type { Role } from "@/lib/auth/types"

// Painel do admin (pedido do usuário, 06/12/2026): a equipe começa no Painel
// (/admin); o jogador, no Geral (/dashboard). Sem dependências pesadas: o
// proxy importa este arquivo.

export const isStaffRole = (role?: Role | null) => role === "admin" || role === "collaborator"

export function homePathFor(role?: Role | null): string {
  return isStaffRole(role) ? "/admin" : "/dashboard"
}

// Telas de admin que o colaborador abre (as outras são só do admin).
const COLLABORATOR_PATHS = [
  "/admin/usuarios",
  "/admin/rodadas",
  "/admin/historico",
  "/admin/config",
  "/admin/mais",
  "/admin/conta",
]

/**
 * Para onde o proxy manda quem abre uma tela de admin que não pode ver (null:
 * deixa passar). O papel aqui é o do cookie. O Painel (/admin) passa para
 * qualquer um logado: o layout do admin confere o papel no banco e manda quem
 * não é equipe para /dashboard. Assim o cookie e o banco nunca se mandam um
 * para o outro em círculo.
 */
export function adminRouteRedirect(pathname: string, role: Role): string | null {
  if (pathname !== "/admin" && !pathname.startsWith("/admin/")) return null
  if (pathname === "/admin" || pathname === "/admin/") return null
  if (role === "admin") return null
  if (role === "collaborator") {
    const allowed = COLLABORATOR_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
    return allowed ? null : "/admin"
  }
  return "/dashboard"
}
