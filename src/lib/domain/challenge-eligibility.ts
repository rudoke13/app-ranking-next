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

// Item 4.2 (spec 2026-12-03-bloco4-design.md): por que o jogador não pode
// desafiar este alvo agora. null quando pode (ou quando o alvo é ele mesmo).
// Mesmas regras de showChallengeTo/canChallengeNow: há motivo se, e só se,
// canChallengeNow é falso. O nome vai sem artigo (serve para "Pedro" e "Ana").
export function challengeBlockReason(
  viewer: ChallengeViewer,
  target: ChallengeTarget & { name: string },
  rules: ChallengeRules,
  windowLabel: string | null
): string | null {
  if (target.userId === viewer.userId) return null
  if (viewer.isSuspended) return "Você está em licença neste ranking."

  if (viewer.isAccess) {
    if (!rules.accessThreshold) {
      return "Esta categoria não tem posição liberada para o desafio de acesso."
    }
    if (target.position < rules.accessThreshold) {
      return `No desafio de acesso, você desafia da posição ${rules.accessThreshold} em diante.`
    }
  } else {
    if (viewer.position <= 0) return "Você não está na lista desta categoria."
    if (target.position <= 0 || target.position >= viewer.position) {
      return "Você só pode desafiar quem está acima de você."
    }
    const distance = viewer.position - target.position
    if (distance > rules.maxUp) {
      return `${target.name} está ${distance} posições acima; você pode desafiar até ${rules.maxUp}.`
    }
  }

  if (target.isSuspended) return `${target.name} está em licença.`
  if (target.hasChallenge) return `${target.name} já tem desafio nesta rodada.`
  if (rules.phase === "blue" && viewer.isBlue && target.isBluePoint) {
    return "Na janela do ponto azul, ponto azul não desafia outro ponto azul."
  }
  if (viewer.monthLocked) return "O ranking deste mês já foi atualizado pelo admin."
  if (rules.phase === "closed" || rules.phase === "after_open") {
    return "Os desafios deste mês já encerraram."
  }
  if (viewer.hasChallenge) return "Você já tem desafio nesta rodada."
  if (rules.phase === "blue" && !viewer.isBlue) {
    return windowLabel ? `Agora só ponto azul desafia. ${windowLabel}` : "Agora só ponto azul desafia."
  }
  if (rules.phase === "open" && viewer.isBlue && !viewer.blueCanChallengeInOpen) {
    return "Você já desafiou na janela do ponto azul: não desafia de novo na janela livre."
  }
  if (rules.phase !== "blue" && rules.phase !== "open") {
    return windowLabel ?? "Os desafios ainda não abriram."
  }
  return null
}

// Marca azul no Ranking. Sem rodada aberta: quem terá o ponto azul na próxima
// rodada (pedido do usuário, 06/12/2026). Com a rodada aberta: todos durante a
// janela do ponto azul e, depois dela, só quem usou.
export function showsBluePoint(input: {
  hasBluePoint: boolean
  roundOpen: boolean
  bluePhaseOpen: boolean
  usedBlueWindow: boolean
}): boolean {
  if (!input.hasBluePoint) return false
  if (!input.roundOpen || input.bluePhaseOpen) return true
  return input.usedBlueWindow
}
