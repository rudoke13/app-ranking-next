import type { SessionPayload } from "@/lib/auth/types"
import { adminPanelView, type AdminPanelView, type PanelCategoryInput } from "@/lib/domain/admin-panel"
import { getAllowedRankingIds } from "@/lib/domain/collaborator-access"
import { loadCategorySummaries } from "@/lib/domain/dashboard-categories-loader"
import { hasAdminAccess } from "@/lib/domain/permissions"
import { countPendingRemovalRequests } from "@/lib/domain/removal-requests"
import { ensureRoundsOpened } from "@/lib/domain/round-auto-open"
import { findOpenRound, roundStateFor } from "@/lib/domain/round-lifecycle"

// Painel do admin (06/12/2026). O colaborador vê só as categorias dele e não
// vê os pedidos de saída (essa tela é só do admin).
export async function loadAdminPanel(session: SessionPayload, now: Date): Promise<AdminPanelView> {
  // Abre a programada cuja data chegou antes de ler as rodadas (R5).
  await ensureRoundsOpened(now)
  const allowed = await getAllowedRankingIds(session)
  const summaries = (await loadCategorySummaries(now)).filter(
    (summary) => allowed === null || allowed.includes(summary.id)
  )

  // Uma categoria por vez: o banco real aceita poucas conexões ao mesmo tempo.
  const categories: PanelCategoryInput[] = []
  for (const summary of summaries) {
    const [state, open] = await Promise.all([roundStateFor(summary.id, now), findOpenRound(summary.id)])
    categories.push({
      summary,
      open: state.open ? { label: state.open.label, closesAt: open?.closesAt ?? null } : null,
      next: state.next
        ? { label: state.next.label, opensAt: new Date(state.next.opensAt), state: state.next.state }
        : null,
    })
  }

  const pendingRemovals = hasAdminAccess(session)
    ? await countPendingRemovalRequests().catch(() => 0)
    : null

  return adminPanelView({ categories, pendingRemovals, canEditRounds: hasAdminAccess(session), now })
}
