import { formatMonthYearPt } from "@/lib/date"

// Fechamento da rodada no Ranking (spec 2026-12-04-blocos-6-7, 6.1): etapas
// Aberta → Prévia → Salva → Fechada e as confirmações com categoria e rodada.

export type RoundStage = "aberta" | "previa" | "salva" | "fechada"

export const ROUND_STAGES: Array<{ key: RoundStage; label: string }> = [
  { key: "aberta", label: "Aberta" },
  { key: "previa", label: "Prévia" },
  { key: "salva", label: "Salva" },
  { key: "fechada", label: "Fechada" },
]

export function roundStage(input: { openRoundSelected: boolean; hasPreview: boolean; saved: boolean }): RoundStage {
  if (!input.openRoundSelected) return "fechada"
  if (input.saved) return "salva"
  if (input.hasPreview) return "previa"
  return "aberta"
}

type Confirm = { title: string; description: string }

const monthWord = (value: string) => formatMonthYearPt(value).split(" ")[0].toLowerCase()

export function saveConfirm(input: { roundLabel: string; categoryName: string; autoWalkovers: number }): Confirm {
  const n = input.autoWalkovers
  const walkovers =
    n === 0 ? "" : n === 1 ? " e 1 jogo sem resultado vira W.O. automático" : ` e ${n} jogos sem resultado viram W.O. automático`
  return {
    title: "Salvar a rodada?",
    description: `Salvar a ${input.roundLabel} do ${input.categoryName}? As posições passam a valer${walkovers}.`,
  }
}

export function closeConfirm(input: { roundLabel: string; categoryName: string; nextMonth: string | null }): Confirm {
  const blue = input.nextMonth ? `de ${monthWord(input.nextMonth)}` : "da próxima rodada"
  return {
    title: "Fechar a rodada?",
    description: `Fechar a ${input.roundLabel} do ${input.categoryName}? As posições ficam como estão e o ponto azul ${blue} é marcado.`,
  }
}

export function restoreConfirm(input: { categoryName: string; month: string; autoWalkovers: number }): Confirm {
  const n = input.autoWalkovers
  const walkovers =
    n === 0
      ? ""
      : n === 1
        ? " e desfaz o W.O. automático (o jogo volta a ficar sem resultado)"
        : ` e desfaz os ${n} W.O. automáticos (os jogos voltam a ficar sem resultado)`
  return {
    title: "Restaurar a rodada?",
    description: `Volta o ${input.categoryName} ao início de ${monthWord(input.month)}: apaga o resultado salvo${walkovers}.`,
  }
}

export function closeAllConfirm(input: { month: string; names: string[] }): Confirm {
  const year = input.month.slice(0, 4)
  return {
    title: "Fechar todas as categorias?",
    description: `Fechar a rodada de ${monthWord(input.month)}/${year} de ${input.names.length} categorias: ${input.names.join(", ")}?`,
  }
}
