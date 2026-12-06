import type { AdminActionCode, PositionRow } from "@/lib/domain/admin-log"
import { RETURN_NOTE } from "@/lib/domain/position-log"
import { monthLabel } from "@/lib/domain/round-schedule"

// Textos da tela "Histórico de ações" (spec 2026-12-04-historico-acoes-design.md).
// A equipe vê os nomes; o jogador nunca vê esta tela.

export type ActionTextInput = {
  action: AdminActionCode
  details: Record<string, unknown> | null
  reason: string | null
  target: string | null
  ranking: string | null
  challengeId: number | null
  // "2026-11"
  roundMonth: string | null
  nameOf: (userId: number) => string
}

const FIELD_NAMES: Record<string, string> = {
  first_name: "nome",
  last_name: "sobrenome",
  nickname: "apelido",
  email: "e-mail",
  phone: "telefone",
  birth_date: "nascimento",
  avatarUrl: "foto",
  // Categoria
  name: "nome",
  description: "descrição",
  is_active: "ativa",
  only_for_enrolled_players: "só inscritos",
  challenge_range: "alcance do desafio",
  has_access_challenge: "desafio de acesso",
  access_from_position: "posição do acesso",
  in_close_all: "Fechar todas",
  // Configurações do app
  app_name: "nome do app",
  logo_url: "logo",
  favicon_url: "favicon",
  pwa_icon_url: "ícone do app",
  maintenance_enabled: "manutenção",
  maintenance_message: "aviso de manutenção",
}

// Como na tela do Ranking.
const CHALLENGE_STATUS: Record<string, string> = {
  scheduled: "pendente",
  accepted: "aceito",
  declined: "recusado",
  completed: "concluído",
  cancelled: "cancelado",
}

const ROLE_NAMES: Record<string, string> = {
  admin: "admin",
  collaborator: "colaborador",
  player: "jogador",
  member: "membro",
}

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null)
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null)
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [])

const shortMonth = (month: string | null): string => {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return "?"
  return `${monthLabel(month).split(" de ")[0]}/${month.slice(0, 4)}`
}

const fields = (value: unknown) => list(value).map((field) => FIELD_NAMES[field] ?? field).join(", ")

