"use client"

import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, Inbox, MessageCircle, Swords, X } from "lucide-react"

import { apiGet, apiPost } from "@/lib/http"
import { adminBellCount } from "@/lib/ui/admin-bell"
import {
  hasUnread,
  initialNotificationsState,
  notificationsReducer,
} from "@/lib/ui/notifications-state"
import { buildWhatsAppUrl } from "@/lib/whatsapp"
import { cn } from "@/lib/utils"

const POLL_INTERVAL_MS = 45_000

type NotificationItem = {
  id: number
  type: string
  title: string
  body: string | null
  data: Record<string, unknown> | null
  isRead: boolean
  createdAt: string | null
}

type NotificationsResponse = {
  unreadCount: number
  // Admin: pedidos de saída ainda pendentes (6.8); 0 para os outros.
  pendingRemovals?: number
  items: NotificationItem[]
}

const asString = (value: unknown) =>
  typeof value === "string" && value.trim() ? value : null

const asNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const formatRelative = (iso: string | null) => {
  if (!iso) return ""
  const date = new Date(iso)
  const diffMs = Date.now() - date.getTime()
  if (Number.isNaN(diffMs)) return ""
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return "agora"
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return "ontem"
  if (days < 7) return `há ${days} dias`
  return date.toLocaleDateString("pt-BR")
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const [openedAt, setOpenedAt] = useState(pathname)
  const [state, dispatch] = useReducer(
    notificationsReducer<NotificationItem>,
    initialNotificationsState
  )
  const { items, unreadCount, highlighted } = state
  const [pendingRemovals, setPendingRemovals] = useState(0)
  const badgeCount = adminBellCount({ unread: unreadCount, pendingRemovals })
  const mountedRef = useRef(true)
  const versionRef = useRef(state.version)

  useEffect(() => {
    versionRef.current = state.version
  }, [state.version])

  const load = useCallback(async () => {
    const startedAt = versionRef.current
    const response = await apiGet<NotificationsResponse>("/api/notifications", {
      fresh: true,
    })
    if (!mountedRef.current) return
    if (response.ok) {
      setPendingRemovals(response.data.pendingRemovals ?? 0)
      dispatch({
        type: "loaded",
        startedAt,
        unreadCount: response.data.unreadCount,
        items: response.data.items,
      })
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load()
    const interval = setInterval(load, POLL_INTERVAL_MS)
    return () => {
      mountedRef.current = false
      clearInterval(interval)
    }
  }, [load])

  // Depois que o servidor responde a todas as marcações, busca de novo para
  // mostrar o que ficou gravado (se a marcação falhou, a notificação volta).
  useEffect(() => {
    if (state.version > 0 && state.pending === 0) void load()
  }, [state.version, state.pending, load])

  // Fecha ao trocar de tela (o menu de baixo fica por cima do fundo que fecha o
  // painel) e com a tecla Esc.
  if (open && pathname !== openedAt) {
    setOpen(false)
  }
  if (!open && pathname !== openedAt) {
    setOpenedAt(pathname)
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open])

  const send = (url: string, body?: unknown) => {
    void apiPost(url, body)
      .catch(() => undefined)
      .finally(() => dispatch({ type: "settled" }))
  }

  // Abrir o painel conta como ver: as notificações novas ficam como lidas e
  // continuam destacadas até fechar.
  const toggle = () => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    const sending = hasUnread(state)
    dispatch({ type: "opened", sending })
    // Só até a última que está na tela: a que chegou depois continua nova.
    const upToId = items.length ? Math.max(...items.map((item) => item.id)) : undefined
    if (sending) send("/api/notifications/read-all", upToId ? { upToId } : undefined)
  }

  const markRead = (id: number) => {
    const target = items.find((item) => item.id === id)
    if (!target || target.isRead) return
    dispatch({ type: "markedRead", id })
    send(`/api/notifications/${id}/read`)
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggle}
        className="relative flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        aria-label="Notificações"
        aria-expanded={open}
      >
        <Bell className="size-5" />
        {badgeCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          <div
            className="fixed inset-0 z-40"
            aria-hidden
            onClick={() => setOpen(false)}
          />
          <div className="fixed inset-x-2 top-17 z-50 overflow-hidden rounded-xl border bg-card shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <p className="text-sm font-semibold text-foreground">
                Notificações
              </p>
              {pendingRemovals > 0 ? (
                <Link
                  href="/admin/notificacoes"
                  onClick={() => setOpen(false)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {pendingRemovals === 1 ? "1 pedido pendente" : `${pendingRemovals} pedidos pendentes`}
                </Link>
              ) : null}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" />
                  Fechar
                </button>
              </div>
            </div>

            <div className="max-h-[60vh] overflow-y-auto sm:max-h-[70vh]">
              {items.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                  Nenhuma notificação por aqui.
                </p>
              ) : (
                <ul className="divide-y">
                  {items.map((item) => {
                    const isNew =
                      !item.isRead || highlighted.includes(item.id)
                    const data = item.data ?? {}
                    const phone = asString(data.challengerPhone)
                    const challengerName =
                      asString(data.challengerName) ?? "o jogador"
                    const rankingName = asString(data.rankingName) ?? "o ranking"
                    const isChallenge =
                      item.type === "challenge_received" &&
                      asNumber(data.challengeId) !== null
                    const isRemovalRequest = item.type === "removal_requested"
                    const isDeadlineReminder = item.type === "match_deadline_reminder"
                    const whatsappUrl =
                      isChallenge && phone
                        ? buildWhatsAppUrl(
                            phone,
                            `Oi ${challengerName}! Recebi seu desafio em ${rankingName}. Vamos marcar nosso jogo o quanto antes?`
                          )
                        : null

                    return (
                      <li
                        key={item.id}
                        className={cn(
                          "px-4 py-3",
                          isNew ? "bg-primary/5" : "bg-transparent"
                        )}
                      >
                        <div className="flex items-start gap-2">
                          {isNew ? (
                            <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
                          ) : (
                            <span className="mt-1.5 size-2 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground">
                              {item.title}
                            </p>
                            {item.body ? (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {item.body}
                              </p>
                            ) : null}
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {whatsappUrl ? (
                                <a
                                  href={whatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => markRead(item.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/90 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                                >
                                  <MessageCircle className="size-3.5" />
                                  Combinar no WhatsApp
                                </a>
                              ) : null}
                              {isChallenge || isDeadlineReminder ? (
                                <Link
                                  href="/desafios"
                                  onClick={() => {
                                    markRead(item.id)
                                    setOpen(false)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                                >
                                  <Swords className="size-3.5" />
                                  Ver desafios
                                </Link>
                              ) : null}
                              {isRemovalRequest ? (
                                <Link
                                  href="/admin/notificacoes"
                                  onClick={() => {
                                    markRead(item.id)
                                    setOpen(false)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                                >
                                  <Inbox className="size-3.5" />
                                  Ver pedidos
                                </Link>
                              ) : null}
                              {!item.isRead ? (
                                <button
                                  type="button"
                                  onClick={() => markRead(item.id)}
                                  className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                                >
                                  Marcar como lida
                                </button>
                              ) : null}
                              <span className="ml-auto text-[11px] text-muted-foreground">
                                {formatRelative(item.createdAt)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
