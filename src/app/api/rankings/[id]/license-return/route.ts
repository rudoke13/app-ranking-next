import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { licenseReturnProblem } from "@/lib/domain/license-return"
import { lockCategory } from "@/lib/domain/round-lifecycle"

// Volta da licença pelo próprio jogador (spec 2026-12-04-volta-licenca-design.md,
// R1 e R2). Marca (POST) ou desiste (DELETE) da volta na própria inscrição.
// Vale na abertura da próxima rodada da categoria. A trava é a mesma da
// abertura: ou a volta entra com o jeito marcado, ou não entra.

const bodySchema = z.object({ mode: z.enum(["below", "challenge"]) })

type Change = { mode: "below" | "challenge"; requestedAt: Date } | null

async function change(request: Request | null, params: Promise<{ id: string }>, next: "mark" | "cancel") {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  const { id } = await params
  const rankingId = Number(id)
  if (!Number.isInteger(rankingId) || rankingId <= 0) {
    return NextResponse.json({ ok: false, message: "Categoria inválida." }, { status: 400 })
  }
  let wanted: Change = null
  if (next === "mark") {
    const parsed = bodySchema.safeParse(await request?.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ ok: false, message: "Escolha como quer voltar." }, { status: 400 })
    }
    wanted = { mode: parsed.data.mode, requestedAt: new Date() }
  }
  const userId = Number(session.userId)

  const result = await db.$transaction(async (tx) => {
    await lockCategory(tx, rankingId)
    const membership = await tx.ranking_memberships.findUnique({
      where: { ranking_id_user_id: { ranking_id: rankingId, user_id: userId } },
      select: { id: true, is_suspended: true, license_position: true },
    })
    const problem = licenseReturnProblem(membership)
    if (problem || !membership) return { problem, status: membership ? 422 : 404 }
    // Só grava se ainda estiver de licença (a equipe pode ter tirado a licença).
    const saved = await tx.ranking_memberships.updateMany({
      where: { id: membership.id, is_suspended: true },
      data: { return_mode: wanted?.mode ?? null, return_requested_at: wanted?.requestedAt ?? null },
    })
    if (!saved.count) {
      return { problem: licenseReturnProblem({ is_suspended: false, license_position: null }), status: 422 }
    }
    return { problem: null, status: 200 }
  })

  if (result.problem) {
    return NextResponse.json({ ok: false, message: result.problem }, { status: result.status })
  }
  return NextResponse.json({
    ok: true,
    data: wanted ? { mode: wanted.mode, requestedAt: wanted.requestedAt.toISOString() } : null,
  })
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return change(request, params, "mark")
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return change(null, params, "cancel")
}
