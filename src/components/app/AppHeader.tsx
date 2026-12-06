import Link from "next/link"

import LogoutButton from "@/components/app/LogoutButton"
import NotificationBell from "@/components/app/NotificationBell"
import UserAvatar from "@/components/app/UserAvatar"
import { Badge } from "@/components/ui/badge"
import { homePathFor, isStaffRole } from "@/lib/admin-routes"
import type { Role } from "@/lib/auth/types"
import ThemeToggle from "@/components/app/ThemeToggle"

export type AppHeaderProps = {
  name: string
  role: Role
  avatarUrl?: string | null
  logoUrl?: string | null
  logoLabel?: string
  appName?: string
}

const roleLabel: Record<Role, string> = {
  admin: "Admin",
  collaborator: "Colaborador",
  player: "Jogador",
  member: "Jogador",
}

export default function AppHeader({
  name,
  role,
  avatarUrl,
  logoUrl,
  logoLabel = "TCC",
  appName: appNameOverride,
}: AppHeaderProps) {
  const appName =
    appNameOverride?.trim() ??
    process.env.NEXT_PUBLIC_APP_NAME ??
    "Ranking Tenis TCC"

  const identity = (
    <>
      <UserAvatar
        name={name}
        src={avatarUrl}
        size={32}
        fallbackLabel={role === "admin" ? "TCC" : undefined}
      />
      <span className="hidden sm:inline">
        Olá, <span className="font-semibold text-foreground">{name}</span>
      </span>
      {role === "admin" || role === "collaborator" ? (
        <Badge
          variant="outline"
          className="hidden border-primary/30 bg-primary/10 text-primary sm:inline-flex"
        >
          {roleLabel[role]}
        </Badge>
      ) : null}
    </>
  )

  return (
    <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur dark:bg-sidebar/95">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href={homePathFor(role)}
          prefetch={!isStaffRole(role)}
          className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight text-primary sm:gap-3 sm:text-lg"
        >
          <UserAvatar
            name={appName}
            src={logoUrl}
            size="clamp(40px, 5vw, 48px)"
            sizes="48px"
            priority
            fallbackLabel={logoLabel}
            className="text-sm sm:text-base"
          />
          <span className="truncate">{appName}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-1 text-xs sm:gap-3 sm:text-sm">
          {/* A equipe abre "Minha conta" (dados e senha) pelo nome (06/12/2026). */}
          {isStaffRole(role) ? (
            <Link
              href="/admin/conta"
              aria-label="Minha conta"
              title="Minha conta"
              className="flex items-center gap-2 rounded-lg px-1 text-muted-foreground transition-colors hover:bg-muted"
            >
              {identity}
            </Link>
          ) : (
            <div className="flex items-center gap-2 text-muted-foreground">{identity}</div>
          )}
          <NotificationBell />
          <ThemeToggle />
          <LogoutButton />
        </div>
      </div>
    </header>
  )
}
