import assert from "node:assert/strict"
import { test } from "node:test"

import type { PlayerStats, RoundGame, Suggestion } from "@/lib/domain/dashboard-player"
import type { GameOutcome } from "@/lib/domain/player-history"
import {
  resultOpensText,
  gameResultSentence,
  lastResultLine,
  licenseReturnOptions,
  licenseReturnWhenText,
  nextActionText,
  otherGameText,
  shortDate,
  shortDateTime,
  situationText,
  statsLines,
  suggestionLines,
  suggestionsHeader,
  textParts,
} from "./dashboard-player-text"

// Textos do Dashboard do jogador (spec 2026-12-03-dashboard-jogador-design.md).

const NOW = new Date("2026-12-03T15:00:00.000Z")

const outcome = (overrides: Partial<GameOutcome> = {}): GameOutcome => ({
  role: "challenger",
  opponentId: 2,
  result: "win",
  score: "6/4",
  walkoverGiven: false,
  walkoverReceived: false,
  retired: false,
  ...overrides,
})

test("datas: dia e mês, com ano só quando não é o ano de hoje (horário de Brasília)", () => {
  assert.equal(shortDate("2026-12-23T23:05:00.000Z", NOW), "23/12")
  assert.equal(shortDate("2027-02-28T03:00:00.000Z", NOW), "28/02/2027")
  assert.equal(shortDateTime("2026-12-04T23:05:00.000Z", NOW), "04/12 às 20:05")
  assert.equal(shortDateTime("2027-02-05T21:00:00.000Z", NOW), "05/02/2027 às 18:00")
  // virada do ano em Brasília: 01/01 00:30 UTC ainda é 31/12
  assert.equal(shortDate("2027-01-01T00:30:00.000Z", NOW), "31/12")
})

test("resultado de um jogo numa frase", () => {
  assert.equal(gameResultSentence(outcome(), "Fabio Melo"), "Vitória 6/4 contra Fabio Melo")
  assert.equal(gameResultSentence(outcome({ result: "loss", score: "3/6" }), "Ana Costa"), "Derrota 3/6 contra Ana Costa")
  assert.equal(
    gameResultSentence(outcome({ score: null, walkoverReceived: true }), "Ana Costa"),
    "Vitória por W.O. contra Ana Costa"
  )
  assert.equal(
    gameResultSentence(outcome({ result: "loss", score: null, walkoverGiven: true }), "Ana Costa"),
    "Derrota por W.O. contra Ana Costa"
  )
  assert.equal(
    gameResultSentence(outcome({ result: "double_wo", score: null, walkoverGiven: true }), "Ana Costa"),
    "W.O. duplo contra Ana Costa"
  )
  assert.equal(
    gameResultSentence(outcome({ result: "loss", score: "2/3", retired: true }), "Ana Costa"),
    "Derrota 2/3 (desistência) contra Ana Costa"
  )
  assert.equal(
    gameResultSentence(outcome({ result: "loss", score: null, retired: true }), "Ana Costa"),
    "Derrota por desistência contra Ana Costa"
  )
})

const roundGame = (overrides: Partial<RoundGame> = {}): RoundGame => ({
  id: 30,
  opponentName: "Pedro Souza",
  opponentPosition: 14,
  opponentPhone: null,
  scheduledFor: "2026-12-05T21:00:00.000Z",
  dateToBeAgreed: false,
  isChallenger: true,
  outcome: outcome({ result: "pending", score: null }),
  ...overrides,
})

