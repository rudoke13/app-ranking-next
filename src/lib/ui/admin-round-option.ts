// Nome de cada opção do seletor "Rodada" do painel do admin no Ranking
// (spec 2026-12-04-rodadas-independentes, R9).
export function adminRoundOptionLabel(input: {
  value: string
  // Mês que a tela mostra como "hoje": o da rodada aberta ou, sem ela, o do calendário.
  liveMonth: string | null
  openRoundMonth: string | null
  roundLabel?: string
  fallback: string
}): string {
  const name = input.roundLabel ?? input.fallback
  if (input.openRoundMonth && input.value === input.openRoundMonth) return `${name} (aberta)`
  if (!input.openRoundMonth && input.value === input.liveMonth) return "Agora (sem rodada aberta)"
  return name
}
