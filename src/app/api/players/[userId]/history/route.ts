import { NextResponse } from "next/server"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { canManageRanking } from "@/lib/domain/collaborator-access"
import {
  defaultHistoryRanking,
  historyAccess,
  loadPlayerHistory,
} from "@/lib/domain/player-history-loader"

// Histórico do jogador por ano (itens 2.1 e 2.2): "Meu histórico" e o olhinho
// do Ranking. A rota antiga (/api/rankings/[id]/players/[userId]/history) fica
// para o "Ver por quê" do Dashboard.

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
} as const

const jsonResponse = (body: unknown, init?: { status?: number }) =>
  NextResponse.json(body, { status: init?.status, headers: NO_STORE_HEADERS })

const querySchema = z.object({
  ranking: z.coerce.number().int().positive().optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
})

export async function GET(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  const session = await getSessionFromCookies()
  if (!session) {
    return jsonResponse({ ok: false, message: "Não autorizado." }, { status: 401 })
  }

  const { userId: userIdRaw } = await params
  const userId = Number(userIdRaw)
  const viewerId = Number(session.userId)
  const search = new URL(request.url).searchParams
  const query = querySchema.safeParse({
    ranking: search.get("ranking") || undefined,
    year: search.get("year") || undefined,
  })
  if (!Number.isInteger(userId) || userId <= 0 || !Number.isFinite(viewerId) || !query.success) {
    return jsonResponse({ ok: false, message: "Parâmetros inválidos." }, { status: 400 })
  }

  const rankingId = query.data.ranking ?? (await defaultHistoryRanking(userId))
  if (!rankingId) {
    return jsonResponse({ ok: false, message: "Jogador sem histórico." }, { status: 404 })
  }

  const access = await historyAccess({
    rankingId,
    targetId: userId,
    viewerId,
    canManage: await canManageRanking(session, rankingId),
    viewerRole: session.role,
  })
  if (access === "forbidden") {
    return jsonResponse(
      { ok: false, message: "Categoria disponível apenas para inscritos." },
      { status: 403 }
    )
  }
  if (access === "not_found") {
    return jsonResponse({ ok: false, message: "Jogador não encontrado no ranking." }, { status: 404 })
  }

  const data = await loadPlayerHistory({
    rankingId,
    userId,
    viewerId,
    year: query.data.year ?? null,
    now: new Date(),
  })
  return jsonResponse({ ok: true, data })
}
