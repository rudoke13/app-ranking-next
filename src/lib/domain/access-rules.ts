// Regras do desafio de acesso (confirmadas em 02/12/2026), sem acesso a banco:
// - R9: o acesso vale só na rodada em que o jogador entrou (apagado no Fechar mês);
// - R10: quem sai do ranking e volta só tem acesso de novo depois de 6 meses sem
//   jogar, contados do último jogo naquele ranking (qualquer resultado).

export const ACCESS_COOLDOWN_MONTHS = 6

const addMonthsUtc = (value: Date, months: number) => {
  const next = new Date(value)
  next.setUTCMonth(next.getUTCMonth() + months)
  return next
}

const formatDatePt = (value: Date) =>
  value.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })

export function accessBlockReason(input: { lastGameAt: Date | null; now: Date }): string | null {
  if (!input.lastGameAt) return null
  const availableFrom = addMonthsUtc(input.lastGameAt, ACCESS_COOLDOWN_MONTHS)
  if (input.now >= availableFrom) return null
  return (
    `Jogou neste ranking nos últimos ${ACCESS_COOLDOWN_MONTHS} meses (último jogo em ${formatDatePt(input.lastGameAt)}). ` +
    `O desafio de acesso só pode ser ligado a partir de ${formatDatePt(availableFrom)}.`
  )
}

// A trava só vale quando o acesso é ligado agora (estava desligado). Salvar o
// jogador manda as marcações sempre; quem já estava com acesso não é recusado.
export function accessChangeBlockReason(input: {
  current: boolean
  requested: boolean | undefined
  lastGameAt: Date | null
  now: Date
}): string | null {
  if (input.requested !== true || input.current) return null
  return accessBlockReason({ lastGameAt: input.lastGameAt, now: input.now })
}

// Quem entra numa categoria com regra de acesso ganha o acesso automaticamente,
// se não jogou nela nos últimos 6 meses. Categoria sem regra (Feminino B) não tem acesso.
export function grantsAccessOnJoin(input: {
  accessThreshold: number | null
  lastGameAt: Date | null
  now: Date
}): boolean {
  if (!input.accessThreshold) return false
  return accessBlockReason({ lastGameAt: input.lastGameAt, now: input.now }) === null
}

// O desafio de acesso só existe nas categorias com regra de acesso (regulamento,
// seção 5). Marcado à mão numa categoria sem regra (Feminino B), não vale: o
// jogador desafia como os outros, até o limite normal de posições.
export function accessApplies(input: {
  isAccessChallenge: boolean
  accessThreshold: number | null
}): boolean {
  return input.isAccessChallenge && Boolean(input.accessThreshold)
}
