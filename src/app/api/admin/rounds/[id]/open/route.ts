import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import { hasAdminAccess } from "@/lib/domain/permissions"
import { openRoundNow } from "@/lib/domain/round-lifecycle"

// "Abrir agora" (R5 e decisão 8): mesmas condições da abertura sozinha. Só admin.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  if (!hasAdminAccess(session)) {
    return NextResponse.json({ ok: false, message: "Só o admin abre rodadas." }, { status: 403 })
  }
  const { id } = await params
  const roundId = Number(id)
  if (!Number.isInteger(roundId) || roundId <= 0) {
    return NextResponse.json({ ok: false, message: "Rodada inválida." }, { status: 400 })
  }
  const problem = await openRoundNow(roundId, new Date(), Number(session.userId) || null)
  if (problem) {
    return NextResponse.json({ ok: false, message: problem }, { status: 422 })
  }
  return NextResponse.json({ ok: true, data: { message: "Rodada aberta." } })
}
