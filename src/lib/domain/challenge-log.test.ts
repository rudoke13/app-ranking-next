import assert from "node:assert/strict"
import { test } from "node:test"

import { isStaffActingForOthers, scoreText } from "./challenge-log"

// Registro das ações da equipe nos desafios (spec 2026-12-04-historico-acoes-design.md, R1).

test("só registra a equipe mexendo no jogo dos outros", () => {
  assert.equal(isStaffActingForOthers({ staff: true, actorId: 9, challengerId: 1, challengedId: 2 }), true)
  assert.equal(isStaffActingForOthers({ staff: true, actorId: 1, challengerId: 1, challengedId: 2 }), false)
  assert.equal(isStaffActingForOthers({ staff: false, actorId: 9, challengerId: 1, challengedId: 2 }), false)
})

const row = {
  challenger_games: null,
  challenged_games: null,
  challenger_tiebreak: null,
  challenged_tiebreak: null,
  challenger_walkover: false,
  challenged_walkover: false,
}

test("placar do ponto de vista do desafiante, com tiebreak", () => {
  assert.equal(scoreText({ ...row, challenger_games: 6, challenged_games: 4 }), "6/4")
  assert.equal(
    scoreText({ ...row, challenger_games: 6, challenged_games: 7, challenger_tiebreak: 5, challenged_tiebreak: 7 }),
    "6/7 (5/7)"
  )
})

test("W.O. de um lado e W.O. duplo; sem placar → null", () => {
  assert.equal(scoreText({ ...row, challenged_walkover: true }), "W.O. do desafiado")
  assert.equal(scoreText({ ...row, challenger_walkover: true }), "W.O. do desafiante")
  assert.equal(scoreText({ ...row, challenger_walkover: true, challenged_walkover: true }), "W.O. duplo")
  assert.equal(scoreText(row), null)
})
