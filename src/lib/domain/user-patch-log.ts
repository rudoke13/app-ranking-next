import type { Prisma } from "@prisma/client"

import { diffPositions, logAction, readPositions, type PositionMap } from "@/lib/domain/admin-log"
import { attachPositions, userPatchActions, type UserState } from "@/lib/domain/user-patch-actions"

// Registro da edição de usuário pela equipe, dentro da transação da rota
// (spec 2026-12-04-historico-acoes-design.md, R1 e R2).

const PROFILE_FIELDS = ["first_name", "last_name", "nickname", "email", "phone", "birth_date", "avatarUrl"] as const

export async function readUserState(tx: Prisma.TransactionClient, userId: number): Promise<UserState> {
  const [user, memberships, collaborator] = await Promise.all([
    tx.users.findUnique({
      where: { id: userId },
      select: {
        role: true,
        first_name: true,
        last_name: true,
        nickname: true,
        email: true,
        phone: true,
        birth_date: true,
        avatarUrl: true,
      },
    }),
    tx.ranking_memberships.findMany({
      where: { user_id: userId },
      select: { ranking_id: true, is_suspended: true, is_blue_point: true, is_access_challenge: true, return_mode: true },
    }),
    tx.collaborator_rankings.findMany({ where: { user_id: userId }, select: { ranking_id: true } }),
  ])
  const profile: Record<string, string | null> = {}
  for (const field of PROFILE_FIELDS) {
    const value = user?.[field] ?? null
    profile[field] = value instanceof Date ? value.toISOString() : value
  }
  return {
    role: user?.role ?? "player",
    profile,
    collaboratorRankingIds: collaborator.map((row) => row.ranking_id).sort((a, b) => a - b),
    memberships: memberships.map((row) => ({
      rankingId: row.ranking_id,
      suspended: Boolean(row.is_suspended),
      bluePoint: Boolean(row.is_blue_point),
      access: Boolean(row.is_access_challenge),
      returnMode: row.return_mode ?? null,
    })),
  }
}

export async function logUserPatch(
  tx: Prisma.TransactionClient,
  input: {
    actorId: number | null
    userId: number
    before: UserState
    positionsBefore: PositionMap
    rankingScope: number[]
    opts: { tempPassword: boolean; movedFrom: number | null; active?: boolean }
  }
): Promise<void> {
  const after = await readUserState(tx, input.userId)
  const touched = Array.from(
    new Set([
      ...input.rankingScope,
      ...input.before.memberships.map((row) => row.rankingId),
      ...after.memberships.map((row) => row.rankingId),
    ])
  )
  const positionsAfter = await readPositions(tx, touched)
  const diff = diffPositions(input.positionsBefore, positionsAfter)
  const planned = attachPositions(userPatchActions(input.before, after, input.opts), diff, input.userId)
  if (!planned.length) return

  const playerRankings = Array.from(
    new Set([...input.before.memberships, ...after.memberships].map((row) => row.rankingId))
  )
  const moved = planned.find((item) => item.action === "member_moved")
  const names = moved
    ? new Map(
        (
          await tx.rankings.findMany({
            where: { id: { in: [Number(moved.details?.fromRankingId), Number(moved.details?.toRankingId)] } },
            select: { id: true, name: true },
          })
        ).map((row) => [row.id, row.name])
      )
    : null

  for (const item of planned) {
    const details =
      item.action === "member_moved" && names
        ? {
            ...item.details,
            fromRanking: names.get(Number(item.details?.fromRankingId)) ?? null,
            toRanking: names.get(Number(item.details?.toRankingId)) ?? null,
          }
        : item.details
    await logAction(tx, {
      action: item.action,
      actorId: input.actorId,
      rankingId: item.rankingId,
      rankingIds: item.rankingId === null ? playerRankings : item.action === "member_moved" ? [Number(item.details?.fromRankingId)] : [],
      targetUserId: input.userId,
      details: details as Prisma.InputJsonValue | undefined,
      positions: item.positions,
    })
  }
}
