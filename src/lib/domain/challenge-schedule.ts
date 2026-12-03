// Item 1.3 (decisão do usuário em 03/12/2026): o desafio criado sem data fica
// com a data do jogo igual à hora da criação, e isso marca o mês dele. A tela
// mostra "A combinar" até o jogador agendar o jogo ("Agendar desafio").
export const DATE_TO_BE_AGREED_TOLERANCE_MS = 60_000

export function isDateToBeAgreed(input: {
  createdAt: Date | null
  scheduledFor: Date
}): boolean {
  if (!input.createdAt) return false
  return (
    Math.abs(input.scheduledFor.getTime() - input.createdAt.getTime()) <
    DATE_TO_BE_AGREED_TOLERANCE_MS
  )
}

// Texto da data do jogo nas telas. Pendente sem data agendada: "A combinar".
// Concluído ou cancelado sem data agendada: nada (a hora da criação não é a do jogo).
export function scheduledDateLabel(input: {
  status: string
  dateToBeAgreed?: boolean
  formatted: string
}): string | null {
  if (!input.dateToBeAgreed) return input.formatted
  return input.status === "scheduled" || input.status === "accepted" ? "A combinar" : null
}
