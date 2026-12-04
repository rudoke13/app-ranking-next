import { cn } from "@/lib/utils"

// Cartão do jogador na tela do Ranking (revisão final do 2.3, 03/12/2026).

// O destaque de 2 s ("Ir para minha posição") precisa vencer a cor da linha
// selecionada e a do ponto azul: só somar as classes deixava a ordem do CSS
// decidir, e a cor da selecionada ganhava. Sem destaque, a linha fica como antes.
export function playerCardClassName(input: {
  base: string
  isSelected: boolean
  isDragging: boolean
  isHighlighted: boolean
}): string {
  const value = [
    input.base,
    input.isDragging ? "ring-2 ring-primary/30 opacity-70" : "",
    input.isSelected ? "ring-2 ring-primary/40 border-primary/60" : "",
    !input.isSelected && !input.isDragging && !input.isHighlighted ? "ring-0" : "",
  ]
    .filter(Boolean)
    .join(" ")
  return input.isHighlighted ? cn(value, "ring-2 ring-primary border-primary dark:border-primary") : value
}

// Mês passado é só consulta: sem Desafiar e sem Editar (o Editar gravaria na
// inscrição de hoje o ponto azul e o acesso daquele mês).
export function rankingRowActions(input: {
  canManage: boolean
  editing: boolean
  isPastMonth: boolean
  // Sem rodada aberta na categoria ninguém desafia (R9, rodadas independentes).
  hasOpenRound: boolean
}): { challenge: boolean; adminEdit: boolean } {
  const open = !input.editing && !input.isPastMonth
  return { challenge: open && input.hasOpenRound, adminEdit: open && input.canManage }
}

// Cor da linha do Ranking (bloco 5, spec 2026-12-03-cores-design.md): linhas
// alternadas nas cores do tema; ponto azul com fundo azul-claro no claro e
// quase preto com borda azul no escuro.
export function rankingRowTone(input: { index: number; isBluePoint: boolean }): string {
  if (input.isBluePoint) {
    return "bg-sky-100 border-sky-400/70 ring-1 ring-sky-300/60 dark:bg-[#1a2328] dark:border-primary dark:ring-primary/40"
  }
  return input.index % 2 === 0 ? "bg-sky-50/80 dark:bg-card" : "bg-white dark:bg-muted"
}
