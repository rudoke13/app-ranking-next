// Linha no topo do Ranking que explica ao jogador por que ele não vê "Desafiar".
// Usa só o que a tela já calcula para mostrar ou esconder o botão; não muda regra.
export type ChallengeStatusInput = {
  // O jogador está na lista ativa desta categoria.
  inCategory: boolean
  suspended: boolean
  hasChallenge: boolean
  monthSaved: boolean
  // Fase da rodada: before, waiting_blue, blue, waiting_open, open, after_open, closed.
  phase: string
  isBlue: boolean
  blueCanChallengeInOpen: boolean
  isAccess: boolean
  accessThreshold: number | null
  position: number
  maxUp: number
  // Texto de windowOpensLabel quando a janela deste jogador ainda não abriu.
  windowLabel: string | null
  // A categoria tem rodada aberta. Sem ela, o aviso "Sem rodada aberta" acima
  // da lista já explica (spec 2026-12-04-rodadas-independentes, R9).
  hasOpenRound: boolean
}

export function challengeStatusLine(input: ChallengeStatusInput): string | null {
  if (!input.hasOpenRound) return null
  if (input.suspended) return "Você está em licença neste ranking e não pode desafiar."
  if (!input.inCategory) return null
  if (input.hasChallenge) return "Você já tem um desafio neste mês."
  if (input.monthSaved) {
    return "O ranking deste mês já foi atualizado pelo admin: não dá mais para desafiar neste mês."
  }
  if (input.phase === "closed" || input.phase === "after_open") {
    return "Os desafios deste mês já encerraram."
  }
  if (input.phase === "blue" && !input.isBlue) {
    return input.windowLabel
      ? `Agora só ponto azul desafia. ${input.windowLabel}`
      : "Agora só ponto azul desafia."
  }
  if (input.phase !== "blue" && input.phase !== "open") {
    return input.windowLabel ?? "Os desafios ainda não abriram."
  }
  if (input.phase === "open" && input.isBlue && !input.blueCanChallengeInOpen) {
    return "Você já desafiou na janela do ponto azul: não desafia de novo na janela livre."
  }
  if (input.isAccess && input.accessThreshold) {
    return `Desafio de acesso: você pode desafiar quem está da posição ${input.accessThreshold} em diante.`
  }
  if (input.position === 1) {
    return "Você está em 1º lugar: não há ninguém acima para desafiar."
  }
  return input.phase === "blue"
    ? `Você pode desafiar até ${input.maxUp} posições acima, menos outro ponto azul.`
    : `Você pode desafiar até ${input.maxUp} posições acima.`
}