test("O que fazer agora: um texto por estado", () => {
  const text = (action: Parameters<typeof nextActionText>[0]) => nextActionText(action, NOW)
  assert.deepEqual(
    text({ kind: "suspended", licensePosition: null, returnPosition: null, returnMode: null, roundOpen: false, nextRound: null }),
    { text: "Você está em licença neste ranking.", detail: null }
  )
  assert.deepEqual(text({ kind: "saved", month: "2026-12" }), {
    text: "Ranking de dezembro/2026 salvo. Aguardando o fechamento.",
    detail: null,
  })
  assert.deepEqual(
    text({ kind: "game_done", game: roundGame({ outcome: outcome({ score: "6/3" }) }), matchesDeadline: "2026-12-23T23:05:00.000Z" }),
    {
      text: "Vitória 6/3 contra Pedro Souza. O ranking do mês sai depois do prazo dos jogos (23/12).",
      detail: null,
    }
  )
  assert.deepEqual(text({ kind: "game_pending", game: roundGame(), matchesDeadline: "2026-12-23T23:05:00.000Z" }), {
    text: "Desafio marcado com Pedro Souza (14º)",
    detail: "Jogo: 05/12 às 18:00 · prazo dos jogos: 23/12",
  })
  assert.deepEqual(
    text({ kind: "game_pending", game: roundGame({ dateToBeAgreed: true, opponentPosition: null }), matchesDeadline: null }),
    { text: "Desafio marcado com Pedro Souza", detail: "Jogo: A combinar" }
  )
  assert.deepEqual(
    text({
      kind: "before_round",
      month: "2027-03",
      opensAt: "2027-03-01T03:00:00.000Z",
      blueUntil: "2027-03-03T02:59:00.000Z",
      openFrom: "2027-03-03T03:00:00.000Z",
    }),
    {
      text: "Rodada de março/2027 abre em 01/03/2027. Ponto azul até 02/03/2027 às 23:59; desafios livres a partir de 03/03/2027 às 00:00.",
      detail: null,
    }
  )
  assert.equal(
    text({ kind: "blue_self", until: "2026-12-04T23:05:00.000Z" }).text,
    "Você é ponto azul: pode desafiar até 04/12 às 20:05."
  )
  assert.equal(
    text({ kind: "blue_other", until: "2026-12-02T23:05:00.000Z", openFrom: "2026-12-02T23:05:00.000Z" }).text,
    "Janela do ponto azul até 02/12 às 20:05. Desafios livres a partir de 02/12 às 20:05."
  )
  assert.equal(
    text({ kind: "waiting_open", openFrom: "2026-12-04T13:00:00.000Z" }).text,
    "Desafios livres a partir de 04/12 às 10:00."
  )
  assert.equal(
    text({ kind: "open", count: 8, until: "2026-12-04T23:05:00.000Z" }).text,
    "Você pode desafiar 8 jogadores até 04/12 às 20:05."
  )
  assert.equal(text({ kind: "open", count: 1, until: null }).text, "Você pode desafiar 1 jogador.")
  assert.equal(text({ kind: "closed" }).text, "Você não tem jogo nesta rodada.")
  assert.equal(text({ kind: "no_round" }).text, "Sem rodada aberta.")
})

const stats = (overrides: Partial<PlayerStats> = {}): PlayerStats => ({
  year: { wins: 7, losses: 4, percent: 64 },
  total: { wins: 15, losses: 10, percent: 60 },
  asChallenger: { wins: 4, losses: 3 },
  asChallenged: { wins: 3, losses: 1 },
  walkoversGiven: 1,
  walkoversReceived: 2,
  retirements: 0,
  streak: { kind: "win", count: 2 },
  ...overrides,
})

test("estatísticas: linhas do cartão, singular e sem jogos", () => {
  assert.deepEqual(statsLines(stats(), 2026), {
    year: "2026: 7 vitórias, 4 derrotas (64%) · Total: 15V 10D (60%)",
    byRole: "Como desafiante 4V 3D · Como desafiado 3V 1D",
    walkovers: "W.O.: deu 1, recebeu 2 · Desistências: 0",
    streak: "Sequência: 2 vitórias seguidas",
  })
  const empty = statsLines(
    stats({
      year: { wins: 0, losses: 0, percent: null },
      total: { wins: 1, losses: 1, percent: 50 },
      streak: null,
    }),
    2026
  )
  assert.equal(empty.year, "2026: 0 vitórias, 0 derrotas (—) · Total: 1V 1D (50%)")
  assert.equal(empty.streak, null)
  assert.equal(
    statsLines(stats({ year: { wins: 1, losses: 1, percent: 50 } }), 2026).year,
    "2026: 1 vitória, 1 derrota (50%) · Total: 15V 10D (60%)"
  )
})

const suggestion = (overrides: Partial<Suggestion> = {}): Suggestion => ({
  target: { userId: 12, position: 12, isBluePoint: false, isSuspended: false, hasChallenge: false },
  name: "Carlos Souza",
  headToHead: { wins: 2, losses: 0, lastResults: ["win", "win"] },
  recent: ["loss", "win", "loss"],
  distance: 6,
  reason: "Você venceu os 2 últimos confrontos",
  riskText: "Se perder, você cai até 24º",
  ...overrides,
})

test("sugestões: cabeçalho e linhas de cada jogador", () => {
  assert.equal(suggestionsHeader(8), "Você pode desafiar 8 jogadores. É sugestão, não previsão.")
  assert.equal(suggestionsHeader(1), "Você pode desafiar 1 jogador. É sugestão, não previsão.")
  assert.deepEqual(suggestionLines(suggestion()), {
    title: "12º Carlos Souza · 6 acima",
    reason: "Você venceu os 2 últimos confrontos",
    record: "Confronto 2V 0D · Últimos jogos: D V D",
    risk: "Se perder, você cai até 24º",
  })
  assert.equal(
    suggestionLines(
      suggestion({ headToHead: { wins: 0, losses: 0, lastResults: [] }, recent: [], distance: 1, reason: null })
    ).record,
    "Confronto: nenhum · Últimos jogos: nenhum"
  )
})

