import type { LucideIcon } from "lucide-react"
import {
  BookOpen,
  CalendarDays,
  CircleDot,
  History,
  Home,
  Inbox,
  LayoutDashboard,
  Menu,
  Settings,
  Swords,
  Trophy,
  User,
  UserCog,
  Users,
} from "lucide-react"

import type { Role } from "@/lib/auth/types"

export type NavItem = {
  label: string
  href: string
  icon: LucideIcon
  // Acende só na página exata (o Painel é /admin, prefixo de todo o admin).
  exact?: boolean
  // false: não pré-carrega. Painel e Mais mostram pendências; uma cópia
  // pré-carregada ficava até 5 minutos sem o que já foi resolvido.
  prefetch?: boolean
  activePaths?: string[]
}

const playerNavItems: NavItem[] = [
  { label: "Geral", href: "/dashboard", icon: Home },
  { label: "Ranking", href: "/ranking", icon: Trophy },
  { label: "Desafios", href: "/desafios", icon: Swords },
  { label: "Regras", href: "/regulamento", icon: BookOpen },
  { label: "Perfil", href: "/perfil", icon: User },
]

export type MoreLink = {
  label: string
  href: string
  description: string
  icon: LucideIcon
  adminOnly: boolean
}

// Página "Mais" da equipe, na ordem da tela. O colaborador vê só o que abre.
const moreLinks: MoreLink[] = [
  {
    label: "Ponto azul",
    href: "/admin/ponto-azul",
    description: "Quem tem o ponto azul em cada categoria",
    icon: CircleDot,
    adminOnly: true,
  },
  {
    label: "Histórico de ações",
    href: "/admin/historico",
    description: "Tudo o que a equipe e o app fizeram",
    icon: History,
    adminOnly: false,
  },
  {
    label: "Pedidos de saída",
    href: "/admin/notificacoes",
    description: "Jogadores que pediram para sair de uma categoria",
    icon: Inbox,
    adminOnly: true,
  },
  {
    label: "Configurações",
    href: "/admin/configuracoes",
    description: "Categorias, regras de desafio e o app",
    icon: Settings,
    adminOnly: true,
  },
  {
    label: "Regras",
    href: "/regulamento",
    description: "O regulamento do ranking",
    icon: BookOpen,
    adminOnly: false,
  },
  {
    label: "Minha conta",
    href: "/admin/conta",
    description: "Seus dados e sua senha",
    icon: UserCog,
    adminOnly: false,
  },
]

export function staffMoreLinks(role: Role): MoreLink[] {
  return moreLinks.filter((link) => role === "admin" || !link.adminOnly)
}

const staffNavItems: NavItem[] = [
  { label: "Painel", href: "/admin", icon: LayoutDashboard, exact: true, prefetch: false },
  { label: "Ranking", href: "/ranking", icon: Trophy },
  { label: "Desafios", href: "/desafios", icon: Swords },
  { label: "Rodadas", href: "/admin/rodadas", icon: CalendarDays },
  { label: "Usuários", href: "/admin/usuarios", icon: Users },
  {
    label: "Mais",
    href: "/admin/mais",
    icon: Menu,
    prefetch: false,
    activePaths: [...moreLinks.map((link) => link.href), "/admin/rankings"],
  },
]

export function getNavItems(role: Role) {
  if (role === "admin" || role === "collaborator") {
    return staffNavItems
  }

  return playerNavItems
}

const underPath = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`)

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.href || pathname === `${item.href}/`
  if (item.activePaths?.some((path) => underPath(pathname, path))) return true
  return underPath(pathname, item.href)
}
