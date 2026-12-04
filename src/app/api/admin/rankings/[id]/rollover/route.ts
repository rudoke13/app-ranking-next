import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { canManageRanking } from "@/lib/domain/collaborator-access"
import { hasStaffAccess } from "@/lib/domain/permissions"
import { closeRound, MonthFlowError } from "@/lib/domain/round-actions"

// Fechar rodada (spec 2026-12-04, R7): fecha só a rodada; a próxima abre na
// data programada dela. Um "mês de abertura" vindo de tela antiga é ignorado.
const bodySchema = z.object({
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/),
  includeAll: z.boolean().optional(),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Não autorizado." },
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
      { ok: false, message: "Ranking inválido." },
      { status: 400 }
    )
  }

  const payload = await request.json().catch(() => null)
  const parsed = bodySchema.safeParse(payload)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const canManage = await canManageRanking(session, rankingId)
  if (!canManage) {
    return NextResponse.json(
      { ok: false, message: "Sem permissão para este ranking." },
      { status: 403 }
    )
  }

  if (session.role === "collaborator" && parsed.data.includeAll) {
    return NextResponse.json(
      { ok: false, message: "Colaborador não pode fechar todas as categorias." },
      { status: 403 }
    )
  }

  try {
    const result = await closeRound(
      rankingId,
      parsed.data.referenceMonth,
      Number(session.userId) || null,
      { includeAll: parsed.data.includeAll === true }
    )
    const message = result.opened.length
      ? "Rodada fechada. A próxima rodada programada já abriu."
      : result.late.length
        ? "Rodada fechada. A próxima rodada está atrasada: ajuste as datas em Rodadas e abra."
        : "Rodada fechada."
    return NextResponse.json({ ok: true, data: { message } })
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
            : "Não foi possível fechar a rodada.",
      },
      { status: 500 }
    )
  }
}
