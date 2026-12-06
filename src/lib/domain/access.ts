import type { Prisma, PrismaClient } from "@prisma/client"

import { db } from "@/lib/db"
import { accessChangeBlockReason, grantsAccessOnJoin } from "@/lib/domain/access-rules"
import { CATEGORY_RULES_SELECT, categoryAccessFrom } from "@/lib/domain/category-rules"

type Client = Prisma.TransactionClient | PrismaClient

// Último jogo concluído do jogador naquele ranking (qualquer resultado).
export async function lastGameInRanking(
  rankingId: number,
  userId: number,
  client: Client = db
): Promise<Date | null> {
  const { _max } = await client.challenges.aggregate({
    where: {
      ranking_id: rankingId,
      status: "completed",
      OR: [{ challenger_id: userId }, { challenged_id: userId }],
    },
    _max: { played_at: true, scheduled_for: true },
  })
  const dates = [_max.played_at, _max.scheduled_for].filter((value): value is Date => Boolean(value))
  if (!dates.length) return null
  return new Date(Math.max(...dates.map((value) => value.getTime())))
}

// R9/R10: quem entra numa categoria com regra de acesso já entra com o acesso,
// se não jogou nela nos últimos 6 meses.
export async function accessOnJoin(
  rankingId: number,
  userId: number,
  client: Client = db,
  now = new Date()
) {
  const ranking = await client.rankings.findUnique({
    where: { id: rankingId },
    select: CATEGORY_RULES_SELECT,
  })
  return grantsAccessOnJoin({
    accessThreshold: categoryAccessFrom(ranking),
    lastGameAt: await lastGameInRanking(rankingId, userId, client),
    now,
  })
}

// R10: o admin não liga o acesso de quem jogou no ranking nos últimos 6 meses.
// Só quando o acesso passa de desligado para ligado.
export async function accessToggleBlockReason(
  input: { rankingId: number; userId: number; current: boolean; requested: boolean | undefined },
  client: Client = db,
  now = new Date()
) {
  if (input.requested !== true || input.current) return null
  return accessChangeBlockReason({
    current: input.current,
    requested: input.requested,
    lastGameAt: await lastGameInRanking(input.rankingId, input.userId, client),
    now,
  })
}
