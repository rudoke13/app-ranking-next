import type { AdminActionCode, PositionRow } from "@/lib/domain/admin-log"

// Edição de usuário pela equipe (spec 2026-12-04-historico-acoes-design.md, R1):
// compara o antes e o depois e decide os registros. Só o que mudou vira
// registro; dos dados pessoais, só os nomes dos campos.

export type UserState = {
  role: string
  // Só para comparar: os valores nunca vão para o registro
  profile: Record<string, string | null>
  collaboratorRankingIds: number[]
  // returnMode: volta da licença marcada pelo jogador (spec 2026-12-04-volta-licenca-design.md)
  memberships: Array<{ rankingId: number; suspended: boolean; bluePoint: boolean; access: boolean; returnMode?: string | null }>
}

export type PlannedAction = {
  action: AdminActionCode
  rankingId: number | null
  details?: Record<string, unknown>
}

export type PlannedWithPositions = PlannedAction & { positions: PositionRow[] }

const POSITION_ACTIONS = new Set<AdminActionCode>([
  "member_moved",
  "member_removed",
  "member_added",
  "license_on",
  "license_off",
  "account_deactivated",
  "account_reactivated",
])

const sameIds = (a: number[], b: number[]) =>
  a.length === b.length && [...a].sort((x, y) => x - y).every((value, index) => value === [...b].sort((x, y) => x - y)[index])

export function userPatchActions(
  before: UserState,
  after: UserState,
  opts: { tempPassword: boolean; movedFrom: number | null; active?: boolean }
): PlannedAction[] {
  const actions: PlannedAction[] = []
  const beforeMembers = new Map(before.memberships.map((row) => [row.rankingId, row]))
  const afterMembers = new Map(after.memberships.map((row) => [row.rankingId, row]))

  // "Desativar/reativar conta" suspende/volta todas as categorias de uma vez.
  const accountToggle = opts.active !== undefined
  if (accountToggle) {
    const changed = before.memberships.some((row) => {
      const next = afterMembers.get(row.rankingId)
      return next !== undefined && next.suspended !== row.suspended
    })
    if (changed) actions.push({ action: opts.active ? "account_reactivated" : "account_deactivated", rankingId: null })
  }

  if (before.role !== after.role) {
    actions.push({ action: "role_changed", rankingId: null, details: { from: before.role, to: after.role } })
  }

  const fields = Array.from(new Set([...Object.keys(before.profile), ...Object.keys(after.profile)]))
    .filter((field) => (before.profile[field] ?? null) !== (after.profile[field] ?? null))
    .sort()
  if (fields.length) actions.push({ action: "profile_changed", rankingId: null, details: { fields } })

  if (opts.tempPassword) actions.push({ action: "temp_password", rankingId: null })

  if (!sameIds(before.collaboratorRankingIds, after.collaboratorRankingIds)) {
    actions.push({
      action: "collaborator_rankings_changed",
      rankingId: null,
      details: { from: before.collaboratorRankingIds, to: after.collaboratorRankingIds },
    })
  }

  const rankingIds = Array.from(new Set([...beforeMembers.keys(), ...afterMembers.keys()])).sort((a, b) => a - b)
  for (const rankingId of rankingIds) {
    const was = beforeMembers.get(rankingId)
    const now = afterMembers.get(rankingId)
    if (was && !now) {
      if (opts.movedFrom !== rankingId) actions.push({ action: "member_removed", rankingId })
      continue
    }
    if (!was && now) {
      actions.push(
        opts.movedFrom !== null
          ? { action: "member_moved", rankingId, details: { fromRankingId: opts.movedFrom, toRankingId: rankingId } }
          : { action: "member_added", rankingId }
      )
      continue
    }
    if (!was || !now) continue
    if (was.suspended !== now.suspended && !accountToggle) {
      actions.push({ action: now.suspended ? "license_on" : "license_off", rankingId })
    }
    // A equipe desfez a volta marcada e ele continua de licença. Quando a
    // licença sai, a volta some junto e o registro é só o da licença.
    if (was.suspended && now.suspended && was.returnMode && !now.returnMode) {
      actions.push({ action: "license_return_cleared", rankingId, details: { mode: was.returnMode } })
    }
    if (was.bluePoint !== now.bluePoint) {
      actions.push({ action: "blue_point_set", rankingId, details: { value: now.bluePoint } })
    }
    if (was.access !== now.access) {
      actions.push({ action: "access_set", rankingId, details: { value: now.access } })
    }
  }
  return actions
}

// As posições que mudaram vão para a ação da própria categoria (a troca leva as
// duas; a conta, todas). Linha sem dono vai para a primeira ação que muda
// posição. O alvo dá o "estava em" / "em" dos textos.
export function attachPositions(
  actions: PlannedAction[],
  diff: PositionRow[],
  targetUserId: number
): PlannedWithPositions[] {
  const result: PlannedWithPositions[] = actions.map((item) => ({ ...item, positions: [] }))
  const owners = result.filter((item) => POSITION_ACTIONS.has(item.action))
  const ownerOf = (row: PositionRow) =>
    owners.find((item) => {
      if (item.rankingId === null) return true
      if (item.action === "member_moved") {
        return row.rankingId === item.rankingId || row.rankingId === item.details?.fromRankingId
      }
      return row.rankingId === item.rankingId
    }) ?? owners[0]
  for (const row of diff) {
    const owner = ownerOf(row)
    if (owner) owner.positions.push(row)
  }
  for (const item of result) {
    const own = (rankingId: unknown) =>
      item.positions.find((row) => row.userId === targetUserId && row.rankingId === rankingId)
    const extra: Record<string, unknown> = {}
    if (item.action === "license_on" || item.action === "member_removed") {
      const row = own(item.rankingId)
      if (row?.from != null) extra.from = row.from
    } else if (item.action === "license_off" || item.action === "member_added") {
      const row = own(item.rankingId)
      if (row?.to != null) extra.to = row.to
    } else if (item.action === "member_moved") {
      const leaving = own(item.details?.fromRankingId)
      const arriving = own(item.rankingId)
      if (leaving?.from != null) extra.from = leaving.from
      if (arriving?.to != null) extra.to = arriving.to
    }
    if (Object.keys(extra).length) item.details = { ...(item.details ?? {}), ...extra }
  }
  return result
}

// B1 (spec 2026-12-04-blocos-6-7): categorias que a edição do usuário pode
// mexer, em ordem crescente (a mesma ordem em toda trava evita espera cruzada).
export function categoriesToLock(input: {
  current: number[]
  moveTo?: number | null
  membershipRanking?: number | null
  playerRankings?: number[] | null
}): number[] {
  const ids = [...input.current, input.moveTo, input.membershipRanking, ...(input.playerRankings ?? [])]
  return [...new Set(ids.filter((id): id is number => typeof id === "number"))].sort((a, b) => a - b)
}
