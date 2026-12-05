import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import {
  countUnreadNotifications,
  listNotifications,
} from "@/lib/domain/notifications"
import { hasAdminAccess } from "@/lib/domain/permissions"
import { countPendingRemovalRequests } from "@/lib/domain/removal-requests"

export async function GET() {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  const userId = Number(session.userId)
  if (!Number.isFinite(userId)) {
    return NextResponse.json(
      { ok: false, message: "Sessão inválida." },
      { status: 401 }
    )
  }

  // Admin (6.8): os pedidos de saída pendentes entram no número do sino até
  // alguém decidir; o aviso do pedido não conta de novo como não lido.
  const isAdmin = hasAdminAccess(session)
  let items: Awaited<ReturnType<typeof listNotifications>> = []
  let unreadCount = 0
  let pendingRemovals = 0
  try {
    ;[items, unreadCount, pendingRemovals] = await Promise.all([
      listNotifications(userId, 30),
      isAdmin
        ? countUnreadNotifications(userId, { excludeTypes: ["removal_requested"] })
        : countUnreadNotifications(userId),
      isAdmin ? countPendingRemovalRequests() : Promise.resolve(0),
    ])
  } catch (error) {
    // Degrada graciosamente caso a tabela ainda nao exista (migracao pendente).
    console.error("[api/notifications][GET] failed", error)
    return NextResponse.json({
      ok: true,
      data: { unreadCount: 0, pendingRemovals: 0, items: [] },
    })
  }

  return NextResponse.json({
    ok: true,
    data: {
      unreadCount,
      pendingRemovals,
      items: items.map((notification) => ({
        id: notification.id,
        type: notification.type,
        title: notification.title,
        body: notification.body,
        data: notification.data ?? null,
        isRead: Boolean(notification.is_read),
        createdAt: notification.created_at?.toISOString() ?? null,
      })),
    },
  })
}
