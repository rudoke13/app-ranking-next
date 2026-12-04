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

// "Ver posições": separadas por categoria (ordem do nome), cada uma pela
// posição de antes (quem entrou, pela nova). Uma categoria só, a da própria
// ação, vem sem título (ranking null).
export function groupPositions<T extends { ranking: string; from: number | null; to: number | null }>(
  rows: T[],
  mainRanking: string | null
): Array<{ ranking: string | null; rows: T[] }> {
  const groups = new Map<string, T[]>()
  for (const row of rows) groups.set(row.ranking, [...(groups.get(row.ranking) ?? []), row])
  const place = (row: T) => row.from ?? row.to ?? Number.MAX_SAFE_INTEGER
  const result = Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([ranking, list]) => ({ ranking: ranking as string | null, rows: [...list].sort((a, b) => place(a) - place(b)) }))
  if (result.length === 1 && result[0].ranking === mainRanking) result[0].ranking = null
  return result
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
  // Uma linha; uma por categoria quando a ação mexe em mais de uma. Vazio = sem resumo.
  positionsSummary: string[]
  positions: Array<{ ranking: string; player: string; from: number | null; to: number | null }>
}

export type AdminActionsPage = {
  items: AdminActionItem[]
  nextBefore: number | null
  rankings: Array<{ id: number; name: string }>
}

export const ADMIN_ACTIONS_PAGE_SIZE = 50
