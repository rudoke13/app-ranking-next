import assert from "node:assert/strict"
import { test } from "node:test"

import {
  canChallengeNow,
  challengeableNow,
  challengeTypeAllowed,
  showChallengeTo,
  type ChallengeRules,
  type ChallengeTarget,
  type ChallengeViewer,
} from "./challenge-eligibility"

// Quem pode ser desafiado (spec 2026-12-03-dashboard-jogador-design.md): a mesma
// regra da tela do Ranking, usada também pelas sugestões do Dashboard.

const rules: ChallengeRules = { phase: "open", maxUp: 10, accessThreshold: 30 }
const viewer = (overrides: Partial<ChallengeViewer> = {}): ChallengeViewer => ({
  userId: 100,
  position: 20,
  isBlue: false,
  blueCanChallengeInOpen: false,
  isAccess: false,
  isSuspended: false,
  hasChallenge: false,
  monthLocked: false,
  ...overrides,
})
const target = (position: number, overrides: Partial<ChallengeTarget> = {}): ChallengeTarget => ({
  userId: position,
  position,
  isBluePoint: false,
  isSuspended: false,
  hasChallenge: false,
  ...overrides,
})
const can = (v: ChallengeViewer, t: ChallengeTarget, r: Partial<ChallengeRules> = {}) =>
  canChallengeNow(v, t, { ...rules, ...r })

test("alcance: até 10 posições acima", () => {
  assert.equal(can(viewer(), target(10)), true)
  assert.equal(can(viewer(), target(19)), true)
  assert.equal(can(viewer(), target(9)), false)
  assert.equal(can(viewer(), target(21)), false)
  assert.equal(can(viewer(), target(20, { userId: 100 })), false)
  // fora da lista (posição 0) não desafia
  assert.equal(can(viewer({ position: 0 }), target(10)), false)
})

test("acesso: a partir do limite da categoria, sem o limite de 10", () => {
  const access = viewer({ position: 45, isAccess: true })
  assert.equal(can(access, target(30)), true)
  assert.equal(can(access, target(44)), true)
  assert.equal(can(access, target(29)), false)
  // sem limite de acesso na categoria, o acesso não vale
  assert.equal(can(access, target(30), { accessThreshold: null }), false)
})

test("janela do ponto azul: só o azul desafia, e não outro azul", () => {
  const blue = viewer({ isBlue: true })
  assert.equal(can(blue, target(15), { phase: "blue" }), true)
  assert.equal(can(blue, target(15, { isBluePoint: true }), { phase: "blue" }), false)
  assert.equal(showChallengeTo(blue, target(15, { isBluePoint: true }), { ...rules, phase: "blue" }), false)
  // quem não é azul vê o botão (com a contagem), mas não desafia agora
  assert.equal(challengeTypeAllowed(viewer(), "blue"), false)
  assert.equal(showChallengeTo(viewer(), target(15), { ...rules, phase: "blue" }), true)
  assert.equal(can(viewer(), target(15), { phase: "blue" }), false)
})

test("janela livre: azul só desafia se não usou a janela azul", () => {
  assert.equal(can(viewer({ isBlue: true }), target(15)), false)
  assert.equal(can(viewer({ isBlue: true, blueCanChallengeInOpen: true }), target(15)), true)
  assert.equal(can(viewer(), target(15, { isBluePoint: true })), true)
})

test("licença: quem está de licença não desafia; quem está de licença não é desafiado", () => {
  assert.equal(showChallengeTo(viewer({ isSuspended: true }), target(15), rules), false)
  assert.equal(challengeTypeAllowed(viewer({ isSuspended: true }), "open"), false)
  assert.equal(showChallengeTo(viewer(), target(15, { isSuspended: true }), rules), false)
})

test("já tem jogo na rodada e mês salvo", () => {
  assert.equal(can(viewer({ hasChallenge: true }), target(15)), false)
  // o alvo com jogo continua aparecendo, mas não pode ser desafiado
  assert.equal(showChallengeTo(viewer(), target(15, { hasChallenge: true }), rules), true)
  assert.equal(can(viewer(), target(15, { hasChallenge: true })), false)
  assert.equal(can(viewer({ monthLocked: true }), target(15)), false)
})

test("fora das janelas ninguém desafia agora", () => {
  for (const phase of ["before", "waiting_blue", "waiting_open", "after_open", "closed"] as const) {
    assert.equal(can(viewer(), target(15), { phase }), false, phase)
    assert.equal(can(viewer({ isBlue: true }), target(15), { phase }), false, phase)
  }
})

test("lista de quem pode ser desafiado agora, em ordem de posição", () => {
  const targets = [target(15), target(9), target(12, { hasChallenge: true }), target(11), target(19, { isSuspended: true })]
  assert.deepEqual(
    challengeableNow(viewer(), targets, rules).map((item) => item.position),
    [11, 15]
  )
})
