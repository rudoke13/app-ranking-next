import type { Prisma } from "@prisma/client"

// Regra do clube (confirmada em 02/12/2026): o desafio pertence ao mês em que
// está agendado em Desafios (scheduled_for). Lançar o resultado no mês seguinte
// não muda o mês do desafio; a data do resultado (played_at) nunca decide o mês.

export function challengeReferenceDate(challenge: { scheduled_for: Date }) {
  return challenge.scheduled_for
}

export function challengesInPeriod(
  start: Date,
  end: Date
): Prisma.challengesWhereInput {
  return { scheduled_for: { gte: start, lt: end } }
}

// Trava (confirmada em 02/12/2026): o jogador não remarca o desafio para depois
// do prazo de jogos da rodada; assim o desafio não muda de mês. O admin não passa
// por esta trava (ele corrige datas quando precisa).
export function rescheduleBlockReason(input: {
  newScheduledFor: Date
  matchesDeadline: Date | null
  // Início do mês do desafio: remarcar para antes tiraria o desafio do mês.
  monthStart?: Date
}): string | null {
  if (input.monthStart && input.newScheduledFor.getTime() < input.monthStart.getTime()) {
    return "A nova data fica antes do mes do desafio. Se precisar, fale com o admin."
  }
  if (
    input.matchesDeadline &&
    input.newScheduledFor.getTime() > input.matchesDeadline.getTime()
  ) {
    return "A nova data passa do prazo de jogos da rodada. Se precisar, fale com o admin."
  }
  return null
}

// Trava (confirmada em 02/12/2026): depois que o admin salva o ranking do mês,
// o jogador não lança resultado, não edita placar e não cria desafio naquele
// mês. O admin pode (e o Fechar mês avisa se algo mudou depois do Salvar).
export function savedMonthBlockReason(input: {
  isAdmin: boolean
  monthSaved: boolean
}): string | null {
  if (input.monthSaved && !input.isAdmin) {
    return "O ranking deste mes ja foi atualizado pelo admin. Fale com o admin."
  }
  return null
}

// Com o mês salvo e ainda aberto, apagar ou tirar do mês um desafio deixaria o
// ranking salvo contando um jogo que sumiu, sem o Fechar mês perceber. Mês já
// fechado não tem Restaurar: o admin apaga e move como antes.
export function savedMonthAdminBlockReason(input: {
  monthSaved: boolean
  monthOpen: boolean
  action: "delete" | "move"
}): string | null {
  if (!input.monthSaved || !input.monthOpen) return null
  return input.action === "delete"
    ? "O ranking deste mes ja foi salvo. Para apagar este desafio, use Restaurar antes; depois Atualizar e Salvar de novo."
    : "O ranking deste mes ja foi salvo. Para tirar este desafio do mes, use Restaurar antes; depois Atualizar e Salvar de novo."
}
