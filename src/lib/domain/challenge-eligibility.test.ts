import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import {
  canChallengeNow,
  challengeBlockReason,
  challengeableNow,
  challengeTypeAllowed,
  showChallengeTo,
  showsBluePoint,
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

// Item 4.2 (spec 2026-12-03-bloco4-design.md): o motivo de não poder desafiar.
const named = (position: number, name: string, overrides: Partial<ChallengeTarget> = {}) => ({
  ...target(position, overrides),
  name,
})
const why = (
  v: ChallengeViewer,
  t: ChallengeTarget & { name: string },
  r: Partial<ChallengeRules> = {},
  windowLabel: string | null = null
) => challengeBlockReason(v, t, { ...rules, ...r }, windowLabel)

test("motivo: um texto para cada regra", () => {
  const pedro = named(15, "Pedro")
  assert.equal(why(viewer({ isSuspended: true }), pedro), "Você está em licença neste ranking.")
  assert.equal(why(viewer(), named(21, "Pedro")), "Você só pode desafiar quem está acima de você.")
  assert.equal(why(viewer(), named(20, "Pedro", { userId: 99 })), "Você só pode desafiar quem está acima de você.")
  assert.equal(
    why(viewer({ isAccess: true, position: 40 }), named(15, "Pedro"), { accessThreshold: 20 }),
    "No desafio de acesso, você desafia da posição 20 em diante."
  )
  assert.equal(
    why(viewer(), named(8, "Pedro")),
    "Pedro está 12 posições acima; você pode desafiar até 10."
  )
  assert.equal(
    why(viewer(), named(15, "Fabio", { hasChallenge: true })),
    "Fabio já tem desafio nesta rodada."
  )
  assert.equal(
    why(viewer({ isBlue: true }), named(15, "Pedro", { isBluePoint: true }), { phase: "blue" }),
    "Na janela do ponto azul, ponto azul não desafia outro ponto azul."
  )
  assert.equal(why(viewer({ monthLocked: true }), pedro), "O ranking deste mês já foi atualizado pelo admin.")
  assert.equal(why(viewer(), pedro, { phase: "closed" }), "Os desafios deste mês já encerraram.")
  assert.equal(why(viewer(), pedro, { phase: "after_open" }), "Os desafios deste mês já encerraram.")
  assert.equal(why(viewer({ hasChallenge: true }), pedro), "Você já tem desafio nesta rodada.")
  assert.equal(
    why(viewer(), pedro, { phase: "blue" }, "Desafios livres abrem em 05/12 às 07:00"),
    "Agora só ponto azul desafia. Desafios livres abrem em 05/12 às 07:00"
  )
  assert.equal(why(viewer(), pedro, { phase: "blue" }), "Agora só ponto azul desafia.")
  assert.equal(
    why(viewer({ isBlue: true, blueCanChallengeInOpen: false }), pedro),
    "Você já desafiou na janela do ponto azul: não desafia de novo na janela livre."
  )
  assert.equal(
    why(viewer(), pedro, { phase: "before" }, "Desafios abrem em 01/03 às 07:00"),
    "Desafios abrem em 01/03 às 07:00"
  )
  assert.equal(why(viewer(), pedro, { phase: "waiting_open" }), "Os desafios ainda não abriram.")
  assert.equal(why(viewer({ position: 0 }), pedro), "Você não está na lista desta categoria.")
  // sem artigo: serve para nome masculino e feminino
  assert.equal(why(viewer(), named(15, "Ana", { isSuspended: true })), "Ana está em licença.")
})

test("motivo: o próprio jogador e quem pode ser desafiado não têm motivo", () => {
  assert.equal(why(viewer(), named(20, "Eu", { userId: 100 })), null)
  assert.equal(why(viewer(), named(10, "Pedro")), null)
  assert.equal(
    why(viewer({ isAccess: true, position: 40 }), named(25, "Pedro"), { accessThreshold: 20 }),
    null
  )
})

test("motivo aparece se, e só se, o botão não está liberado", () => {
  const phases: ChallengeRules["phase"][] = [
    "before",
    "waiting_blue",
    "blue",
    "waiting_open",
    "open",
    "after_open",
    "closed",
  ]
  const flags = [false, true]
  let checked = 0
  for (const phase of phases)
    for (const isBlue of flags)
      for (const blueCanChallengeInOpen of flags)
        for (const isSuspended of flags)
          for (const hasChallenge of flags)
            for (const monthLocked of flags)
              for (const isAccess of flags)
                for (let position = 1; position <= 13; position += 1)
                  for (const isBluePoint of flags)
                    for (const targetHasChallenge of flags) {
                      const v = viewer({
                        position: isAccess ? 13 : 12,
                        isBlue,
                        blueCanChallengeInOpen,
                        isSuspended,
                        hasChallenge,
                        monthLocked,
                        isAccess,
                      })
                      const t = named(position, "Pedro", { isBluePoint, hasChallenge: targetHasChallenge })
                      const r = { ...rules, phase, accessThreshold: isAccess ? 5 : null }
                      const reason = challengeBlockReason(v, t, r, null)
                      assert.equal(
                        reason === null,
                        canChallengeNow(v, t, r),
                        JSON.stringify({ phase, v, t, reason })
                      )
                      checked += 1
                    }
  assert.ok(checked > 10_000)
})

// Marca azul no Ranking (pedido do usuário, 06/12/2026): sem rodada aberta,
// já mostra quem terá o ponto azul na próxima rodada.
test("marca azul: sem rodada aberta mostra quem terá o ponto azul na próxima", () => {
  const base = { hasBluePoint: true, roundOpen: false, bluePhaseOpen: false, usedBlueWindow: false }
  assert.equal(showsBluePoint(base), true)
  assert.equal(showsBluePoint({ ...base, hasBluePoint: false }), false)
  assert.equal(showsBluePoint({ ...base, roundOpen: true, bluePhaseOpen: true }), true)
  assert.equal(showsBluePoint({ ...base, roundOpen: true }), false)
  assert.equal(showsBluePoint({ ...base, roundOpen: true, usedBlueWindow: true }), true)
  assert.equal(showsBluePoint({ ...base, hasBluePoint: false, roundOpen: true, bluePhaseOpen: true }), false)
})

test("Ranking usa a mesma regra da marca azul (forma)", () => {
  const route = readFileSync(new URL("../../app/api/rankings/[id]/players/route.ts", import.meta.url), "utf8")
  assert.match(route, /showsBluePoint\(\{/)
  assert.match(route, /roundOpen: Boolean\(openRound\)/)
})
