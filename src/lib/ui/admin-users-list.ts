// Admin → Usuários (spec 2026-12-04-blocos-6-7, 6.6): filtros por categoria e
// situação, páginas de 25 e as confirmações com o nome do jogador.

export type UserSituation = "todos" | "ativo" | "licenca" | "acesso" | "ponto_azul" | "sem_categoria"

export const USER_SITUATIONS: Array<{ value: UserSituation; label: string }> = [
  { value: "todos", label: "Todas as situações" },
  { value: "ativo", label: "Ativo" },
  { value: "licenca", label: "De licença" },
  { value: "acesso", label: "Acesso" },
  { value: "ponto_azul", label: "Ponto azul" },
  { value: "sem_categoria", label: "Sem categoria" },
]

type MembershipLike = { rankingId: number; isSuspended: boolean; isBluePoint: boolean; isAccessChallenge: boolean }

export type AdminUserLike = {
  name: string
  firstName?: string
  lastName?: string
  nickname?: string | null
  email?: string
  phone?: string | null
  memberships: MembershipLike[]
}

const SITUATION_TEST: Record<Exclude<UserSituation, "sem_categoria">, (item: MembershipLike) => boolean> = {
  todos: () => true,
  ativo: (item) => !item.isSuspended,
  licenca: (item) => item.isSuspended,
  acesso: (item) => item.isAccessChallenge,
  ponto_azul: (item) => item.isBluePoint,
}

export function filterAdminUsers<T extends AdminUserLike>(
  users: T[],
  filter: { query: string; rankingId: number | null; situation: UserSituation }
): T[] {
  const query = filter.query.trim().toLowerCase()
  return users.filter((user) => {
    if (query) {
      const haystack = [user.name, user.firstName, user.lastName, user.nickname, user.email, user.phone]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      if (!haystack.includes(query)) return false
    }
    if (filter.situation === "sem_categoria") return user.memberships.length === 0
    const memberships =
      filter.rankingId === null ? user.memberships : user.memberships.filter((item) => item.rankingId === filter.rankingId)
    if (filter.rankingId === null && filter.situation === "todos") return true
    return memberships.some(SITUATION_TEST[filter.situation])
  })
}

export function pageOf<T>(
  items: T[],
  page: number,
  size = 25
): { items: T[]; page: number; pages: number; label: string } {
  const pages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  const start = (current - 1) * size
  const slice = items.slice(start, start + size)
  const label = items.length ? `${start + 1}–${start + slice.length} de ${items.length}` : "0 de 0"
  return { items: slice, page: current, pages, label }
}

type Confirm = { title: string; description: string }

export function removeMembershipConfirm(userName: string, rankingName: string, hasPosition = true): Confirm {
  const after = hasPosition ? "Quem está abaixo sobe 1 posição." : "Ele está de licença: ninguém muda de posição."
  return { title: "Remover do ranking?", description: `Remover ${userName} do ${rankingName}? ${after}` }
}

export function deleteChallengeConfirm(userName: string, rankingName: string, challengeId: number): Confirm {
  return {
    title: "Excluir o desafio?",
    description: `Excluir definitivamente o desafio #${challengeId} de ${userName} no ${rankingName}?`,
  }
}
