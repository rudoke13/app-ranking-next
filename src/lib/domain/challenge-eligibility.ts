import type { ChallengeWindowState } from "@/lib/domain/challenges"

// Quem pode ser desafiado agora (spec 2026-12-03-dashboard-jogador-design.md).
// A mesma regra da tela do Ranking (antes escrita só em RankingList.tsx), usada
// também pelas sugestões do Dashboard. O servidor (POST /api/challenges) é quem
// decide ao criar o desafio; esta regra é mais restrita que a dele, então nunca
// mostra um alvo que o servidor recusaria.

export type ChallengePhase = ChallengeWindowState["phase"]

export type ChallengeViewer = {
  userId: number
  // 0 = fora da lista
  position: number
  isBlue: boolean
  // Ponto azul que não usou a janela azul pode desafiar na janela livre
  blueCanChallengeInOpen: boolean
  // Acesso que vale (accessApplies)
  isAccess: boolean
  isSuspended: boolean
  // Já tem desafio no mês da rodada
  hasChallenge: boolean
  // Mês salvo: só o admin ainda cria desafio (savedMonthBlockReason)
  monthLocked: boolean
}

export type ChallengeTarget = {
  userId: number
  position: number
  isBluePoint: boolean
  isSuspended: boolean
  hasChallenge: boolean
}

export type ChallengeRules = {
  phase: ChallengePhase
  maxUp: number
  accessThreshold: number | null
}

// Tipo de desafio liberado para o jogador nesta fase (janela azul só para o
// azul; na livre, o azul só se não usou a janela azul).
export function challengeTypeAllowed(viewer: ChallengeViewer, phase: ChallengePhase): boolean {
  if (viewer.isSuspended) return false
  if (phase === "blue") return viewer.isBlue
  if (phase === "open") return !viewer.isBlue || viewer.blueCanChallengeInOpen
  return true
}

// O botão Desafiar aparece para este alvo (mesmo que ainda não possa clicar).
export function showChallengeTo(
  viewer: ChallengeViewer,
  target: ChallengeTarget,
  rules: ChallengeRules
): boolean {
  if (viewer.isSuspended || target.isSuspended) return false
  if (target.userId === viewer.userId) return false
  if (rules.phase === "blue" && viewer.isBlue && target.isBluePoint) return false
  if (viewer.isAccess) {
    return Boolean(rules.accessThreshold) && target.position >= (rules.accessThreshold ?? 0)
  }
  return (
    viewer.position > 0 &&
    target.position > 0 &&
    target.position < viewer.position &&
    viewer.position - target.position <= rules.maxUp
  )
}

export function canChallengeNow(
  viewer: ChallengeViewer,
  target: ChallengeTarget,
  rules: ChallengeRules
): boolean {
  const windowOpen = rules.phase === "blue" || rules.phase === "open"
  return (
    showChallengeTo(viewer, target, rules) &&
    windowOpen &&
    challengeTypeAllowed(viewer, rules.phase) &&
    !viewer.monthLocked &&
    !viewer.hasChallenge &&
    !target.hasChallenge
  )
}

export function challengeableNow<T extends ChallengeTarget>(
  viewer: ChallengeViewer,
  targets: T[],
  rules: ChallengeRules
): T[] {
  return targets
    .filter((target) => canChallengeNow(viewer, target, rules))
    .sort((a, b) => a.position - b.position)
}
