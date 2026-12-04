import assert from "node:assert/strict"
import { test } from "node:test"

import type { ChallengeTarget } from "./challenge-eligibility"
import {
  headToHeadByOpponent,
  leaveLists,
  nextAction,
  pickRoundGame,
  pickSuggestions,
  playerStats,
  suggestionsVisible,
  recentChart,
  recentResultsByPlayer,
  streakText,
  type NextActionInput,
  type RoundGame,
  type SuggestionInput,
} from "./dashboard-player"
import { gameOutcomeFor, type GameRow, type HistoryMonthPositions } from "./player-history"

// Dashboard do jogador (spec 2026-12-03-dashboard-jogador-design.md).

const ME = 1
const row = (overrides: Partial<GameRow> = {}): GameRow => ({
  id: 1,
  challengerId: ME,
  challengedId: 2,
  status: "completed",
  winner: null,
  challengerGames: 6,
  challengedGames: 4,
  challengerTiebreak: null,
  challengedTiebreak: null,
  challengerWalkover: false,
  challengedWalkover: false,
  challengerRetired: false,
  challengedRetired: false,
  ...overrides,
})
const win = (overrides: Partial<GameRow> = {}) => gameOutcomeFor(ME, row(overrides))
const loss = (overrides: Partial<GameRow> = {}) =>
  gameOutcomeFor(ME, row({ challengerGames: 3, challengedGames: 6, ...overrides }))
const pending = () => gameOutcomeFor(ME, row({ status: "scheduled", challengerGames: null, challengedGames: null }))
const doubleWo = () =>
  gameOutcomeFor(ME, row({ challengerWalkover: true, challengedWalkover: true, challengerGames: null, challengedGames: null }))

const game = (outcome = pending()): RoundGame => ({
  id: 9,
  opponentName: "Pedro Souza",
  opponentPosition: 14,
  opponentPhone: null,
  scheduledFor: "2027-02-05T21:00:00.000Z",
  dateToBeAgreed: false,
  isChallenger: true,
  outcome,
})
const base: NextActionInput = {
  suspended: false,
  monthSaved: false,
  roundMonth: "2027-02",
  roundGame: null,
  phase: "open",
  windows: {
    roundStart: "2027-02-01T03:00:00.000Z",
    blueStart: "2027-02-01T03:00:00.000Z",
    blueEnd: "2027-02-03T03:00:00.000Z",
    openStart: "2027-02-03T10:00:00.000Z",
    openEnd: "2027-02-10T03:00:00.000Z",
  },
  matchesDeadline: "2027-02-28T03:00:00.000Z",
  isBlue: false,
  challengeableCount: 8,
}
const kind = (overrides: Partial<NextActionInput>) => nextAction({ ...base, ...overrides }).kind

test("O que fazer agora: o primeiro estado que valer, na ordem do spec", () => {
  // licença vence tudo; mês salvo vence o jogo
  assert.equal(kind({ suspended: true, monthSaved: true, roundGame: game() }), "suspended")
  assert.deepEqual(nextAction({ ...base, monthSaved: true, roundGame: game() }), { kind: "saved", month: "2027-02" })
  // jogo da rodada com resultado vence a janela
  const done = nextAction({ ...base, roundGame: game(win()) })
  assert.equal(done.kind, "game_done")
  // jogo pendente, como desafiante ou desafiado
  assert.equal(kind({ roundGame: game() }), "game_pending")
  assert.equal(kind({ roundGame: { ...game(), isChallenger: false } }), "game_pending")
  // antes da rodada abrir: a data em que abre
  assert.deepEqual(nextAction({ ...base, phase: "before" }), {
    kind: "before_round",
    month: "2027-02",
    opensAt: "2027-02-01T03:00:00.000Z",
    blueUntil: "2027-02-03T03:00:00.000Z",
    openFrom: "2027-02-03T10:00:00.000Z",
  })
  assert.equal(kind({ phase: "waiting_blue" }), "before_round")
  // janela do ponto azul
  assert.deepEqual(nextAction({ ...base, phase: "blue", isBlue: true }), {
    kind: "blue_self",
    until: "2027-02-03T03:00:00.000Z",
  })
  assert.deepEqual(nextAction({ ...base, phase: "blue" }), {
    kind: "blue_other",
    until: "2027-02-03T03:00:00.000Z",
    openFrom: "2027-02-03T10:00:00.000Z",
  })
  assert.deepEqual(nextAction({ ...base, phase: "waiting_open" }), {
    kind: "waiting_open",
    openFrom: "2027-02-03T10:00:00.000Z",
  })
  // desafios livres
  assert.deepEqual(nextAction(base), { kind: "open", count: 8, until: "2027-02-10T03:00:00.000Z" })
  assert.equal(kind({ challengeableCount: 0 }), "closed")
  assert.equal(kind({ phase: "after_open" }), "closed")
  assert.equal(kind({ phase: "closed" }), "closed")
  // sem janela nenhuma
  assert.equal(kind({ phase: null, windows: null }), "no_round")
})

