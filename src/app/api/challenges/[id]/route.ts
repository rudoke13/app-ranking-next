import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { resolveChallengeStatus } from "@/lib/challenges/result"
import { db } from "@/lib/db"
import { logAction } from "@/lib/domain/admin-log"
import { isStaffActingForOthers, SCORE_SELECT, scoreText, type ScoreRow } from "@/lib/domain/challenge-log"
import { formatDayTimeInAppTz } from "@/lib/timezone-client"
import { hasAdminAccess } from "@/lib/domain/permissions"
import {
  challengeRoundMonth,
  rescheduleBlockReason,
  savedMonthAdminBlockReason,
  savedMonthBlockReason,
} from "@/lib/domain/challenge-month"
import { isMonthSaved, isSavedOpenMonth } from "@/lib/domain/round-actions"
import { ensureBaselineSnapshot } from "@/lib/domain/ranking"
import { normalizeAppDateTimeInput, parseAppDateTime } from "@/lib/timezone"

const resultSchema = z.object({
  winner: z.enum(["challenger", "challenged"]).optional(),
  played_at: z.string().optional(),
  challenger_games: z.number().int().min(0).optional().nullable(),
  challenged_games: z.number().int().min(0).optional().nullable(),
  challenger_tiebreak: z.number().int().min(0).optional().nullable(),
  challenged_tiebreak: z.number().int().min(0).optional().nullable(),
  challenger_walkover: z.boolean().optional(),
  challenged_walkover: z.boolean().optional(),
  challenger_retired: z.boolean().optional(),
  challenged_retired: z.boolean().optional(),
  double_walkover: z.boolean().optional(),
})

const updateSchema = z.object({
  scheduled_for: z.string().optional(),
  result: resultSchema.optional(),
})

