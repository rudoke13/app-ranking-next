// Painel de ponto azul (spec 2026-12-04-blocos-6-7, 6.7). Com rodada aberta, a
// regra avaliada é a de depois dela (vale para a próxima rodada); a marcação de
// agora veio do fechamento anterior. `currentByRule` diz se a regra da rodada de
// agora dava o ponto azul: se não dava e ele tem, foi a administração.

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

const shortMonth = (value: string) => MONTHS[Number(value.slice(5, 7)) - 1] ?? value

const listMonths = (values: string[]) => {
  const names = [...values].sort().map(shortMonth)
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}` : (names[0] ?? "")
}

export type BluePanelItem = {
  position: number
  // Rodada avaliada ("AAAA-MM"): a aberta, ou a última sem rodada aberta.
  month: string
  shouldBeBluePoint: boolean
  currentBluePoint: boolean
  currentByRule: boolean
  locked: boolean
  recentChallengeMonths: string[]
  recentChallengeCount: number
  lastUnusedBluePointMonth: string | null
}

export function bluePanelReason(item: BluePanelItem, threshold: number): string {
  const unused = item.lastUnusedBluePointMonth
    ? `tinha em ${shortMonth(item.lastUnusedBluePointMonth)} e não usou: a contagem recomeça`
    : null
  if (item.shouldBeBluePoint) {
    if (item.recentChallengeCount >= threshold && item.recentChallengeMonths.length) {
      return `desafiado em ${listMonths(item.recentChallengeMonths)}`
    }
    if (item.locked) return `sem adversário em ${shortMonth(item.month)}`
    return "pela regra"
  }
  if (item.currentBluePoint) {
    if (!item.currentByRule) return "dado pela administração"
    return unused ?? "tem nesta rodada; não fica na próxima"
  }
  if (item.position === 1) return "o 1º não tem ponto azul"
  if (unused) return unused
  if (item.recentChallengeCount > 0 && item.recentChallengeMonths.length) {
    return `desafiado em ${listMonths(item.recentChallengeMonths)} (${item.recentChallengeCount} de ${threshold})`
  }
  return "sem desafio recebido"
}

// Jogadores das categorias mostradas, cada pessoa uma vez: ativo se está ativo
// em alguma; de licença só quem não está ativo em nenhuma.
export function bluePanelTotals(
  categories: Array<{ players: Array<{ userId: number; isSuspended: boolean }> }>
): { active: number; suspended: number } {
  const active = new Set<number>()
  const suspended = new Set<number>()
  for (const category of categories) {
    for (const player of category.players) {
      if (player.isSuspended) suspended.add(player.userId)
      else active.add(player.userId)
    }
  }
  for (const userId of active) suspended.delete(userId)
  return { active: active.size, suspended: suspended.size }
}

export function bluePanelVisible<T extends { shouldBeBluePoint: boolean; currentBluePoint: boolean }>(
  players: T[],
  showAll: boolean
): T[] {
  return showAll ? players : players.filter((player) => player.shouldBeBluePoint || player.currentBluePoint)
}
