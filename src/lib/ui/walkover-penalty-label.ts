// Textos da penalidade de W.O. no Perfil. A penalidade só acontece quando o
// admin salva o mês: antes disso o jogador vê que vai perder.
type Reason = "consecutive" | "year"
// undefined: resposta antiga da API, sem o estado; vale como já aplicada.
type Status = "applied" | "pending" | null | undefined
type Pill = { label: string; tone: "danger" | "warning" | "neutral" }

const NONE: Pill = { label: "Sem penalidade", tone: "neutral" }

const reasonsLabel = (reasons: Reason[]) =>
  reasons.map((reason) => (reason === "consecutive" ? "2 seguidos" : "3 no ano")).join(" e ")

export function penaltyMonthPill(input: {
  positions: number
  reasons: Reason[]
  status: Status
}): Pill {
  if (!input.reasons.length || input.status === null) return NONE
  const why = reasonsLabel(input.reasons)
  return input.status === "pending"
    ? {
        label: `Vai perder ${input.positions} posições quando o ranking do mês for atualizado (${why})`,
        tone: "warning",
      }
    : { label: `Perdeu ${input.positions} posições (${why})`, tone: "danger" }
}

export function penaltyHeaderPill(input: {
  positions: number
  monthLabel: string | null
  reasons: Reason[]
  status: Status
}): Pill {
  if (!input.monthLabel || !input.reasons.length || input.status === null) return NONE
  const month = input.monthLabel.toLowerCase()
  return input.status === "pending"
    ? { label: `Vai perder ${input.positions} posições em ${month}`, tone: "warning" }
    : { label: `Perdeu ${input.positions} posições em ${month}`, tone: "danger" }
}