test("estatísticas: ano, total, papel, W.O., desistências e percentual", () => {
  const games = [
    ...Array.from({ length: 7 }, () => ({ month: "2026-10", outcome: win() })),
    ...Array.from({ length: 4 }, () => ({
      month: "2026-09",
      outcome: loss({ challengerId: 2, challengedId: ME, challengerGames: 6, challengedGames: 3 }),
    })),
    ...Array.from({ length: 8 }, () => ({ month: "2025-11", outcome: win() })),
    ...Array.from({ length: 6 }, () => ({ month: "2025-10", outcome: loss() })),
  ]
  const stats = playerStats(games, 2026)
  assert.deepEqual(stats.year, { wins: 7, losses: 4, percent: 64 })
  assert.deepEqual(stats.total, { wins: 15, losses: 10, percent: 60 })
  assert.deepEqual(stats.asChallenger, { wins: 7, losses: 0 })
  assert.deepEqual(stats.asChallenged, { wins: 0, losses: 4 })

  const empty = playerStats([], 2026)
  assert.deepEqual(empty.year, { wins: 0, losses: 0, percent: null })
  assert.equal(empty.streak, null)

  const misc = playerStats(
    [
      { month: "2026-11", outcome: doubleWo() },
      { month: "2026-10", outcome: loss({ challengerWalkover: true, challengerGames: null, challengedGames: null }) },
      { month: "2026-09", outcome: win({ challengedWalkover: true, challengerGames: null, challengedGames: null }) },
      { month: "2026-08", outcome: loss({ winner: "challenged", challengerRetired: true }) },
      { month: "2025-08", outcome: loss({ challengerWalkover: true, challengerGames: null, challengedGames: null }) },
    ],
    2026
  )
  // W.O. dado inclui o duplo; só o ano de hoje
  assert.equal(misc.walkoversGiven, 2)
  assert.equal(misc.walkoversReceived, 1)
  assert.equal(misc.retirements, 1)
  // W.O. duplo fora de vitória e derrota
  assert.deepEqual(misc.year, { wins: 1, losses: 2, percent: 33 })
})

test("sequência: do mais recente; W.O. duplo interrompe; pendente não conta", () => {
  const seq = (outcomes: ReturnType<typeof win>[]) =>
    playerStats(outcomes.map((outcome) => ({ month: "2026-11", outcome })), 2026).streak
  assert.deepEqual(seq([win(), win(), loss()]), { kind: "win", count: 2 })
  assert.deepEqual(seq([loss()]), { kind: "loss", count: 1 })
  assert.deepEqual(seq([win(), doubleWo(), win()]), { kind: "win", count: 1 })
  assert.equal(seq([doubleWo(), win()]), null)
  assert.deepEqual(seq([pending(), loss(), loss(), loss(), win()]), { kind: "loss", count: 3 })
  assert.equal(streakText({ kind: "win", count: 2 }), "2 vitórias seguidas")
  assert.equal(streakText({ kind: "win", count: 1 }), "1 vitória")
  assert.equal(streakText({ kind: "loss", count: 3 }), "3 derrotas seguidas")
  assert.equal(streakText({ kind: "loss", count: 1 }), "1 derrota")
  assert.equal(streakText(null), null)
})

const target = (position: number): ChallengeTarget => ({
  userId: position,
  position,
  isBluePoint: false,
  isSuspended: false,
  hasChallenge: false,
})
const candidate = (
  position: number,
  h2h: { wins?: number; losses?: number; lastResults?: Array<"win" | "loss"> } = {},
  recent: Array<"win" | "loss"> = []
): SuggestionInput => ({
  target: target(position),
  name: `J${position}`,
  headToHead: { wins: h2h.wins ?? 0, losses: h2h.losses ?? 0, lastResults: h2h.lastResults ?? [] },
  recent,
})
const pick = (
  candidates: SuggestionInput[],
  extra: { viewerPosition?: number; isAccess?: boolean; lastPosition?: number } = {}
) =>
  pickSuggestions({
    viewerPosition: extra.viewerPosition ?? 18,
    isAccess: extra.isAccess ?? false,
    lastPosition: extra.lastPosition ?? 50,
    candidates,
  })

