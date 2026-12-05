// Regra do ponto azul, sem banco (spec 2026-12-04-blocos-6-7-design.md, Parte A1).
// O ponto azul calculado depois da rodada R vale para a rodada seguinte e conta
// os desafios até R, inclusive. "Seguidas" = uma depois da outra na lista de
// rodadas da categoria, mesmo com meses sem rodada no meio.

// A partir desta rodada o app grava, na abertura, quem tem o ponto azul nela
// (blue_point_history). Antes, só existe a contagem.
export const BLUE_RECORD_FROM = "2027-02"

export type BlueRound = {
  // "YYYY-MM" da rodada
  month: string
  // Desafiados na rodada (jogos não cancelados)
  challenged: Set<number>
  // Desafiaram na janela do ponto azul da rodada
  used: Set<number>
  // Não tinham como usar: de licença na rodada ou com o jogo de volta da licença
  couldNotUse: Set<number>
  // Quem tinha o ponto azul na rodada (registro da abertura); null = sem
  // registro, vale a contagem
  had: Set<number> | null
}

export type BlueStreak = {
  count: number
  months: string[]
  // Rodada em que tinha o ponto azul e não usou (a contagem recomeçou ali)
  lastUnused: string | null
}

// Contagem de rodadas seguidas como desafiado, rodada a rodada (em ordem).
// Quem tinha o ponto azul numa rodada e não usou recomeça do zero, e ser
// desafiado nessa rodada não conta.
export function blueStreaks(rounds: BlueRound[], userIds: number[], threshold: number): Map<number, BlueStreak> {
  const states = new Map<number, BlueStreak>(
    userIds.map((userId) => [userId, { count: 0, months: [], lastUnused: null }])
  )
  for (const round of rounds) {
    for (const userId of userIds) {
      const state = states.get(userId) as BlueStreak
      const had = round.had ? round.had.has(userId) : state.count >= threshold
      if (had && !round.used.has(userId) && !round.couldNotUse.has(userId)) {
        states.set(userId, { count: 0, months: [], lastUnused: round.month })
        continue
      }
      states.set(
        userId,
        round.challenged.has(userId)
          ? { ...state, count: state.count + 1, months: [...state.months, round.month] }
          : { ...state, count: 0, months: [] }
      )
    }
  }
  return states
}

// Quem não tinha nenhum adversário possível na rodada: sem jogo, e todos ao
// alcance (até maxUp acima; no acesso, da posição limite para baixo) já tinham
// jogo. Medido na lista do início da rodada. Sem a exceção "ponto azul não
// desafia ponto azul", que só vale na janela do ponto azul.
export function noReachableOpponent(input: {
  startPositions: Map<number, number>
  busy: Set<number>
  accessUsers: Set<number>
  accessFrom: number | null
  maxUp: number
}): Set<number> {
  const locked = new Set<number>()
  for (const [userId, position] of input.startPositions) {
    if (position <= 1 || input.busy.has(userId)) continue
    const isAccess = input.accessUsers.has(userId) && input.accessFrom !== null
    let reachable = false
    for (const [targetId, targetPosition] of input.startPositions) {
      if (targetId === userId || targetPosition <= 0 || input.busy.has(targetId)) continue
      if (isAccess) {
        if (targetPosition < (input.accessFrom as number)) continue
      } else if (targetPosition >= position || position - targetPosition > input.maxUp) {
        continue
      }
      reachable = true
      break
    }
    if (!reachable) locked.add(userId)
  }
  return locked
}

// Ponto azul na rodada seguinte: 2 rodadas seguidas como desafiado ou sem
// adversário possível. O 1º da lista final não ganha.
export function blueDecision(input: {
  finalPosition: number | null
  consecutive: boolean
  locked: boolean
}): { enabled: boolean; reason: "consecutive_challenges" | "no_reachable_opponent" | null } {
  if (input.finalPosition === null || input.finalPosition <= 1) return { enabled: false, reason: null }
  if (input.locked) return { enabled: true, reason: "no_reachable_opponent" }
  if (input.consecutive) return { enabled: true, reason: "consecutive_challenges" }
  return { enabled: false, reason: null }
}

// Fechar rodada: quem teve o ponto azul dado ou tirado à mão depois do Salvar
// fica como o admin deixou.
export function withoutManualChanges<T extends { userId: number }>(items: T[], manualAfterSave: Set<number>): T[] {
  return items.filter((item) => !manualAfterSave.has(item.userId))
}
