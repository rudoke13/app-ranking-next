// Desafio manual do admin (spec 2026-12-04-blocos-6-7, 6.5): o admin pode criar
// fora da regra; o app diz o que está fora e pede o motivo. As regras são as
// mesmas que travam o jogador em POST /api/challenges.

export function manualChallengeWarnings(input: {
  challengerPosition: number | null
  challengedPosition: number | null
  maxUp: number
  challengerHasAccess: boolean
  accessFrom: number | null
  challengerBlue: boolean
  challengedBlue: boolean
  bluePhase: boolean
  monthSaved: boolean
}): string[] {
  const warnings: string[] = []
  const challenger = input.challengerPosition && input.challengerPosition > 0 ? input.challengerPosition : null
  const challenged = input.challengedPosition && input.challengedPosition > 0 ? input.challengedPosition : null

  if (input.challengerHasAccess) {
    if (input.accessFrom !== null && challenged !== null && challenged < input.accessFrom) {
      warnings.push(`Fora da regra: jogador de acesso só desafia a partir da posição ${input.accessFrom}.`)
    }
  } else if (challenger !== null && challenged !== null) {
    const up = challenger - challenged
    if (up < 0) warnings.push("Fora da regra: o desafiante está acima do desafiado.")
    else if (up > input.maxUp) {
      warnings.push(`Fora da regra: o desafiante está ${up} posições abaixo (o limite é ${input.maxUp}).`)
    }
  }

  if (input.bluePhase) {
    if (!input.challengerBlue) warnings.push("Fora da regra: na janela do ponto azul só desafia quem tem ponto azul.")
    else if (input.challengedBlue) {
      warnings.push("Fora da regra: na janela do ponto azul, um ponto azul não desafia outro ponto azul.")
    }
  }

  if (input.monthSaved) warnings.push("Fora da regra: a rodada já foi salva.")
  return warnings
}
