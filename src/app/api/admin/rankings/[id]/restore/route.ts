import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { canManageRanking } from "@/lib/domain/collaborator-access"
import { hasStaffAccess } from "@/lib/domain/permissions"
import { MonthFlowError, restoreMonth } from "@/lib/domain/round-actions"

const bodySchema = z.object({
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Nao autorizado." },
      { status: 401 }
    )
  }

  if (!hasStaffAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Acesso restrito." },
      { status: 403 }
    )
  }

  const { id } = await params
  const rankingId = Number(id)
  if (!Number.isFinite(rankingId)) {
    return NextResponse.json(
      { ok: false, message: "Ranking invalido." },
      { status: 400 }
    )
  }

  const canManage = await canManageRanking(session, rankingId)
  if (!canManage) {
    return NextResponse.json(
      { ok: false, message: "Sem permissao para este ranking." },
      { status: 403 }
    )
  }

  const payload = await request.json().catch(() => null)
  const parsed = bodySchema.safeParse(payload)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados invalidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  try {
    await restoreMonth(rankingId, parsed.data.referenceMonth)
    return NextResponse.json({
      ok: true,
      data: {
        message:
          "Ranking restaurado para o inicio do mes. O resultado salvo foi apagado e o Atualizar esta liberado.",
      },
    })
  } catch (error) {
    if (error instanceof MonthFlowError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: 422 })
    }
    return NextResponse.json(
      {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : "Nao foi possivel restaurar o ranking.",
      },
      { status: 500 }
    )
  }
}
