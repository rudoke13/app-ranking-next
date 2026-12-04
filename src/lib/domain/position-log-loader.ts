import { db } from "@/lib/db"
import { isAdminActionCode, monthOfDate } from "@/lib/domain/admin-log"
import type { LoggedChange, SaveMark } from "@/lib/domain/position-log"

// Mudanças registradas da posição de um jogador numa categoria, mais as horas
// do Salvar (foto de fim) e da foto de início de cada mês
// (spec 2026-12-04-historico-acoes-design.md, R4). Só a categoria pedida.

const detailsOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const RETURN_NOTES = new Set(["no_one_above", "opponent_returning", "opponent_busy"])
// Volta da licença sem o jogo de volta (spec 2026-12-04-volta-licenca, R5).
const returnNoteOf = (action: string, details: Record<string, unknown>): LoggedChange["returnNote"] =>
  action === "license_off" && typeof details.fallback === "string" && RETURN_NOTES.has(details.fallback)
    ? (details.fallback as LoggedChange["returnNote"])
    : null

const ownMonthOf = (action: string, details: Record<string, unknown>): string | null => {
  const month = typeof details.month === "string" && /^\d{4}-\d{2}$/.test(details.month) ? details.month : null
  if (action === "month_restored") return month
  if (action === "manual_order" && details.phase === "after_save") return month
  return null
}

async function photoTimes(rankingId: number, type: "start" | "end"): Promise<Map<string, Date>> {
  const rows = await db.ranking_snapshots.groupBy({
    by: ["round_month"],
    where: { ranking_id: rankingId, snapshot_type: type },
    _min: { created_at: true },
  })
  const result = new Map<string, Date>()
  for (const row of rows) {
    const at = row._min.created_at
    if (at) result.set(monthOfDate(row.round_month), at)
  }
  return result
}

export async function loadPositionLog(
  rankingId: number,
  userId: number
): Promise<{ changes: LoggedChange[]; saves: SaveMark[]; startPhotos: Map<string, Date> }> {
  const [rows, ends, startPhotos] = await Promise.all([
    db.admin_action_positions.findMany({
      where: { ranking_id: rankingId, user_id: userId },
      // O registro inicial grava duas ações com a mesma hora: vale a ordem de gravação.
      orderBy: { action_id: "asc" },
      select: {
        from_position: true,
        to_position: true,
        admin_actions: {
          select: { action: true, created_at: true, undated: true, target_user_id: true, reason: true, details: true },
        },
      },
    }),
    photoTimes(rankingId, "end"),
    photoTimes(rankingId, "start"),
  ])

  const changes: LoggedChange[] = []
  for (const row of rows) {
    const action = row.admin_actions
    if (!isAdminActionCode(action.action)) continue
    changes.push({
      at: action.created_at,
      undated: action.undated,
      action: action.action,
      isTarget: action.target_user_id === userId,
      from: row.from_position,
      to: row.to_position,
      reason: action.reason,
      ownMonth: ownMonthOf(action.action, detailsOf(action.details)),
      returnNote: action.target_user_id === userId ? returnNoteOf(action.action, detailsOf(action.details)) : null,
    })
  }
  const saves: SaveMark[] = [...ends].map(([month, savedAt]) => ({ month, savedAt }))
  return { changes, saves, startPhotos }
}