test("sugestões: confronto a favor, má fase, maior ganho com retrospecto equilibrado", () => {
  const result = pick([
    candidate(8), // 10 acima, sem confronto
    candidate(12, { wins: 2, losses: 0, lastResults: ["win", "win"] }),
    candidate(15, {}, ["loss", "loss", "loss"]),
    candidate(10, { wins: 0, losses: 1, lastResults: ["loss"] }, ["win", "win", "loss"]),
    candidate(14, { wins: 2, losses: 1, lastResults: ["win", "loss", "win"] }),
    candidate(16, {}, ["win", "loss", "loss"]),
  ])
  assert.deepEqual(
    result.map((item) => [item.target.position, item.reason]),
    [
      // critério 1, maior ganho primeiro
      [12, "Você venceu os 2 últimos confrontos"],
      [14, "Você venceu 2 de 3 confrontos"],
      // critério 2
      [15, "Perdeu os últimos 3 jogos"],
      // os outros por posição, sem motivo
      [8, null],
      [10, null],
      [16, null],
    ]
  )
  assert.equal(result[0].distance, 6)
  assert.equal(result[0].riskText, "Se perder, você cai até 24º")
})

test("sugestões: textos da má fase e do critério 3; acesso vai para o último lugar", () => {
  const result = pick([
    candidate(16, {}, ["win", "loss", "loss"]),
    candidate(17, {}, ["loss", "loss", "win"]),
    candidate(9, { wins: 1, losses: 1, lastResults: ["win", "loss"] }),
    candidate(11),
    candidate(10, { wins: 0, losses: 2, lastResults: ["loss", "loss"] }),
  ])
  assert.deepEqual(
    result.map((item) => [item.target.position, item.reason]),
    [
      [16, "Perdeu 2 dos últimos 3 jogos"],
      [17, "Perdeu os últimos 2 jogos"],
      // confronto empatado: entra no critério 3 (maior ganho); o 10º tem confronto contra
      [9, "Maior ganho de posições com retrospecto equilibrado"],
      [10, null],
      [11, null],
    ]
  )
  const access = pick([candidate(30), candidate(31)], { viewerPosition: 45, isAccess: true })
  assert.equal(access[0].riskText, "Se perder, você vai para o último lugar")
  assert.equal(access[0].distance, 15)
})

test("sugestões: no máximo 3 com motivo; um motivo por jogador; 1 de 1 confronto no singular", () => {
  const result = pick([
    candidate(9, { wins: 1, losses: 0, lastResults: ["win"] }, ["loss", "loss", "loss"]),
    candidate(10, { wins: 3, losses: 0, lastResults: ["win", "win", "win"] }),
    candidate(11, {}, ["loss", "loss"]),
    candidate(12, {}, ["loss", "loss", "win"]),
  ])
  assert.deepEqual(
    result.map((item) => [item.target.position, item.reason]),
    [
      [9, "Você venceu 1 de 1 confronto"],
      [10, "Você venceu os 3 últimos confrontos"],
      [11, "Perdeu os últimos 2 jogos"],
      [12, null],
    ]
  )
})

const closed = (month: string, endPosition: number | null): HistoryMonthPositions => ({
  month,
  kind: endPosition === null ? "recess" : "closed",
  startPosition: null,
  endPosition,
  endEstimated: false,
  awaitingClose: false,
})

test("mini-gráfico: as 6 últimas posições finais, pula recesso e o mês da rodada aberta", () => {
  const months = [
    closed("2026-03", 30),
    closed("2026-04", 28),
    closed("2026-05", null),
    closed("2026-06", 25),
    closed("2026-07", 24),
    closed("2026-08", 22),
    closed("2026-09", 21),
    closed("2026-10", 20),
    // salvo e ainda aberto: fica de fora, como no histórico
    { ...closed("2026-11", 19), awaitingClose: true },
  ]
  assert.deepEqual(
    recentChart(months, "2026-11").map((point) => [point.month, point.position]),
    [
      ["2026-04", 28],
      ["2026-06", 25],
      ["2026-07", 24],
      ["2026-08", 22],
      ["2026-09", 21],
      ["2026-10", 20],
    ]
  )
  assert.deepEqual(recentChart([closed("2026-10", 20)], null), [{ month: "2026-10", position: 20 }])
})

