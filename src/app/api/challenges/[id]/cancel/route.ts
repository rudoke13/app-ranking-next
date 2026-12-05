import { NextResponse } from "next/server"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { logAction } from "@/lib/domain/admin-log"
import { isStaffActingForOthers } from "@/lib/domain/challenge-log"
import { hasAdminAccess } from "@/lib/domain/permissions"
import { licenseReturnChallengeIds } from "@/lib/domain/license-return"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  const { id } = await params
  const challengeId = Number(id)
  if (!Number.isFinite(challengeId)) {
    return NextResponse.json(
      { ok: false, message: "Desafio inválido." },
      { status: 400 }
    )
  }

  const challenge = await db.challenges.findUnique({
    where: { id: challengeId },
  })

  if (!challenge) {
    return NextResponse.json(
      { ok: false, message: "Desafio não encontrado." },
      { status: 404 }
    )
  }

  const isAdmin = hasAdminAccess(session)
  const userId = Number(session.userId)

  if (
    challenge.status !== "scheduled" &&
    !(isAdmin && challenge.status === "accepted")
  ) {
    return NextResponse.json(
      { ok: false, message: "Este desafio não pode mais ser cancelado." },
      { status: 422 }
    )
  }

  // Jogo de volta da licença (spec 2026-12-04-volta-licenca-design.md, R5):
  // criado pelo app na abertura; só a administração cancela.
  if (!isAdmin) {
    // Marca license_return do evento de criação, conferida no app.
    const licenseReturn = (await licenseReturnChallengeIds([challengeId])).has(challengeId)
    if (licenseReturn) {
      return NextResponse.json(
        { ok: false, message: "O desafio de volta da licença só pode ser cancelado pela administração." },
        { status: 422 }
      )
    }
  }

  if (!isAdmin && challenge.challenger_id !== userId) {
    return NextResponse.json(
      { ok: false, message: "Somente o desafiante pode cancelar este desafio." },
      { status: 403 }
    )
  }

  if (!isAdmin && challenge.created_at) {
    const createdAt = challenge.created_at.getTime()
    const now = Date.now()
    if (now - createdAt > 5 * 60 * 1000) {
      return NextResponse.json(
        { ok: false, message: "Prazo de cancelamento expirado (5 minutos)." },
        { status: 422 }
      )
    }
  }

  await db.$transaction(async (tx) => {
    await tx.challenges.update({
      where: { id: challengeId },
      data: {
        status: "cancelled",
        cancelled_by_admin: isAdmin,
        updated_at: new Date(),
      },
    })

    await tx.challenge_events.create({
      data: {
        challenge_id: challengeId,
        event_type: "cancelled",
        payload: {
          by: userId,
          admin: isAdmin,
        },
        created_by: userId,
      },
    })

    // Registro (spec 2026-12-04-historico-acoes): cancelamento pela equipe.
    if (
      isStaffActingForOthers({
        staff: isAdmin,
        actorId: userId,
        challengerId: challenge.challenger_id,
        challengedId: challenge.challenged_id,
      })
    ) {
      await logAction(tx, {
        action: "challenge_cancelled",
        actorId: userId,
        rankingId: challenge.ranking_id,
        challengeId,
        details: { challengerId: challenge.challenger_id, challengedId: challenge.challenged_id },
      })
    }
  })

  return NextResponse.json({ ok: true, data: { status: "cancelled" } })
}
