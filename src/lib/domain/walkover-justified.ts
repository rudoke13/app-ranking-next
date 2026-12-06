// W.O. justificado (spec 2026-12-04-blocos-6-7, 6.9): o admin marca o atestado
// de um jogador no jogo com W.O. dele. Não conta para a penalidade (2 seguidos e
// 3 no ano); o resultado do jogo não muda. Quando passa a valer depende da
// rodada do jogo.

export type JustifiedRoundState = "open" | "saved" | "closed"

// Sem rodada (jogo antigo) conta como fechada: nada é recalculado.
export function justifiedRoundState(round: { status: string } | null, monthSaved: boolean): JustifiedRoundState {
  if (!round || round.status !== "open") return "closed"
  return monthSaved ? "saved" : "open"
}

export function justifiedNotice(state: JustifiedRoundState, justified: boolean): string {
  if (justified) {
    if (state === "open") return "Vale no Salvar desta rodada."
    if (state === "saved") return "Para valer nesta rodada, Restaurar e Salvar de novo."
    return "A penalidade daquela rodada não é devolvida; o W.O. deixa de contar só nas rodadas seguintes."
  }
  if (state === "open") return "O W.O. volta a contar no Salvar desta rodada."
  if (state === "saved") return "Para contar nesta rodada, Restaurar e Salvar de novo."
  return "A rodada já fechou; o W.O. volta a contar nas rodadas seguintes."
}
