import assert from "node:assert/strict"
import { test } from "node:test"

import { challengeStatusLine, type ChallengeStatusInput } from "./challenge-reason"

// Linha no topo do Ranking: diz ao jogador por que ele não vê "Desafiar"
// (item 3 das telas, aprovado em 03/12/2026). Nenhuma regra muda.
const base: ChallengeStatusInput = {
  inCategory: true,
  suspended: false,
  hasChallenge: false,
  monthSaved: false,
  phase: "open",
  isBlue: false,
  blueCanChallengeInOpen: false,
  isAccess: false,
  accessThreshold: null,
  position: 15,
  maxUp: 10,
  windowLabel: null,
  hasOpenRound: true,
}

test("sem rodada aberta: sem linha (o aviso 'Sem rodada aberta' acima da lista já explica)", () => {
  assert.equal(challengeStatusLine({ ...base, hasOpenRound: false, phase: "closed" }), null)
  assert.equal(challengeStatusLine({ ...base, hasOpenRound: false, suspended: true }), null)
})

test("fora da categoria: sem linha", () => {
  assert.equal(challengeStatusLine({ ...base, inCategory: false }), null)
})

test("em licença: não pode desafiar (decisão de 03/12/2026: 'licença', como no Dashboard)", () => {
  assert.equal(
    challengeStatusLine({ ...base, inCategory: false, suspended: true }),
    "Você está em licença neste ranking e não pode desafiar."
  )
})

test("já tem desafio no mês", () => {
  assert.equal(challengeStatusLine({ ...base, hasChallenge: true }), "Você já tem um desafio neste mês.")
})

test("mês já salvo pelo admin", () => {
  assert.equal(
    challengeStatusLine({ ...base, monthSaved: true }),
    "O ranking deste mês já foi atualizado pelo admin: não dá mais para desafiar neste mês."
  )
})

test("rodada encerrada", () => {
  for (const phase of ["closed", "after_open"]) {
    assert.equal(challengeStatusLine({ ...base, phase }), "Os desafios deste mês já encerraram.")
  }
})

test("janela ainda não abriu: mostra quando abre", () => {
  const windowLabel = "Desafios livres abrem em 01/02 às 07:00"
  assert.equal(challengeStatusLine({ ...base, phase: "waiting_open", windowLabel }), windowLabel)
  assert.equal(challengeStatusLine({ ...base, phase: "before", windowLabel: null }), "Os desafios ainda não abriram.")
})

test("janela do ponto azul: quem não é ponto azul espera os livres", () => {
  assert.equal(
    challengeStatusLine({ ...base, phase: "blue", windowLabel: "Desafios livres em 05:00:00" }),
    "Agora só ponto azul desafia. Desafios livres em 05:00:00"
  )
})

test("ponto azul que já desafiou na janela azul não desafia na livre", () => {
  assert.equal(
    challengeStatusLine({ ...base, isBlue: true, blueCanChallengeInOpen: false }),
    "Você já desafiou na janela do ponto azul: não desafia de novo na janela livre."
  )
})

test("1º lugar não tem quem desafiar", () => {
  assert.equal(
    challengeStatusLine({ ...base, position: 1 }),
    "Você está em 1º lugar: não há ninguém acima para desafiar."
  )
})

test("pode desafiar: mostra o limite de posições", () => {
  assert.equal(challengeStatusLine(base), "Você pode desafiar até 10 posições acima.")
  assert.equal(
    challengeStatusLine({ ...base, phase: "blue", isBlue: true }),
    "Você pode desafiar até 10 posições acima, menos outro ponto azul."
  )
  assert.equal(
    challengeStatusLine({ ...base, isBlue: true, blueCanChallengeInOpen: true }),
    "Você pode desafiar até 10 posições acima."
  )
})

test("desafio de acesso: mostra de onde pode desafiar", () => {
  assert.equal(
    challengeStatusLine({ ...base, isAccess: true, accessThreshold: 30, position: 52 }),
    "Desafio de acesso: você pode desafiar quem está da posição 30 em diante."
  )
})
