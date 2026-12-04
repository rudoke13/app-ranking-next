import type { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { appMonthOf, appMonthRange } from "@/lib/app-month"
import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import {
  ADMIN_ACTIONS_PAGE_SIZE,
  visiblePositions,
  visibleRankingFilter,
  type AdminActionItem,
  type AdminActionsPage,
} from "@/lib/domain/admin-actions-query"
import {
  ADMIN_ACTIONS,
  actionGroup,
  isAdminActionCode,
  monthOfDate,
  type ActionGroup,
} from "@/lib/domain/admin-log"
import { getAllowedRankingIds } from "@/lib/domain/collaborator-access"
import { hasStaffAccess } from "@/lib/domain/permissions"
import { describeAdminAction, positionsSummaryLines } from "@/lib/ui/admin-action-text"

// Tela "Histórico de ações" (spec 2026-12-04-historico-acoes-design.md, R3 e Telas).
// GET ?ranking_id=&month=AAAA-MM&group=&before=<id>: só a equipe; mais novos
// primeiro, 50 por vez. O mês é o da data da ação, no horário de Brasília.

const GROUPS: ActionGroup[] = ["players", "challenges", "ranking", "settings"]

const ROLE_LABEL: Record<string, string> = { admin: "admin", collaborator: "colaborador" }

const positiveInt = (value: string | null) => {
  if (!value) return null
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

type UserName = { first_name: string | null; last_name: string | null; nickname: string | null; role: string }

const nameText = (user: UserName | undefined, id: number) => {
  const full = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim()
  return full || user?.nickname?.trim() || `#${id}`
}

const numbersIn = (details: unknown, keys: string[]) => {
  if (!details || typeof details !== "object" || Array.isArray(details)) return []
  const record = details as Record<string, unknown>
  return keys.map((key) => record[key]).filter((value): value is number => typeof value === "number")
}

export async function GET(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json({ ok: false, message: "Não autorizado." }, { status: 401 })
  }
  if (!hasStaffAccess(session)) {
    return NextResponse.json({ ok: false, message: "Acesso restrito." }, { status: 403 })
  }

  const url = new URL(request.url)
  const requested = positiveInt(url.searchParams.get("ranking_id"))
  if (url.searchParams.get("ranking_id") && requested === null) {
    return NextResponse.json({ ok: false, message: "Categoria inválida." }, { status: 400 })
  }
  const monthParam = url.searchParams.get("month")
  const month = monthParam || appMonthOf(new Date())
  const range = /^\d{4}-\d{2}$/.test(month) ? appMonthRange(month) : null
  if (!range || Number.isNaN(range.start.getTime())) {
    return NextResponse.json({ ok: false, message: "Mês inválido." }, { status: 400 })
  }
  const groupParam = url.searchParams.get("group")
  const group = GROUPS.find((item) => item === groupParam) ?? null
  if (groupParam && !group) {
    return NextResponse.json({ ok: false, message: "Tipo inválido." }, { status: 400 })
  }
  const before = positiveInt(url.searchParams.get("before"))

  const allowed = await getAllowedRankingIds(session)
  const filter = visibleRankingFilter({
    role: session.role === "admin" ? "admin" : "collaborator",
    allowed: allowed ?? [],
    requested,
  })
  if (!filter.ok) {
    return NextResponse.json({ ok: false, message: "Categoria fora do seu acesso." }, { status: 403 })
  }

  const rankingRows = await db.rankings.findMany({
    where: allowed === null ? undefined : { id: { in: allowed } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  })
  const empty: AdminActionsPage = { items: [], nextBefore: null, rankings: rankingRows }
  if (filter.rankingIds !== null && filter.rankingIds.length === 0) {
    return NextResponse.json({ ok: true, data: empty })
  }

  // Cursor pela posição na lista (data da ação, depois id).
  let cursor: Prisma.admin_actionsWhereInput | null = null
  if (before !== null) {
    const anchor = await db.admin_actions.findUnique({ where: { id: before }, select: { created_at: true } })
    if (!anchor) return NextResponse.json({ ok: true, data: empty })
    cursor = {
      OR: [
        { created_at: { lt: anchor.created_at } },
        { created_at: anchor.created_at, id: { lt: before } },
      ],
    }
  }

  const where: Prisma.admin_actionsWhereInput = {
    AND: [
      { created_at: { gte: range.start, lt: range.end } },
      ...(filter.rankingIds !== null ? [{ ranking_ids: { hasSome: filter.rankingIds } }] : []),
      ...(group ? [{ action: { in: ADMIN_ACTIONS.filter((code) => actionGroup(code) === group) } }] : []),
      ...(cursor ? [cursor] : []),
    ],
  }
  const rows = await db.admin_actions.findMany({
    where,
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    take: ADMIN_ACTIONS_PAGE_SIZE + 1,
    include: { positions: true },
  })
  const page = rows.slice(0, ADMIN_ACTIONS_PAGE_SIZE)
  const nextBefore = rows.length > ADMIN_ACTIONS_PAGE_SIZE ? page[page.length - 1].id : null

  const userIds = new Set<number>()
  for (const row of page) {
    if (row.actor_id) userIds.add(row.actor_id)
    if (row.target_user_id) userIds.add(row.target_user_id)
    for (const id of numbersIn(row.details, ["challengerId", "challengedId"])) userIds.add(id)
    for (const position of row.positions) userIds.add(position.user_id)
  }
  const users = new Map(
    (
      await db.users.findMany({
        where: { id: { in: [...userIds] } },
        select: { id: true, first_name: true, last_name: true, nickname: true, role: true },
      })
    ).map((user) => [user.id, user])
  )
  const nameOf = (id: number) => nameText(users.get(id), id)
  const allRankings = new Map(
    (await db.rankings.findMany({ select: { id: true, name: true } })).map((row) => [row.id, row.name])
  )
  const nameOfRanking = (rankingId: number) => allRankings.get(rankingId) ?? `#${rankingId}`

  const items: AdminActionItem[] = page.map((row) => {
    const visibleIds = visiblePositions(
      row.ranking_ids.map((rankingId) => ({ rankingId })),
      allowed
    ).map((item) => item.rankingId)
    const rankingName =
      row.ranking_id !== null
        ? (allRankings.get(row.ranking_id) ?? null)
        : visibleIds.map((id) => allRankings.get(id)).filter(Boolean).join(", ") || null
    const positionRows = visiblePositions(
      row.positions.map((item) => ({
        rankingId: item.ranking_id,
        userId: item.user_id,
        from: item.from_position,
        to: item.to_position,
      })),
      allowed
    )
    const text = describeAdminAction({
      action: isAdminActionCode(row.action) ? row.action : "settings_changed",
      details: (row.details ?? null) as Record<string, unknown> | null,
      reason: row.reason,
      target: row.target_user_id ? nameOf(row.target_user_id) : null,
      ranking: rankingName,
      challengeId: row.challenge_id,
      roundMonth: row.round_month ? monthOfDate(row.round_month) : null,
      nameOf,
    })
    const actor = row.actor_id ? users.get(row.actor_id) : undefined
    const role = actor ? ROLE_LABEL[actor.role] : undefined
    return {
      id: row.id,
      at: row.created_at.toISOString(),
      undated: row.undated,
      actor: row.actor_id ? `${nameOf(row.actor_id)}${role ? ` (${role})` : ""}` : null,
      ranking: rankingName,
      title: text.title,
      lines: text.lines,
      positionsSummary: positionsSummaryLines(positionRows, { mainRanking: rankingName, rankingName: nameOfRanking, nameOf }),
      positions: positionRows.map((item) => ({
        ranking: nameOfRanking(item.rankingId),
        player: nameOf(item.userId),
        from: item.from,
        to: item.to,
      })),
    }
  })

  return NextResponse.json({ ok: true, data: { items, nextBefore, rankings: rankingRows } satisfies AdminActionsPage })
}
