/**
 * Telefone de um participante do desafio: a equipe vê todos; o jogador vê só o
 * do próprio adversário (para combinar o jogo). Nos desafios dos outros, nada.
 */
export function canSeeParticipantPhone(input: {
  viewerId: number
  isStaff: boolean
  participantId: number
  challengerId: number
  challengedId: number
}): boolean {
  if (input.isStaff) return true
  const viewerPlays =
    input.viewerId === input.challengerId || input.viewerId === input.challengedId
  return viewerPlays && input.viewerId !== input.participantId
}
