import assert from "node:assert/strict"
import { test } from "node:test"

import {
  availableYears,
  canViewHistory,
  chartPoints,
  classifyHistoryMonths,
  defaultYear,
  gameOutcomeFor,
  headToHead,
  headToHeadRoleLabel,
  historyMonthsFrom,
  monthPositionLabel,
  monthRange,
  summarizeYear,
  type GameRow,
  type HistoryMonthPositions,
} from "./player-history"

// Histórico do jogador (itens 2.1 e 2.2, spec 2026-12-03-historico-jogador-design.md).

test("meses do histórico: do primeiro ao último, inclusive", () => {
  assert.deepEqual(monthRange("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"])
  assert.deepEqual(monthRange("2026-03", "2026-03"), ["2026-03"])
  assert.deepEqual(monthRange("2026-04", "2026-03"), [])
})

const classify = (overrides: Partial<Parameters<typeof classifyHistoryMonths>[0]> = {}) =>
  classifyHistoryMonths({
    months: ["2025-11", "2025-12", "2026-01", "2026-02", "2026-11", "2027-02"],
    roundMonths: new Set(["2025-11", "2026-02", "2026-11", "2027-02"]),
    openMonth: "2027-02",
    starts: new Map([
      ["2025-11", 22],
      ["2026-02", 20],
      ["2026-11", 19],
      ["2027-02", 18],
    ]),
    ends: new Map([
      ["2026-02", 21],
      ["2026-11", 18],
    ]),
    nextStartOf: (month) => (month === "2025-11" ? 20 : null),
    gameMonths: new Set(["2026-11"]),
    ...overrides,
  })
const byMonth = (months: HistoryMonthPositions[]) => new Map(months.map((item) => [item.month, item]))

test("recesso: mês sem rodada da categoria", () => {
  const months = byMonth(classify())
  assert.equal(months.get("2025-12")?.kind, "recess")
  assert.equal(months.get("2026-01")?.kind, "recess")
})

test("mês fechado: posição de fim gravada ou estimada pelo início do mês seguinte", () => {
  const months = byMonth(classify())
  assert.deepEqual(months.get("2026-11"), {
    month: "2026-11",
    kind: "closed",
    startPosition: 19,
    endPosition: 18,
    endEstimated: false,
    awaitingClose: false,
  })
  assert.deepEqual(months.get("2025-11"), {
    month: "2025-11",
    kind: "closed",
    startPosition: 22,
    endPosition: 20,
    endEstimated: true,
    awaitingClose: false,
  })
})

test("mês da rodada aberta: em andamento sem foto de fim; salvo, aguardando o fechamento", () => {
  assert.deepEqual(byMonth(classify()).get("2027-02"), {
    month: "2027-02",
    kind: "in_progress",
    startPosition: 18,
    endPosition: null,
    endEstimated: false,
    awaitingClose: false,
  })
  const saved = byMonth(classify({ ends: new Map([["2027-02", 17]]) })).get("2027-02")
  assert.equal(saved?.kind, "closed")
  assert.equal(saved?.endPosition, 17)
  assert.equal(saved?.awaitingClose, true)
})

test("fora do ranking e entrada no meio do mês", () => {
  const out = byMonth(classify({ starts: new Map(), ends: new Map(), gameMonths: new Set() })).get("2026-11")
  assert.equal(out?.kind, "out")
  const entered = byMonth(classify({ starts: new Map(), ends: new Map([["2026-11", 30]]) })).get("2026-11")
  assert.equal(entered?.kind, "closed")
  assert.equal(entered?.startPosition, null)
  assert.equal(entered?.endPosition, 30)
})

