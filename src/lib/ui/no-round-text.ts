import { formatRoundMoment } from "@/lib/domain/round-schedule"

// R9 (spec 2026-12-04-rodadas-independentes-design.md): o aviso de quem abre
// Ranking, Início ou Desafios sem rodada aberta na categoria.
export function noRoundText(
  next: { label: string; opensAt: string } | null,
  now: Date = new Date()
): { title: string; description: string } {
  const title = "Sem rodada aberta"
  if (!next) return { title, description: "Nenhuma rodada programada." }
  const opensAt = new Date(next.opensAt)
  // Data de abrir já passada: está esperando a anterior fechar ou o admin
  // ajustar as datas.
  if (opensAt.getTime() <= now.getTime()) {
    return { title, description: `Próxima: ${next.label}, abre em breve.` }
  }
  return { title, description: `Próxima: ${next.label}, abre em ${formatRoundMoment(opensAt)}` }
}
