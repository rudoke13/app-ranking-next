// Regras de cada categoria (spec 2026-12-04-blocos-6-7, 6.3): vêm das colunas de
// `rankings`, editadas em Admin → Configurações → Categorias. Antes eram fixas
// no código pelo slug (alcance 10; acesso 30/10/20; "Fechar todas" das 3).

export const DEFAULT_CHALLENGE_RANGE = 10

export type CategoryRules = {
  challenge_range: number
  has_access_challenge: boolean
  access_from_position: number | null
  in_close_all: boolean
}

export const CATEGORY_RULES_SELECT = {
  challenge_range: true,
  has_access_challenge: true,
  access_from_position: true,
  in_close_all: true,
} as const

// Posição a partir da qual o jogador de acesso desafia; null = categoria sem
// desafio de acesso.
export function categoryAccessFrom(
  ranking: Pick<CategoryRules, "has_access_challenge" | "access_from_position"> | null | undefined
): number | null {
  if (!ranking?.has_access_challenge) return null
  const value = ranking.access_from_position
  return typeof value === "number" && value > 0 ? value : null
}

// Quantas posições acima o jogador pode desafiar.
export function categoryChallengeRange(ranking: Pick<CategoryRules, "challenge_range"> | null | undefined): number {
  const value = ranking?.challenge_range
  return typeof value === "number" && value >= 1 ? value : DEFAULT_CHALLENGE_RANGE
}