const row = (overrides: Partial<GameRow> = {}): GameRow => ({
  id: 1,
  challengerId: 1,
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

test("resultado do jogo para um jogador", () => {
  // vencedor vazio (jogos de 2025): pelo placar
  assert.deepEqual(gameOutcomeFor(2, row()), {
    role: "challenged",
    opponentId: 1,
    result: "loss",
    score: "4/6",
    walkoverGiven: false,
    walkoverReceived: false,
    retired: false,
  })
  assert.equal(gameOutcomeFor(1, row()).score, "6/4")
  assert.equal(
    gameOutcomeFor(1, row({ challengerGames: 7, challengedGames: 6, challengerTiebreak: 7, challengedTiebreak: 5 })).score,
    "7/6 (7/5)"
  )
  const wo = gameOutcomeFor(1, row({ challengedWalkover: true, challengerGames: null, challengedGames: null }))
  assert.equal(wo.result, "win")
  assert.equal(wo.walkoverReceived, true)
  assert.equal(wo.score, null)
  const double = gameOutcomeFor(2, row({ challengerWalkover: true, challengedWalkover: true, challengerGames: null, challengedGames: null }))
  assert.equal(double.result, "double_wo")
  assert.equal(double.walkoverGiven, true)
  const retired = gameOutcomeFor(2, row({ winner: "challenger", challengedRetired: true }))
  assert.equal(retired.result, "loss")
  assert.equal(retired.retired, true)
  const pending = gameOutcomeFor(1, row({ status: "scheduled", challengerGames: null, challengedGames: null }))
  assert.equal(pending.result, "pending")
})

test("resumo do ano: jogos, vitórias, derrotas, W.O., desistências, melhor e pior posição", () => {
  const outcomes = [
    gameOutcomeFor(1, row()),
    gameOutcomeFor(1, row({ challengedWalkover: true, challengerGames: null, challengedGames: null })),
    gameOutcomeFor(1, row({ challengerWalkover: true, challengerGames: null, challengedGames: null })),
    gameOutcomeFor(1, row({ challengerWalkover: true, challengedWalkover: true, challengerGames: null, challengedGames: null })),
    gameOutcomeFor(1, row({ status: "scheduled", challengerGames: null, challengedGames: null })),
  ]
  const months: HistoryMonthPositions[] = [
    { month: "2026-03", kind: "closed", startPosition: 20, endPosition: 24, endEstimated: false, awaitingClose: false },
    { month: "2026-10", kind: "closed", startPosition: 17, endPosition: 15, endEstimated: false, awaitingClose: false },
    { month: "2026-11", kind: "closed", startPosition: 15, endPosition: 18, endEstimated: false, awaitingClose: false },
    { month: "2026-12", kind: "recess", startPosition: null, endPosition: null, endEstimated: false, awaitingClose: false },
  ]
  assert.deepEqual(summarizeYear(months, outcomes), {
    games: 4,
    wins: 2,
    losses: 1,
    walkovers: 2,
    retirements: 0,
    best: { position: 15, month: "2026-10" },
    worst: { position: 24, month: "2026-03" },
  })
  const empty = summarizeYear([], [])
  assert.equal(empty.best, null)
  assert.equal(empty.worst, null)
  assert.equal(summarizeYear([], [gameOutcomeFor(2, row({ winner: "challenger", challengedRetired: true }))]).retirements, 1)
})

test("gráfico: só meses com posição final, do mais velho para o mais novo", () => {
  const months: HistoryMonthPositions[] = [
    { month: "2026-11", kind: "closed", startPosition: 15, endPosition: 18, endEstimated: false, awaitingClose: false },
    { month: "2026-12", kind: "recess", startPosition: null, endPosition: null, endEstimated: false, awaitingClose: false },
    { month: "2026-10", kind: "closed", startPosition: 17, endPosition: 15, endEstimated: false, awaitingClose: false },
    { month: "2027-02", kind: "in_progress", startPosition: 18, endPosition: null, endEstimated: false, awaitingClose: false },
  ]
  assert.deepEqual(chartPoints(months), [
    { month: "2026-10", position: 15 },
    { month: "2026-11", position: 18 },
  ])
})

test("confronto direto: do ponto de vista de quem olha, W.O. duplo não conta", () => {
  const h2h = headToHead(1, [
    { ...row({ id: 1 }), month: "2026-03" },
    { ...row({ id: 2, challengerId: 2, challengedId: 1, challengerGames: 3, challengedGames: 6 }), month: "2026-06" },
    { ...row({ id: 3, challengerGames: 4, challengedGames: 6 }), month: "2026-10" },
    { ...row({ id: 4, challengerWalkover: true, challengedWalkover: true, challengerGames: null, challengedGames: null }), month: "2026-11" },
    { ...row({ id: 5, status: "scheduled", challengerGames: null, challengedGames: null }), month: "2027-02" },
  ])
  assert.equal(h2h.wins, 2)
  assert.equal(h2h.losses, 1)
  assert.deepEqual(
    h2h.items.map((item) => [item.month, item.viewerRole, item.result, item.score]),
    [
      ["2026-11", "challenger", "double_wo", null],
      ["2026-10", "challenger", "loss", "4/6"],
      ["2026-06", "challenged", "win", "6/3"],
      ["2026-03", "challenger", "win", "6/4"],
    ]
  )
})

test("anos: os que têm mês fechado; padrão, o do último mês com posição final", () => {
  const months: HistoryMonthPositions[] = [
    { month: "2025-11", kind: "closed", startPosition: 22, endPosition: 20, endEstimated: true, awaitingClose: false },
    { month: "2026-11", kind: "closed", startPosition: 19, endPosition: 18, endEstimated: false, awaitingClose: false },
    { month: "2026-12", kind: "recess", startPosition: null, endPosition: null, endEstimated: false, awaitingClose: false },
    { month: "2027-02", kind: "in_progress", startPosition: 18, endPosition: null, endEstimated: false, awaitingClose: false },
  ]
  assert.deepEqual(availableYears(months), [2026, 2025])
  assert.equal(defaultYear(months, 2026), 2026)
  assert.equal(defaultYear(months.slice(2), 2026), 2027)
  assert.equal(defaultYear([], 2026), 2026)
})

test("quem pode ver o histórico", () => {
  const base = {
    isSelf: false,
    canManage: false,
    hasHistory: true,
    targetIsMember: true,
    onlyEnrolled: false,
    viewerIsMember: false,
    rankingActive: true,
  }
  // o próprio jogador: qualquer categoria em que tem histórico, mesmo que tenha saído
  assert.equal(canViewHistory({ ...base, isSelf: true, targetIsMember: false, onlyEnrolled: true, rankingActive: false }), "ok")
  assert.equal(canViewHistory({ ...base, isSelf: true, targetIsMember: false, hasHistory: false }), "not_found")
  // outro jogador, pelo olhinho: como hoje
  assert.equal(canViewHistory(base), "ok")
  assert.equal(canViewHistory({ ...base, onlyEnrolled: true }), "forbidden")
  assert.equal(canViewHistory({ ...base, onlyEnrolled: true, viewerIsMember: true }), "ok")
  assert.equal(canViewHistory({ ...base, targetIsMember: false }), "not_found")
  assert.equal(canViewHistory({ ...base, rankingActive: false }), "not_found")
  // categoria só para inscritos: quem não é inscrito recebe 403 com ou sem o jogador lá (não revela quem está inscrito)
  assert.equal(canViewHistory({ ...base, onlyEnrolled: true, targetIsMember: false }), "forbidden")
  assert.equal(canViewHistory({ ...base, onlyEnrolled: true, viewerIsMember: true, targetIsMember: false }), "not_found")
  // admin ou colaborador da categoria
  assert.equal(canViewHistory({ ...base, canManage: true, onlyEnrolled: true, rankingActive: false }), "ok")
  assert.equal(canViewHistory({ ...base, canManage: true, targetIsMember: false }), "ok")
  assert.equal(canViewHistory({ ...base, canManage: true, targetIsMember: false, hasHistory: false }), "not_found")
})

test("textos da tela: quem desafiou no confronto (sem ele/ela) e a posição do mês", () => {
  assert.equal(headToHeadRoleLabel("challenger", "Ana Souza"), "você desafiou")
  // categorias femininas: o primeiro nome no lugar de "ele"
  assert.equal(headToHeadRoleLabel("challenged", "Ana Souza"), "Ana desafiou")
  assert.equal(headToHeadRoleLabel("challenged", "Jogador 12"), "Jogador 12 desafiou")
  assert.equal(monthPositionLabel(19, 18), "19º → 18º")
  assert.equal(monthPositionLabel(null, 30), "Entrou no ranking → 30º")
  assert.equal(monthPositionLabel(19, null), "19º → —")
})

test("meses do histórico a partir dos dados gravados (o mesmo para o Dashboard)", () => {
  const input = {
    starts: new Map([
      ["2025-11", 22],
      ["2026-02", 20],
    ]),
    ends: new Map([["2026-02", 21]]),
    gameMonths: new Set(["2026-03"]),
    roundMonths: new Set(["2025-11", "2026-02", "2026-03", "2026-05"]),
    // fora de ordem de propósito
    categoryStartMonths: ["2026-02", "2025-11"],
    openMonth: "2026-05",
    isMember: true,
  }
  const months = historyMonthsFrom(input)
  assert.deepEqual(
    months.map((item) => [item.month, item.kind, item.endPosition, item.endEstimated]),
    [
      // sem foto de fim: início do mês seguinte com foto de início
      ["2025-11", "closed", 20, true],
      ["2025-12", "recess", null, false],
      ["2026-01", "recess", null, false],
      ["2026-02", "closed", 21, false],
      // jogou e não há mês seguinte com foto de início
      ["2026-03", "closed", null, false],
      ["2026-04", "recess", null, false],
      // membro: vai até o mês da rodada aberta
      ["2026-05", "in_progress", null, false],
    ]
  )
  // quem não está mais na categoria para no último mês com dados
  assert.equal(historyMonthsFrom({ ...input, isMember: false }).at(-1)?.month, "2026-03")
  assert.deepEqual(
    historyMonthsFrom({ ...input, starts: new Map(), ends: new Map(), gameMonths: new Set(), isMember: false }),
    []
  )
})