const gameIn = (id: number, month: string, overrides: Partial<GameRow>) => ({ ...row({ id, ...overrides }), month })

test("confronto direto com cada candidato: do meu ponto de vista, do mais novo ao mais velho", () => {
  const rows = [
    gameIn(1, "2026-03", { challengerId: ME, challengedId: 12 }),
    gameIn(5, "2026-09", { challengerId: 12, challengedId: ME, challengerGames: 6, challengedGames: 2 }),
    gameIn(3, "2026-06", { challengerId: ME, challengedId: 12 }),
    gameIn(4, "2026-07", { challengerId: ME, challengedId: 15, challengerWalkover: true, challengedWalkover: true, challengerGames: null, challengedGames: null }),
    gameIn(6, "2026-10", { challengerId: ME, challengedId: 15, status: "scheduled", challengerGames: null, challengedGames: null }),
  ]
  const byOpponent = headToHeadByOpponent(ME, rows)
  assert.deepEqual(byOpponent.get(12), { wins: 2, losses: 1, lastResults: ["loss", "win", "win"] })
  // W.O. duplo e jogo sem resultado não contam
  assert.deepEqual(byOpponent.get(15), { wins: 0, losses: 0, lastResults: [] })
  assert.equal(byOpponent.get(99), undefined)
})

test("últimos resultados de cada jogador: qualquer adversário, até 3, sem W.O. duplo", () => {
  const rows = [
    gameIn(1, "2026-06", { challengerId: 12, challengedId: 40 }),
    gameIn(2, "2026-07", { challengerId: 30, challengedId: 12, challengerGames: 6, challengedGames: 1 }),
    gameIn(3, "2026-08", { challengerId: 12, challengedId: 41, challengerWalkover: true, challengedWalkover: true, challengerGames: null, challengedGames: null }),
    gameIn(4, "2026-09", { challengerId: 12, challengedId: 42, challengerGames: 2, challengedGames: 6 }),
    gameIn(5, "2026-10", { challengerId: 43, challengedId: 12, challengerGames: 3, challengedGames: 6 }),
    gameIn(6, "2026-11", { challengerId: 12, challengedId: 44, status: "scheduled", challengerGames: null, challengedGames: null }),
  ]
  const recent = recentResultsByPlayer([12, 15], rows)
  assert.deepEqual(recent.get(12), ["win", "loss", "loss"])
  assert.deepEqual(recent.get(15), [])
})

test("jogo da rodada: o pendente primeiro; senão o mais recente", () => {
  const done = { id: 1, outcome: win() }
  const open = { id: 2, outcome: pending() }
  assert.equal(pickRoundGame([done, open])?.id, 2)
  assert.equal(pickRoundGame([done])?.id, 1)
  assert.equal(pickRoundGame([]), null)
})

test("risco: não passa do último lugar da lista", () => {
  // 38º numa lista de 40, desafiando o 30º: 38 + 8 passaria do fim da lista
  assert.equal(pick([candidate(30)], { viewerPosition: 38, lastPosition: 40 })[0].riskText, "Se perder, você cai até 40º")
  // já é o último: continua lá
  assert.equal(pick([candidate(30)], { viewerPosition: 40, lastPosition: 40 })[0].riskText, "Se perder, você continua em 40º")
  assert.equal(pick([candidate(12)], { viewerPosition: 18, lastPosition: 40 })[0].riskText, "Se perder, você cai até 24º")
})

test("licença e inativos: só suspensos; licença tem posição de licença; ordem da licença, depois da posição", () => {
  const member = (
    userId: number,
    overrides: Partial<{ isSuspended: boolean; licensePosition: number | null; position: number | null }> = {}
  ) => ({ userId, isSuspended: true, licensePosition: null as number | null, position: userId as number | null, ...overrides })
  const result = leaveLists([
    member(1, { isSuspended: false, licensePosition: 3 }),
    member(2, { licensePosition: 2, position: 9 }),
    member(3, { licensePosition: 1, position: 12 }),
    member(4, { position: 7 }),
    member(5, { position: 5 }),
    member(6, { licensePosition: 2, position: 4 }),
    member(7, { position: null }),
  ])
  assert.deepEqual(
    result.onLeave.map((item) => item.userId),
    [3, 6, 2]
  )
  assert.deepEqual(
    result.inactive.map((item) => item.userId),
    [5, 4, 7]
  )
})

