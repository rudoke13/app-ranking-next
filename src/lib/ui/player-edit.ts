// "Editar" de um jogador no Ranking (pedido do usuário, 06/12/2026): o ponto
// azul só vai junto quando o admin muda esse campo. O que a tela mostra pode
// não ser o que está gravado (depois do prazo do ponto azul, quem não usou
// aparece sem a marca), então mandar o valor mostrado apagaria o ponto azul.

export type PlayerEditFlags = {
  isBluePoint: boolean
  isSuspended: boolean
  isAccessChallenge: boolean
}

export function playerEditChanges(
  initial: PlayerEditFlags,
  form: PlayerEditFlags
): { is_blue_point?: boolean; is_suspended: boolean; is_access_challenge: boolean } {
  return {
    ...(form.isBluePoint !== initial.isBluePoint ? { is_blue_point: form.isBluePoint } : {}),
    is_suspended: form.isSuspended,
    is_access_challenge: form.isAccessChallenge,
  }
}
