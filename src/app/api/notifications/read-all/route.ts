import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { markAllNotificationsRead } from "@/lib/domain/notifications"

// upToId: a última notificação que estava na tela. Sem ele, marca todas.
const bodySchema = z.object({ upToId: z.number().int().positive().optional() })

export async function POST(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Nao autorizado." },
      { status: 401 }
    )
  }

  const userId = Number(session.userId)
  if (!Number.isFinite(userId)) {
    return NextResponse.json(
      { ok: false, message: "Sessao invalida." },
      { status: 401 }
    )
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})))
  await markAllNotificationsRead(userId, parsed.success ? parsed.data.upToId ?? null : null)

  return NextResponse.json({ ok: true })
}
