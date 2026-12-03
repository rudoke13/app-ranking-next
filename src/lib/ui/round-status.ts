import { formatDateInAppTz } from "@/lib/timezone-client"

// Selo da rodada no Dashboard. A rodada fica aberta desde o Fechar mês anterior
// (ex.: fev/2027 aberta em dez/2026); antes do ponto azul ela ainda não começou.
export function roundStatusLabel(
  round: { status: string; bluePointOpensAt: string } | null,
  now: number
): string {
  if (!round || round.status !== "open") return "Fechada"
  const startsAt = new Date(round.bluePointOpensAt).getTime()
  if (Number.isFinite(startsAt) && now < startsAt) {
    return `Começa em ${formatDateInAppTz(round.bluePointOpensAt)}`
  }
  return "Em andamento"
}