export async function PATCH(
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

  const { id } = await params
  const challengeId = Number(id)
  if (!Number.isFinite(challengeId)) {
    return NextResponse.json(
      { ok: false, message: "Desafio inválido." },
      { status: 400 }
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = updateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const challenge = await db.challenges.findUnique({
    where: { id: challengeId },
    include: {
      rounds: {
        select: { reference_month: true, round_opens_at: true, matches_deadline: true },
      },
    },
  })

  if (!challenge) {
    return NextResponse.json(
      { ok: false, message: "Desafio não encontrado." },
      { status: 404 }
    )
  }

  const isAdmin = hasAdminAccess(session)
  const userId = Number(session.userId)
  const isParticipant =
    challenge.challenger_id === userId || challenge.challenged_id === userId
  const normalizedStatus = resolveChallengeStatus({
    status: challenge.status,
    winner: challenge.winner,
    played_at: challenge.played_at,
    challenger_games: challenge.challenger_games,
    challenged_games: challenge.challenged_games,
    challenger_walkover: challenge.challenger_walkover,
    challenged_walkover: challenge.challenged_walkover,
  })
  const hasResultUpdate = parsed.data.result !== undefined
  const hasScheduleUpdate = parsed.data.scheduled_for !== undefined

  if (!isAdmin) {
    if (!isParticipant) {
      return NextResponse.json(
        { ok: false, message: "Acesso restrito." },
        { status: 403 }
      )
    }

    if (hasResultUpdate) {
      if (normalizedStatus !== "completed") {
        return NextResponse.json(
          {
            ok: false,
            message:
              "O placar só pode ser editado após o resultado ser registrado.",
          },
          { status: 422 }
        )
      }

      if (hasScheduleUpdate) {
        return NextResponse.json(
          {
            ok: false,
            message:
              "Apenas o admin pode editar a data do desafio após o resultado.",
          },
          { status: 403 }
        )
      }
    } else {
      if (!hasScheduleUpdate) {
        return NextResponse.json(
          { ok: false, message: "Nenhuma alteração enviada." },
          { status: 400 }
        )
      }

      if (!["scheduled", "accepted"].includes(normalizedStatus)) {
        return NextResponse.json(
          { ok: false, message: "O desafio não pode ser reagendado." },
          { status: 422 }
        )
      }
    }
  }

  // O jogo é da rodada em que foi criado (spec 2026-12-04, R2); sem rodada,
  // não há mês salvo para travar.
  const roundMonth = challengeRoundMonth(challenge)
  const savedMonthReason = savedMonthBlockReason({
    isAdmin,
    monthSaved: roundMonth ? await isMonthSaved(challenge.ranking_id, roundMonth) : false,
  })
  if (savedMonthReason) {
    return NextResponse.json(
      { ok: false, message: savedMonthReason },
      { status: 422 }
    )
  }

  const updates: Record<string, unknown> = {}
  const payloadResult = parsed.data.result

  if (parsed.data.scheduled_for !== undefined) {
    const scheduledFor = parseAppDateTime(
      normalizeAppDateTimeInput(parsed.data.scheduled_for)
    )
    if (!scheduledFor) {
      return NextResponse.json(
        { ok: false, message: "Data do desafio inválida." },
        { status: 400 }
      )
    }
    // R3: o jogador remarca só dentro do período da rodada do jogo; o admin
    // muda a data livremente e o jogo continua na mesma rodada.
    if (!isAdmin) {
      const blockReason = rescheduleBlockReason({
        newScheduledFor: scheduledFor,
        roundOpensAt: challenge.rounds?.round_opens_at ?? null,
        roundClosesAt: challenge.rounds?.matches_deadline ?? null,
      })
      if (blockReason) {
        return NextResponse.json(
          { ok: false, message: blockReason },
          { status: 422 }
        )
      }
    }
    updates.scheduled_for = scheduledFor
  }

  if (payloadResult) {
    const doubleWalkover =
      payloadResult.double_walkover ||
      (payloadResult.challenger_walkover &&
        payloadResult.challenged_walkover) ||
      false

    if (!doubleWalkover && !payloadResult.winner) {
      return NextResponse.json(
        { ok: false, message: "Resultado inválido: vencedor obrigatório." },
        { status: 422 }
      )
    }

    const scheduledFallback =
      (updates.scheduled_for as Date | undefined) ??
      challenge.played_at ??
      challenge.scheduled_for

    const playedAt =
      parseAppDateTime(normalizeAppDateTimeInput(payloadResult.played_at)) ??
      scheduledFallback
    if (!playedAt) {
      return NextResponse.json(
        { ok: false, message: "Data do resultado inválida." },
        { status: 400 }
      )
    }

    // O resultado pertence à rodada do jogo, mesmo lançado depois (challenge-month.ts).
    if (roundMonth) {
      await ensureBaselineSnapshot(challenge.ranking_id, roundMonth)
    }

    updates.winner = doubleWalkover ? null : payloadResult.winner ?? null
    updates.played_at = playedAt
    updates.result_reported_at = new Date()
    updates.challenger_games = payloadResult.challenger_games ?? null
    updates.challenged_games = payloadResult.challenged_games ?? null
    updates.challenger_tiebreak = payloadResult.challenger_tiebreak ?? null
    updates.challenged_tiebreak = payloadResult.challenged_tiebreak ?? null
    updates.challenger_walkover =
      doubleWalkover || payloadResult.challenger_walkover ? true : false
    updates.challenged_walkover =
      doubleWalkover || payloadResult.challenged_walkover ? true : false
    updates.challenger_retired = payloadResult.challenger_retired ? true : false
    updates.challenged_retired = payloadResult.challenged_retired ? true : false
    updates.status = "completed"
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { ok: false, message: "Nenhuma alteração enviada." },
      { status: 400 }
    )
  }

  await db.$transaction(async (tx) => {
    await tx.challenges.update({
      where: { id: challengeId },
      data: {
        ...updates,
        updated_at: new Date(),
      },
    })

    await tx.challenge_events.create({
      data: {
        challenge_id: challengeId,
        event_type: "updated",
        payload: {
          scheduled_for: updates.scheduled_for
            ? (updates.scheduled_for as Date).toISOString()
            : null,
          result: payloadResult ?? null,
        },
        created_by: userId,
      },
    })

    // Registro (spec 2026-12-04-historico-acoes): edição pela equipe no jogo
    // dos outros. A data vira "desafio editado"; o placar, "placar lançado/editado".
    if (
      isStaffActingForOthers({
        staff: isAdmin,
        actorId: userId,
        challengerId: challenge.challenger_id,
        challengedId: challenge.challenged_id,
      })
    ) {
      const pair = { challengerId: challenge.challenger_id, challengedId: challenge.challenged_id }
      const newDate = updates.scheduled_for as Date | undefined
      if (newDate && newDate.getTime() !== challenge.scheduled_for.getTime()) {
        await logAction(tx, {
          action: "challenge_edited",
          actorId: userId,
          rankingId: challenge.ranking_id,
          challengeId,
          details: {
            ...pair,
            changes: [
              {
                field: "data",
                before: formatDayTimeInAppTz(challenge.scheduled_for),
                after: formatDayTimeInAppTz(newDate),
              },
            ],
          },
        })
      }
      if (payloadResult) {
        await logAction(tx, {
          action: "challenge_result",
          actorId: userId,
          rankingId: challenge.ranking_id,
          challengeId,
          details: {
            ...pair,
            before: challenge.status === "completed" ? scoreText(challenge) : null,
            after: scoreText(updates as unknown as ScoreRow),
          },
        })
      }
    }
  })

  return NextResponse.json({ ok: true, data: { status: "updated" } })
}

export async function DELETE(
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

  if (!hasAdminAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Acesso restrito." },
      { status: 403 }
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
    select: {
      id: true,
      ranking_id: true,
      challenger_id: true,
      challenged_id: true,
      status: true,
      scheduled_for: true,
      ...SCORE_SELECT,
      rounds: { select: { reference_month: true } },
    },
  })

  if (!challenge) {
    return NextResponse.json(
      { ok: false, message: "Desafio não encontrado." },
      { status: 404 }
    )
  }

  const roundMonth = challengeRoundMonth(challenge)
  const deleteReason = roundMonth
    ? savedMonthAdminBlockReason({
        ...(await isSavedOpenMonth(challenge.ranking_id, roundMonth)),
        action: "delete",
      })
    : null
  if (deleteReason) {
    return NextResponse.json(
      { ok: false, message: deleteReason },
      { status: 422 }
    )
  }

  // Registro antes do delete, na mesma transação: o desafio some, o registro fica.
  await db.$transaction(async (tx) => {
    await logAction(tx, {
      action: "challenge_deleted",
      actorId: Number(session.userId) || null,
      rankingId: challenge.ranking_id,
      challengeId,
      // O mês da rodada do jogo (não o da rodada aberta hoje).
      roundMonth: challenge.rounds?.reference_month ?? null,
      details: {
        challengerId: challenge.challenger_id,
        challengedId: challenge.challenged_id,
        status: challenge.status,
        scheduledFor: challenge.scheduled_for.toISOString(),
        score: scoreText(challenge),
      },
    })
    await tx.challenges.delete({ where: { id: challengeId } })
  })

  return NextResponse.json({ ok: true, data: { status: "deleted" } })
}
