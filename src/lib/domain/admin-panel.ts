import { categorySummaryText, type CategorySummary } from "@/lib/domain/dashboard-categories"
import { formatRoundMoment } from "@/lib/domain/round-schedule"

// Painel do admin (pedido do usuário, 06/12/2026): o que precisa de atenção e
// uma linha por categoria. Sem banco aqui; o loader junta os dados.

export type PanelCategoryInput = {
  summary: CategorySummary
  // Rodada aberta e quando o prazo dela termina.
  open: { label: string; closesAt: Date | null } | null
  // Próxima rodada programada (estado como no quadro do Ranking).
  next: { label: string; opensAt: Date; state: "programada" | "esperando" | "atrasada" } | null
}

export type PanelPending = { text: string; href: string }

export type PanelCategoryRow = {
  id: number
  name: string
  summary: string
  next: string
  href: string
}

export type AdminPanelView = {
  pending: PanelPending[]
  categories: PanelCategoryRow[]
}

const rankingHref = (id: number) => `/ranking?categoria=${id}`

export function adminPanelView(input: {
  categories: PanelCategoryInput[]
  // null: quem vê não é admin (o colaborador não cuida dos pedidos).
  pendingRemovals: number | null
  // Só o admin muda as datas das rodadas; o colaborador avisa o admin.
  canEditRounds?: boolean
  now: Date
}): AdminPanelView {
  const pending: PanelPending[] = []
  if (input.pendingRemovals && input.pendingRemovals > 0) {
    const count = input.pendingRemovals
    pending.push({
      text: `${count} ${count === 1 ? "pedido" : "pedidos"} de saída esperando resposta`,
      href: "/admin/notificacoes",
    })
  }
  // Prazo vencido primeiro (o Fechar libera a próxima), depois datas atrasadas.
  for (const { summary, open } of input.categories) {
    if (open?.closesAt && open.closesAt.getTime() <= input.now.getTime()) {
      pending.push({
        text: `${summary.name}: o prazo da ${open.label} terminou em ${formatRoundMoment(open.closesAt)}. Falta fechar a rodada.`,
        href: rankingHref(summary.id),
      })
    }
  }
  for (const { summary, next } of input.categories) {
    if (next?.state === "atrasada") {
      pending.push({
        text: `${summary.name}: a ${next.label} está atrasada (o ponto azul já passou). ${
          input.canEditRounds === false ? "Avise o admin para ajustar as datas." : "Ajuste as datas em Rodadas."
        }`,
        href: "/admin/rodadas",
      })
    }
  }

  const categories = input.categories.map(({ summary, next }) => ({
    id: summary.id,
    name: summary.name,
    summary: categorySummaryText(summary),
    next: next ? `Próxima: ${next.label} · abre em ${formatRoundMoment(next.opensAt)}` : "Próxima: nenhuma programada",
    href: rankingHref(summary.id),
  }))

  return { pending, categories }
}
