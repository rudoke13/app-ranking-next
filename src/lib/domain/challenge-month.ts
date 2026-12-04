import type { Prisma } from "@prisma/client"

// Rodadas independentes (spec 2026-12-04-rodadas-independentes-design.md, R2):
// o jogo pertence à rodada que estava aberta na categoria quando o desafio foi
// criado (challenges.round_id), para sempre. O mês do jogo é o mês dessa rodada
// (rounds.reference_month); remarcar ou lançar o resultado depois não muda nada.
// Jogo sem rodada (antigo, não ligado) não tem mês e não conta, como hoje.

export type ChallengeRoundRef = { rounds: { reference_month: Date } | null }

// Para buscar o mês da rodada junto com o desafio.
export const challengeRoundSelect = { rounds: { select: { reference_month: true } } } as const

export function challengeRoundMonth(challenge: ChallengeRoundRef): Date | null {
  return challenge.rounds?.reference_month ?? null
}

// "YYYY-MM" da rodada do jogo; "" sem rodada.
export function challengeRoundMonthValue(challenge: ChallengeRoundRef): string {
  const month = challengeRoundMonth(challenge)
  if (!month) return ""
  return `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}`
}

// start e end chegam como o mês (dia 1, meia-noite UTC), igual a
// rounds.reference_month e ranking_snapshots.round_month. Alguns chamadores
// mandam o dia 1 à meia-noite local ou de Brasília: vale o dia 1 em UTC.
const monthKeyOf = (value: Date) =>
  new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1))

export function challengesInPeriod(
  start: Date,
  end: Date
): Prisma.challengesWhereInput {
  return { rounds: { reference_month: { gte: monthKeyOf(start), lt: monthKeyOf(end) } } }
}

// R3: o jogador remarca só dentro do período da rodada do jogo (da abertura ao
// encerramento). O admin não passa por esta trava; a rodada do jogo não muda.
export function rescheduleBlockReason(input: {
  newScheduledFor: Date
  roundOpensAt: Date | null
  roundClosesAt: Date | null
}): string | null {
  const when = input.newScheduledFor.getTime()
  if (input.roundOpensAt && when < input.roundOpensAt.getTime()) {
    return "A nova data fica antes do início da rodada. Se precisar, fale com o admin."
  }
  if (input.roundClosesAt && when > input.roundClosesAt.getTime()) {
    return "A nova data passa do encerramento da rodada. Se precisar, fale com o admin."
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
    return "O ranking deste mês já foi atualizado pelo admin. Fale com o admin."
  }
  return null
}

// Chave de um mês salvo de uma categoria, para a lista de Desafios.
export function savedMonthKey(rankingId: number, monthValue: string) {
  return `${rankingId}:${monthValue}`
}

// Os botões seguem a mesma trava do servidor (savedMonthBlockReason).
export function resultButtonsForViewer(input: {
  canResult: boolean
  canEditResult: boolean
  isAdmin: boolean
  monthSaved: boolean
}) {
  const blocked =
    savedMonthBlockReason({ isAdmin: input.isAdmin, monthSaved: input.monthSaved }) !== null
  return {
    canResult: input.canResult && !blocked,
    canEditResult: input.canEditResult && !blocked,
  }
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
    ? "O ranking deste mês já foi salvo. Para apagar este desafio, use Restaurar antes; depois Atualizar e Salvar de novo."
    : "O ranking deste mês já foi salvo. Para tirar este desafio do mês, use Restaurar antes; depois Atualizar e Salvar de novo."
}
