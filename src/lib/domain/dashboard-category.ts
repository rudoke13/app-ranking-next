// B3 (spec 2026-12-04-blocos-6-7): categoria mostrada no Início. A pedida
// (?categoria=), se o jogador estiver nela; senão a de menor número, como antes.
export function pickDashboardCategory(memberships: Array<{ rankingId: number }>, requested: number | null): number | null {
  if (!memberships.length) return null
  if (requested !== null && memberships.some((item) => item.rankingId === requested)) return requested
  return Math.min(...memberships.map((item) => item.rankingId))
}

// "?categoria=3" → 3; vazio ou inválido → null.
export function parseCategoryParam(value: string | null): number | null {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}
