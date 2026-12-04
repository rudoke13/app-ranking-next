// Tela "Histórico de ações" (spec 2026-12-04-historico-acoes-design.md, R3 e Telas):
// o admin vê tudo; o colaborador, só o que tocou uma categoria dele, e dentro
// da ação só as posições das categorias dele.

export function visibleRankingFilter(input: {
  role: "admin" | "collaborator"
  allowed: number[]
  requested: number | null
}): { ok: true; rankingIds: number[] | null } | { ok: false; status: 403 } {
  if (input.role === "admin") {
    return { ok: true, rankingIds: input.requested === null ? null : [input.requested] }
  }
  if (input.requested === null) return { ok: true, rankingIds: [...input.allowed] }
  if (!input.allowed.includes(input.requested)) return { ok: false, status: 403 }
  return { ok: true, rankingIds: [input.requested] }
}

// null = sem limite (admin).
export function visiblePositions<T extends { rankingId: number }>(rows: T[], allowed: number[] | null): T[] {
  if (allowed === null) return rows
  return rows.filter((row) => allowed.includes(row.rankingId))
}

export type AdminActionItem = {
  id: number
  at: string
  undated: boolean
  // "Carlos (admin)"; null = Automático
  actor: string | null
  ranking: string | null
  title: string
  lines: string[]
  positionsSummary: string | null
  positions: Array<{ ranking: string; player: string; from: number | null; to: number | null }>
}

export type AdminActionsPage = {
  items: AdminActionItem[]
  nextBefore: number | null
  rankings: Array<{ id: number; name: string }>
}

export const ADMIN_ACTIONS_PAGE_SIZE = 50
