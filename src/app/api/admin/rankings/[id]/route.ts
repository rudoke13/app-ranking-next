import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { logAction } from "@/lib/domain/admin-log"
import { hasAdminAccess } from "@/lib/domain/permissions"

const patchSchema = z
  .object({
    name: z.string().min(2).max(120).optional(),
    description: z.string().max(1000).optional().nullable(),
    isActive: z.boolean().optional(),
    onlyForEnrolledPlayers: z.boolean().optional(),
  })
  .strict()

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromCookies()
  if (!hasAdminAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  const { id } = await params
  const rankingId = Number(id)
  if (!Number.isFinite(rankingId)) {
    return NextResponse.json(
      { ok: false, message: "Ranking inválido." },
      { status: 400 }
    )
  }

  const payload = await request.json().catch(() => null)
  const parsed = patchSchema.safeParse(payload)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const existing = await db.rankings.findUnique({
    where: { id: rankingId },
  })

  if (!existing) {
    return NextResponse.json(
      { ok: false, message: "Ranking não encontrado." },
      { status: 404 }
    )
  }

  const data = {
    name: parsed.data.name ?? undefined,
    description: parsed.data.description,
    is_active: parsed.data.isActive ?? undefined,
    only_for_enrolled_players:
      parsed.data.onlyForEnrolledPlayers ?? undefined,
  }
  // Só os nomes dos campos que mudaram vão para o histórico.
  const fields = (Object.keys(data) as Array<keyof typeof data>).filter(
    (field) => data[field] !== undefined && data[field] !== existing[field]
  )

  const ranking = await db.$transaction(async (tx) => {
    const updated = await tx.rankings.update({ where: { id: rankingId }, data })
    if (fields.length) {
      await logAction(tx, {
        action: "category_edited",
        actorId: Number(session?.userId) || null,
        rankingId,
        details: { name: updated.name, fields },
      })
    }
    return updated
  })

  return NextResponse.json({
    ok: true,
    data: {
      id: ranking.id,
      name: ranking.name,
      slug: ranking.slug,
      description: ranking.description,
      isActive: ranking.is_active,
      onlyForEnrolledPlayers: ranking.only_for_enrolled_players,
    },
  })
}