test("sugestões: quem está abaixo (dois de acesso no mesmo mês) nunca é marcado", () => {
  const result = pick([candidate(46), candidate(44), candidate(30, { wins: 0, losses: 1, lastResults: ["loss"] })], {
    viewerPosition: 45,
    isAccess: true,
  })
  const below = result.find((item) => item.target.position === 46)
  assert.equal(below?.distance, -1)
  assert.equal(below?.reason, null)
  // o "maior ganho" é de quem está acima
  assert.deepEqual(
    result.filter((item) => item.reason).map((item) => item.target.position),
    [44]
  )
})

test("sugestões só aparecem quando o O que fazer agora não diz licença, mês salvo ou jogo", () => {
  const visible = (overrides: Partial<NextActionInput>, count: number) =>
    suggestionsVisible(nextAction({ ...base, ...overrides, challengeableCount: count }), count)
  assert.equal(visible({}, 8), true)
  assert.equal(visible({}, 0), false)
  assert.equal(visible({ phase: "blue", isBlue: true }, 2), true)
  // admin com categoria: o mês salvo não trava o botão dele, mas o cartão diz "salvo"
  assert.equal(visible({ monthSaved: true }, 8), false)
  assert.equal(visible({ suspended: true }, 8), false)
  assert.equal(visible({ roundGame: game() }, 8), false)
  assert.equal(visible({ roundGame: game(win()) }, 8), false)
})

// Rodadas independentes (spec 2026-12-04, R9 e R11): sem rodada aberta o cartão
// mostra a próxima; o nome da rodada vai junto onde aparecia só o mês.
test("O que fazer agora: próxima rodada e nome da rodada", () => {
  const next = { label: "1ª rodada de 2027 · fevereiro", opensAt: "2027-01-28T10:00:00.000Z" }
  assert.deepEqual(nextAction({ ...base, phase: null, windows: null, nextRound: next }), { kind: "no_round", next })
  assert.deepEqual(nextAction({ ...base, phase: null, windows: null, nextRound: null }), { kind: "no_round", next: null })
  assert.deepEqual(nextAction({ ...base, monthSaved: true, roundLabel: "1ª rodada de 2027 · fevereiro" }), {
    kind: "saved",
    month: "2027-02",
    label: "1ª rodada de 2027 · fevereiro",
  })
  const before = nextAction({ ...base, phase: "waiting_blue", roundLabel: "1ª rodada de 2027 · fevereiro" })
  assert.equal(before.kind === "before_round" ? before.label : null, "1ª rodada de 2027 · fevereiro")
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, Telas): o
// "O que fazer agora" do jogador em licença leva o que a tela precisa.
test("O que fazer agora: licença com a posição de onde saiu, a volta marcada e a próxima rodada", () => {
  const nextRound = { label: "1ª rodada de 2027 · fevereiro", opensAt: "2027-02-01T10:00:00.000Z" }
  assert.deepEqual(
    nextAction({
      ...base,
      suspended: true,
      licenseReturn: { licensePosition: 12, mode: null, roundOpen: false, activeCount: 20 },
      nextRound,
    }),
    { kind: "suspended", licensePosition: 12, returnPosition: 13, returnMode: null, roundOpen: false, nextRound }
  )
  assert.deepEqual(
    nextAction({ ...base, suspended: true, licenseReturn: { licensePosition: 12, mode: "challenge", roundOpen: true, activeCount: 20 } }),
    { kind: "suspended", licensePosition: 12, returnPosition: 13, returnMode: "challenge", roundOpen: true, nextRound: null }
  )
  // inativo antigo, sem posição de licença
  assert.deepEqual(nextAction({ ...base, suspended: true }), {
    kind: "suspended",
    licensePosition: null,
    returnPosition: null,
    returnMode: null,
    roundOpen: false,
    nextRound: null,
  })
})

// Revisão final: a lista encolheu (saiu do último lugar, 30º de 30; hoje há 29).
// A volta entra no fim da lista, como na abertura (R4).
test("O que fazer agora: a volta entra no máximo no fim da lista de hoje", () => {
  const at = (licensePosition: number, activeCount: number) => {
    const action = nextAction({ ...base, suspended: true, licenseReturn: { licensePosition, mode: null, roundOpen: false, activeCount } })
    return action.kind === "suspended" ? action.returnPosition : undefined
  }
  assert.equal(at(30, 29), 30)
  assert.equal(at(30, 20), 21)
  assert.equal(at(3, 0), 1)
  assert.equal(at(12, 29), 13)
})