export function describeAdminAction(input: ActionTextInput): { title: string; lines: string[] } {
  const d = input.details ?? {}
  const who = input.target ?? "?"
  const month = shortMonth(str(d.month) ?? input.roundMonth)
  const pair = () => {
    const a = num(d.challengerId)
    const b = num(d.challengedId)
    return a !== null && b !== null ? ` ${input.nameOf(a)} × ${input.nameOf(b)}` : ""
  }
  const challenge = `#${input.challengeId ?? "?"}`
  const marked = (value: unknown) => (value === true ? "marcado" : "desmarcado")

  switch (input.action) {
    case "user_created":
      return { title: `Cadastro: ${who}`, lines: [] }
    case "member_added":
      return { title: `Entrou na categoria: ${who}${num(d.to) ? ` (em ${d.to}º)` : ""}`, lines: [] }
    case "member_removed":
      return { title: `Saída da categoria: ${who}${num(d.from) ? ` (estava em ${d.from}º)` : ""}`, lines: [] }
    case "member_moved":
      return { title: `Troca de categoria: ${who} (${str(d.fromRanking) ?? "?"} → ${str(d.toRanking) ?? "?"})`, lines: [] }
    case "license_on":
      return { title: `Licença: ${who} entrou em licença${num(d.from) ? ` (estava em ${d.from}º)` : ""}`, lines: [] }
    case "license_off": {
      const title = `Licença: ${who} voltou${num(d.to) ? ` (em ${d.to}º)` : ""}`
      // Volta pedida pelo próprio jogador (spec 2026-12-04-volta-licenca-design.md, R8).
      if (d.byPlayer !== true) return { title, lines: [] }
      const fallback = str(d.fallback)
      const line = fallback
        ? `Sem jogo de volta: ${RETURN_NOTE[fallback as keyof typeof RETURN_NOTE] ?? fallback}`
        : num(d.challengeId)
          ? `Desafio de volta #${d.challengeId}`
          : d.mode === "below"
            ? "Escolheu voltar 1 abaixo"
            : null
      return { title: `${title} · pedido pelo jogador`, lines: line ? [line] : [] }
    }
    case "license_return_cleared": {
      const mode = d.mode === "challenge" ? "voltar desafiando" : d.mode === "below" ? "voltar 1 abaixo" : null
      return { title: `Volta da licença desfeita: ${who}`, lines: mode ? [`Tinha marcado: ${mode}`] : [] }
    }
    case "removal_approved":
      return { title: `Pedido de saída aprovado: ${who}`, lines: [] }
    case "removal_rejected":
      return { title: `Pedido de saída recusado: ${who}`, lines: [] }
    case "blue_point_set":
      return { title: `Ponto azul ${marked(d.value)}: ${who}`, lines: [] }
    case "access_set":
      return { title: `Desafio de acesso ${marked(d.value)}: ${who}`, lines: [] }
    case "account_deactivated":
      return { title: `Conta desativada: ${who}`, lines: [] }
    case "account_reactivated":
      return { title: `Conta reativada: ${who}`, lines: [] }
    case "role_changed":
      return {
        title: `Função: ${who} (${ROLE_NAMES[str(d.from) ?? ""] ?? "?"} → ${ROLE_NAMES[str(d.to) ?? ""] ?? "?"})`,
        lines: [],
      }
    case "collaborator_rankings_changed":
      return { title: `Categorias do colaborador: ${who}`, lines: [] }
    case "temp_password":
      return { title: `Senha provisória gerada: ${who}`, lines: [] }
    case "profile_changed":
      return { title: `Dados alterados: ${who} (${fields(d.fields)})`, lines: [] }
    case "challenge_created": {
      // Desafio manual fora da regra (6.5): os avisos que o admin viu.
      const warnings = Array.isArray(d.warnings) ? d.warnings.map(str).filter((line): line is string => line !== null) : []
      return { title: `Desafio criado · ${challenge}${pair()}`, lines: warnings }
    }
    case "challenge_result": {
      const before = str(d.before)
      const after = str(d.after) ?? "?"
      return before
        ? { title: `Placar editado · desafio ${challenge}${pair()}`, lines: [`antes ${before} → depois ${after}`] }
        : { title: `Placar lançado · desafio ${challenge}${pair()}`, lines: [`placar ${after}`] }
    }
    case "challenge_edited": {
      const changes = Array.isArray(d.changes) ? (d.changes as Array<Record<string, unknown>>) : []
      return {
        title: `Desafio editado · ${challenge}${pair()}`,
        lines: changes.map((change) => `${str(change.field) ?? "?"}: ${String(change.before ?? "—")} → ${String(change.after ?? "—")}`),
      }
    }
    case "challenge_cancelled":
      return { title: `Desafio cancelado · ${challenge}${pair()}`, lines: [] }
    case "challenge_deleted": {
      const lines = [str(d.status) ? `situação: ${CHALLENGE_STATUS[d.status as string] ?? d.status}` : null, str(d.score) ? `placar ${d.score}` : null]
      return { title: `Desafio excluído · ${challenge}${pair()}`, lines: lines.filter((line): line is string => line !== null) }
    }
    case "walkover_justified": {
      const title = d.justified === true ? "W.O. justificado (atestado)" : "Atestado retirado"
      return { title: `${title}: ${who} · desafio ${challenge}`, lines: str(d.notice) ? [str(d.notice) as string] : [] }
    }
    case "pending_unlocked": {
      const count = Array.isArray(d.challengeIds) ? d.challengeIds.length : 0
      return { title: `Pendentes destravados: ${who} (${count} ${count === 1 ? "desafio" : "desafios"})`, lines: [] }
    }
    case "manual_order":
      return {
        title: `Ordenação manual ${d.phase === "after_save" ? "depois" : "antes"} do Salvar · ${month}`,
        lines: input.reason ? [`Motivo: ${input.reason}`] : [],
      }
    case "month_saved": {
      const walkovers = Array.isArray(d.autoWalkovers) ? d.autoWalkovers.length : 0
      return {
        title: `Salvar · ${month}`,
        lines: walkovers ? [`${walkovers} ${walkovers === 1 ? "W.O. automático" : "W.O. automáticos"}`] : [],
      }
    }
    case "month_closed":
      return { title: `Fechar mês · ${month}`, lines: [] }
    case "month_restored": {
      const undone = Array.isArray(d.autoWalkoversUndone) ? d.autoWalkoversUndone.length : 0
      return {
        title: `Restaurar · ${month}`,
        lines: undone ? [`${undone} ${undone === 1 ? "W.O. automático desfeito" : "W.O. automáticos desfeitos"}`] : [],
      }
    }
    case "rounds_programmed":
      return { title: `Rodadas programadas: ${list(d.months).map(shortMonth).join(", ")}`, lines: [] }
    case "round_edited": {
      const pushed = Array.isArray(d.updatedIds) ? d.updatedIds.length - 1 : 0
      const others = Array.isArray(d.othersUpdated) ? d.othersUpdated.filter((name) => typeof name === "string") : []
      const lines: string[] = []
      if (pushed > 0) lines.push(`e ${pushed} ${pushed === 1 ? "seguinte empurrada" : "seguintes empurradas"}`)
      if (others.length) lines.push(`mesmas datas em ${others.join(", ")}`)
      return { title: `Datas da rodada editadas · ${month}`, lines }
    }
    case "round_opened":
      return { title: `Rodada de ${month} abriu`, lines: [] }
    case "round_deleted":
      return { title: `Rodada programada excluída · ${month}`, lines: [] }
    case "category_created":
      return { title: `Categoria criada: ${str(d.name) ?? input.ranking ?? "?"}`, lines: [] }
    case "category_edited":
      return {
        title: `Categoria editada: ${str(d.name) ?? input.ranking ?? "?"}`,
        lines: list(d.fields).length ? [`campos: ${fields(d.fields)}`] : [],
      }
    case "settings_changed":
      return { title: `Configurações do app alteradas (${fields(d.fields)})`, lines: [] }
  }
}

