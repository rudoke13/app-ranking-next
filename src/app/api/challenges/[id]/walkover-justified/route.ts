import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { logAction } from "@/lib/domain/admin-log"
import { hasAdminAccess } from "@/lib/domain/permissions"
import { isMonthSaved } from "@/lib/domain/round-actions"
import { justifiedNotice, justifiedRoundState } from "@/lib/domain/walkover-justified"

// W.O. justificado (spec 2026-12-04-blocos-6-7, 6.9): o admin marca ou tira o
// atestado de um jogador no jogo em que ele teve W.O. O resultado não muda; só
// as contas da penalidade (2 seguidos e 3 no ano) deixam de ver esse W.O.
const schema = z
  .object({
    side: z.enum(["challenger", "challenged"]),
    justified: z.boolean(),
  })
  .strict()

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromCookies()
  if (!hasAdminAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Apenas o admin marca o atestado." },
      { status: 403 }
    )
  }

  const { id } = await params
  const challengeId = Number(id)
  if (!Number.isFinite(challengeId)) {
    return NextResponse.json({ ok: false, message: "Desafio inválido." }, { status: 400 })
  }

  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Dados inválidos." }, { status: 400 })
  }
  const { side, justified } = parsed.data

  const challenge = await db.challenges.findUnique({
    where: { id: challengeId },
    select: {
      id: true,
      ranking_id: true,
      challenger_id: true,
      challenged_id: true,
      status: true,
      challenger_walkover: true,
      challenged_walkover: true,
      challenger_walkover_justified: true,
      challenged_walkover_justified: true,
      rounds: { select: { status: true, reference_month: true } },
    },
  })
  if (!challenge) {
    return NextResponse.json({ ok: false, message: "Desafio não encontrado." }, { status: 404 })
  }

  const hadWalkover =
    challenge.status === "completed" &&
    Boolean(side === "challenger" ? challenge.challenger_walkover : challenge.challenged_walkover)
  if (!hadWalkover) {
    return NextResponse.json(
      { ok: false, message: "Este jogador não teve W.O. neste jogo." },
      { status: 422 }
    )
  }

  const monthSaved = challenge.rounds
    ? await isMonthSaved(challenge.ranking_id, challenge.rounds.reference_month)
    : false
  const notice = justifiedNotice(justifiedRoundState(challenge.rounds, monthSaved), justified)
  const current = side === "challenger" ? challenge.challenger_walkover_justified : challenge.challenged_walkover_justified
  if (current === justified) {
    return NextResponse.json({ ok: true, data: { challengeId, side, justified, notice, unchanged: true } })
  }

  const userId = side === "challenger" ? challenge.challenger_id : challenge.challenged_id
  await db.$transaction(async (tx) => {
    await tx.challenges.update({
      where: { id: challengeId },
      data: {
        ...(side === "challenger"
          ? { challenger_walkover_justified: justified }
          : { challenged_walkover_justified: justified }),
        // Sem mexer na data de alteração: o resultado não muda, e jogo "alterado depois do
        // Salvar" travaria o Fechar rodada. O registro fica no histórico do admin.
      },
    })
    await logAction(tx, {
      action: "walkover_justified",
      actorId: Number(session?.userId) || null,
      rankingId: challenge.ranking_id,
      targetUserId: userId,
      challengeId,
      details: {
        justified,
        side,
        notice,
        challengerId: challenge.challenger_id,
        challengedId: challenge.challenged_id,
      },
    })
  })

  return NextResponse.json({ ok: true, data: { challengeId, side, justified, notice } })
}