test("situação em uma linha, como no histórico", () => {
  const base = {
    position: 18,
    bluePoint: false,
    consecutive: 0,
    consecutiveTrigger: 2,
    yearCount: null,
    yearTrigger: 3,
    yearRuleStart: "2027-01",
  }
  assert.equal(situationText(base), "Ponto azul: não · W.O.: 0/2 seguidos · 0/3 no ano (vale a partir de 2027)")
  assert.equal(
    situationText({ ...base, bluePoint: true, consecutive: 1, yearCount: 2 }),
    "Ponto azul: sim · W.O.: 1/2 seguidos · 2/3 no ano"
  )
})

test("últimos resultados: mês curto (com ano se não for o de hoje) e a frase do jogo", () => {
  assert.equal(
    lastResultLine({ month: "2026-11", outcome: outcome(), opponentName: "João Lima" }, NOW),
    "nov · Vitória 6/4 contra João Lima"
  )
  assert.equal(
    lastResultLine(
      { month: "2025-09", outcome: outcome({ score: null, walkoverReceived: true }), opponentName: "Ana Costa" },
      NOW
    ),
    "set/2025 · Vitória por W.O. contra Ana Costa"
  )
})

test("linhas com \" · \" quebram só entre as partes", () => {
  assert.deepEqual(textParts("Como desafiante 4V 3D · Como desafiado 3V 1D"), [
    "Como desafiante 4V 3D",
    "Como desafiado 3V 1D",
  ])
  assert.deepEqual(textParts("Sem separador"), ["Sem separador"])
})

test("sugestão de quem está abaixo diz \"abaixo\"", () => {
  assert.equal(
    suggestionLines(suggestion({ target: { ...suggestion().target, position: 46 }, distance: -1, reason: null })).title,
    "46º Carlos Souza · 1 abaixo"
  )
})

test("desafio pendente em outra categoria: categoria, adversário e data do jogo", () => {
  assert.deepEqual(otherGameText({ rankingName: "Master 45+", game: roundGame() }, NOW), {
    text: "Master 45+: desafio marcado com Pedro Souza (14º)",
    detail: "Jogo: 05/12 às 18:00",
  })
  assert.deepEqual(
    otherGameText({ rankingName: "Master 45+", game: roundGame({ dateToBeAgreed: true, opponentPosition: null }) }, NOW),
    { text: "Master 45+: desafio marcado com Pedro Souza", detail: "Jogo: A combinar" }
  )
})

