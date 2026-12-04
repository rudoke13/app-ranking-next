"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { getNavItems } from "@/lib/nav"
import { cn } from "@/lib/utils"
import type { Role } from "@/lib/auth/types"

export type BottomNavProps = {
  role?: Role
}

export default function BottomNav({ role }: BottomNavProps) {
  const pathname = usePathname()
  const items = getNavItems(role ?? "player")

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-primary/30 bg-primary backdrop-blur dark:border-border dark:bg-sidebar"
      aria-label="Navegação principal"
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-around gap-1 px-3 py-2">
        {items.map((item) => {
          const isActive = item.activePaths?.some((path) =>
            pathname.startsWith(path)
          )
            ? true
            : pathname === item.href || pathname.startsWith(`${item.href}/`)
          const Icon = item.icon

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors",
                isActive
                  ? // claro: caixa mais escura, rótulo branco (6:1); escuro: azul
                    "bg-black/15 text-primary-foreground shadow-sm dark:bg-primary/15 dark:text-primary"
                  : // branco inteiro: transparente ficava em 3,2:1 sobre o azul
                    "text-primary-foreground hover:bg-primary-foreground/10 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
              )}
            >
              <Icon className="size-5" />
              <span className="truncate">{item.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
