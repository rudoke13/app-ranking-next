// Registro das ações da equipe nos desafios (spec 2026-12-04-historico-acoes-design.md, R1).
// O jogo do próprio admin, lançado por ele como jogador, não é ação da equipe.

export function isStaffActingForOthers(input: {
  staff: boolean
  actorId: number
  challengerId: number
  challengedId: number
}): boolean {
  return input.staff && input.actorId !== input.challengerId && input.actorId !== input.challengedId
}

export type ScoreRow = {
  challenger_games: number | null
  challenged_games: number | null
  challenger_tiebreak: number | null
  challenged_tiebreak: number | null
  challenger_walkover: boolean | null
  challenged_walkover: boolean | null
}

// Placar do ponto de vista do desafiante: "6/4", "6/7 (5/7)", "W.O. duplo".
export function scoreText(row: ScoreRow): string | null {
  if (row.challenger_walkover && row.challenged_walkover) return "W.O. duplo"
  if (row.challenger_walkover) return "W.O. do desafiante"
  if (row.challenged_walkover) return "W.O. do desafiado"
  if (row.challenger_games === null || row.challenged_games === null) return null
  const tiebreak =
    row.challenger_tiebreak !== null && row.challenged_tiebreak !== null
      ? ` (${row.challenger_tiebreak}/${row.challenged_tiebreak})`
      : ""
  return `${row.challenger_games}/${row.challenged_games}${tiebreak}`
}

export const SCORE_SELECT = {
  challenger_games: true,
  challenged_games: true,
  challenger_tiebreak: true,
  challenged_tiebreak: true,
  challenger_walkover: true,
  challenged_walkover: true,
} as const