// Rodadas independentes (spec 2026-12-04, R9 e R11).
test("Início: sem rodada aberta mostra a próxima; nome da rodada", () => {
  assert.deepEqual(
    nextActionText(
      { kind: "no_round", next: { label: "1ª rodada de 2027 · fevereiro", opensAt: "2027-01-28T10:00:00.000Z" } },
      NOW
    ),
    { text: "Sem rodada aberta.", detail: "Próxima: 1ª rodada de 2027 · fevereiro, abre em 28/01 às 07:00" }
  )
  assert.deepEqual(nextActionText({ kind: "no_round", next: null }, NOW), {
    text: "Sem rodada aberta.",
    detail: "Nenhuma rodada programada.",
  })
  assert.equal(
    nextActionText({ kind: "saved", month: "2027-02", label: "1ª rodada de 2027 · fevereiro" }, NOW).text,
    "Ranking da 1ª rodada de 2027 · fevereiro salvo. Aguardando o fechamento."
  )
  assert.equal(
    nextActionText(
      {
        kind: "before_round",
        month: "2027-02",
        label: "1ª rodada de 2027 · fevereiro",
        opensAt: "2027-02-01T10:00:00.000Z",
        blueUntil: "2027-02-02T02:59:00.000Z",
        openFrom: "2027-02-02T10:00:00.000Z",
      },
      NOW
    ).text,
    // Data de outro ano sai com o ano, como nos outros textos.
    "1ª rodada de 2027 · fevereiro abre em 01/02/2027. Ponto azul até 01/02/2027 às 23:59; desafios livres a partir de 02/02/2027 às 07:00."
  )
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, Telas).
const JAN = new Date("2027-01-10T15:00:00.000Z")
const february = { label: "1ª rodada de 2027 · fevereiro", opensAt: "2027-02-01T10:00:00.000Z" }
const onLeave = (overrides: Partial<Extract<Parameters<typeof nextActionText>[0], { kind: "suspended" }>> = {}) => ({
  kind: "suspended" as const,
  licensePosition: 12,
  returnPosition: 13,
  returnMode: null,
  roundOpen: false,
  nextRound: february,
  ...overrides,
})

test("licença: de onde saiu e a volta marcada", () => {
  assert.deepEqual(nextActionText(onLeave(), JAN), {
    text: "Você está em licença neste ranking (saiu em 12º).",
    detail: null,
  })
  assert.deepEqual(nextActionText(onLeave({ returnMode: "challenge" }), JAN), {
    text: "Volta marcada: você entra em 13º quando a rodada abrir (01/02), com desafio contra quem estiver em 12º.",
    detail: null,
  })
  assert.deepEqual(nextActionText(onLeave({ returnMode: "below" }), JAN), {
    text: "Volta marcada: você entra em 13º quando a rodada abrir (01/02).",
    detail: null,
  })
  // rodada aberta, ou nenhuma programada: vale na próxima abertura
  assert.equal(
    nextActionText(onLeave({ returnMode: "below", roundOpen: true, nextRound: null }), JAN).text,
    "Volta marcada: você entra em 13º quando a próxima rodada abrir."
  )
  assert.equal(
    nextActionText(onLeave({ returnMode: "challenge", nextRound: null }), JAN).text,
    "Volta marcada: você entra em 13º quando a próxima rodada abrir, com desafio contra quem estiver em 12º."
  )
  // data de abrir já passou (esperando a anterior fechar): sem data
  assert.equal(
    nextActionText(onLeave({ returnMode: "below" }), new Date("2027-02-02T00:00:00.000Z")).text,
    "Volta marcada: você entra em 13º quando a rodada abrir."
  )
})

// Revisão final: saiu do último lugar (30º de 30) e hoje a lista tem 29. A
// volta entra em 30º e o desafio é contra o 29º; os números seguem a lista.
test("licença: no fim da lista, os números seguem a lista de hoje", () => {
  const atEnd = onLeave({ licensePosition: 30, returnPosition: 30, returnMode: "challenge" })
  assert.equal(
    nextActionText(atEnd, JAN).text,
    "Volta marcada: você entra em 30º quando a rodada abrir (01/02), com desafio contra quem estiver em 29º."
  )
  assert.deepEqual(licenseReturnOptions(atEnd), [
    { value: "below", title: "Voltar em 30º (fim da lista)", detail: null },
    { value: "challenge", title: "Desafiar quem estiver em 29º na abertura", detail: "Ganhou: fica em 29º. Perdeu: fica em 30º." },
  ])
  assert.deepEqual(licenseReturnOptions(onLeave()), [
    { value: "below", title: "Voltar em 13º (1 abaixo de onde saiu)", detail: null },
    { value: "challenge", title: "Desafiar quem estiver em 12º na abertura", detail: "Ganhou: fica em 12º. Perdeu: fica em 13º." },
  ])
  // lista vazia: entra em 1º, sem ninguém para desafiar
  assert.deepEqual(licenseReturnOptions(onLeave({ licensePosition: 3, returnPosition: 1 })), [
    { value: "below", title: "Voltar em 1º (fim da lista)", detail: null },
  ])
})

test("licença: a partir de quando vale a volta", () => {
  assert.equal(licenseReturnWhenText(onLeave(), JAN), "Vale a partir da 1ª rodada de 2027 · fevereiro (abre em 01/02).")
  assert.equal(
    licenseReturnWhenText(onLeave({ roundOpen: true, nextRound: null }), JAN),
    "Vale a partir da próxima rodada, depois desta."
  )
  assert.equal(
    licenseReturnWhenText(onLeave({ nextRound: null }), JAN),
    "Vale a partir da próxima rodada (ainda sem data)."
  )
  assert.equal(
    licenseReturnWhenText(onLeave(), new Date("2027-02-02T00:00:00.000Z")),
    "Vale a partir da 1ª rodada de 2027 · fevereiro (abre em breve)."
  )
})

test("O que fazer agora: jogo de volta da licença", () => {
  assert.deepEqual(
    nextActionText(
      {
        kind: "game_pending",
        game: roundGame({ dateToBeAgreed: true, opponentPosition: 12, licenseReturn: true }),
        matchesDeadline: "2026-12-28T23:05:00.000Z",
      },
      NOW
    ),
    { text: "Desafio de volta com Pedro Souza (12º)", detail: "Jogo: A combinar · prazo dos jogos: 28/12" }
  )
})

// B5 (spec 2026-12-04-blocos-6-7): nos 5 primeiros minutos do jogo, o Início
// diz quando o resultado libera (horário de Brasília).
test("hora de lançar o resultado", () => {
  assert.equal(resultOpensText("2027-02-03T10:05:00Z", new Date("2027-02-03T10:02:00Z")), "Resultado liberado às 07:05")
  assert.equal(resultOpensText("2027-02-03T10:05:00Z", new Date("2027-02-03T10:05:00Z")), null)
})