// "51 jogadores subiram 1 (19º a 69º) · 23 jogadores subiram 2 (71º a 93º)".
// Quem entrou ou saiu da lista (o alvo) não entra na conta.
export function positionsSummary(rows: PositionRow[]): string | null {
  const groups = new Map<number, number[]>()
  for (const row of rows) {
    if (row.from === null || row.to === null) continue
    const delta = row.from - row.to
    const list = groups.get(delta) ?? []
    list.push(row.from)
    groups.set(delta, list)
  }
  if (!groups.size) return null
  const parts = Array.from(groups.entries())
    .sort((a, b) => Math.min(...a[1]) - Math.min(...b[1]))
    .map(([delta, froms]) => {
      const count = froms.length
      const first = Math.min(...froms)
      const last = Math.max(...froms)
      const verb = delta > 0 ? (count === 1 ? "subiu" : "subiram") : count === 1 ? "desceu" : "desceram"
      const range = first === last ? `${first}º` : `${first}º a ${last}º`
      return `${count} ${count === 1 ? "jogador" : "jogadores"} ${verb} ${Math.abs(delta)} (${range})`
    })
  return parts.join(" · ")
}

// Resumo do cartão. Ação de uma categoria só (a da própria ação): o resumo de
// sempre. Mais de uma categoria, ou uma que não é a da ação (troca de
// categoria vista pelo colaborador da antiga): uma linha por categoria, com o
// nome dela e quem entrou.
export function positionsSummaryLines(
  rows: PositionRow[],
  opts: { mainRanking: string | null; rankingName: (rankingId: number) => string; nameOf: (userId: number) => string }
): string[] {
  const groups = new Map<number, PositionRow[]>()
  for (const row of rows) groups.set(row.rankingId, [...(groups.get(row.rankingId) ?? []), row])
  const named = Array.from(groups.entries())
    .map(([rankingId, list]) => ({ name: opts.rankingName(rankingId), list }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
  if (named.length <= 1 && (!named.length || named[0].name === opts.mainRanking)) {
    const summary = positionsSummary(rows)
    return summary ? [summary] : []
  }
  return named.flatMap(({ name, list }) => {
    const parts: string[] = []
    const moved = positionsSummary(list)
    if (moved) parts.push(moved)
    for (const row of list.filter((item) => item.from === null && item.to !== null).sort((a, b) => a.to! - b.to!)) {
      parts.push(`${opts.nameOf(row.userId)} entrou em ${row.to}º`)
    }
    return parts.length ? [`${name}: ${parts.join(" · ")}`] : []
  })
}
