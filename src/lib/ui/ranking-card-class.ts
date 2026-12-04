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
}): { challenge: boolean; adminEdit: boolean } {
  const open = !input.editing && !input.isPastMonth
  return { challenge: open, adminEdit: open && input.canManage }
}
