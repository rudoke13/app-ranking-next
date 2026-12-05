import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { challengeOrderProblem, manualChallengeWarnings } from "./manual-challenge"

// Desafio manual do admin (spec 2026-12-04-blocos-6-7, 6.5): o admin pode criar
// fora da regra, mas o app avisa o que está fora e pede o motivo.
const base = {
  challengerPosition: 12,
  challengedPosition: 9,
  maxUp: 10,
  challengerHasAccess: false,
  accessFrom: null,
  challengerBlue: false,
  challengedBlue: false,
  bluePhase: false,
  monthSaved: false,
}

test("dentro da regra: nenhum aviso", () => {
  assert.deepEqual(manualChallengeWarnings(base), [])
})

test("mais de 10 posições acima: diz quantas e o limite", () => {
  assert.deepEqual(manualChallengeWarnings({ ...base, challengerPosition: 25, challengedPosition: 9 }), [
    "Fora da regra: o desafiante está 16 posições abaixo (o limite é 10).",
  ])
})

test("desafiante acima do desafiado: não é aviso, é bloqueio (o cálculo da rodada não aceita)", () => {
  assert.deepEqual(manualChallengeWarnings({ ...base, challengerPosition: 5, challengedPosition: 9 }), [])
  assert.equal(challengeOrderProblem(5, 9), "O desafiante precisa estar abaixo do desafiado no ranking.")
  assert.equal(challengeOrderProblem(9, 9), "O desafiante precisa estar abaixo do desafiado no ranking.")
  assert.equal(challengeOrderProblem(12, 9), null)
  assert.equal(challengeOrderProblem(null, 9), null)
  assert.equal(challengeOrderProblem(5, null), null)
})

test("janela do ponto azul: sem ponto azul, ou ponto azul contra ponto azul", () => {
  assert.deepEqual(manualChallengeWarnings({ ...base, bluePhase: true }), [
    "Fora da regra: na janela do ponto azul só desafia quem tem ponto azul.",
  ])
  assert.deepEqual(manualChallengeWarnings({ ...base, bluePhase: true, challengerBlue: true, challengedBlue: true }), [
    "Fora da regra: na janela do ponto azul, um ponto azul não desafia outro ponto azul.",
  ])
  assert.deepEqual(manualChallengeWarnings({ ...base, bluePhase: true, challengerBlue: true }), [])
})

test("acesso: só a partir da posição do acesso, sem aviso de distância", () => {
  assert.deepEqual(
    manualChallengeWarnings({
      ...base,
      challengerHasAccess: true,
      accessFrom: 30,
      challengerPosition: 60,
      challengedPosition: 25,
    }),
    ["Fora da regra: jogador de acesso só desafia a partir da posição 30."]
  )
  assert.deepEqual(
    manualChallengeWarnings({ ...base, challengerHasAccess: true, accessFrom: 30, challengerPosition: 60, challengedPosition: 31 }),
    []
  )
})

test("rodada já salva", () => {
  assert.deepEqual(manualChallengeWarnings({ ...base, monthSaved: true }), ["Fora da regra: a rodada já foi salva."])
})

test("jogador sem posição (licença): sem aviso de distância nem de acima", () => {
  assert.deepEqual(manualChallengeWarnings({ ...base, challengerPosition: null, challengedPosition: 9 }), [])
  assert.deepEqual(manualChallengeWarnings({ ...base, challengerPosition: 5, challengedPosition: null }), [])
})

test("rota: avisos só para o admin, motivo obrigatório, prévia depois do 1 jogo por rodada (forma)", () => {
  const route = readFileSync(new URL("../../app/api/challenges/route.ts", import.meta.url), "utf8")
  const create = route.slice(route.indexOf("const handleCreateChallenge"), route.indexOf("export async function POST"))
  assert.match(route, /reason: z\.string\(\)\.trim\(\)\.max\(500\)\.optional\(\)/)
  assert.match(route, /dry_run: z\.boolean\(\)\.optional\(\)/)
  assert.match(create, /const warnings = isAdmin\s*\?\s*manualChallengeWarnings\(/)
  const order = create.indexOf("challengeOrderProblem(")
  assert.ok(order > 0 && order < create.indexOf("if (!isAdmin) {\n    if (\n      !challengerHasAccess"), "ordem conferida para todos, antes da distância")
  assert.match(create, /code: "REASON_REQUIRED"/)
  const pair = create.indexOf("if (pairChallenge)")
  const dryRun = create.indexOf("if (dryRun)")
  const transaction = create.indexOf("db.$transaction")
  assert.ok(pair > 0 && dryRun > pair && transaction > dryRun, "a prévia vem depois das travas e antes da transação")
  assert.match(create, /details: \{ challengerId, challengedId, warnings \}/)
  assert.match(create, /reason,\s*\n\s*details:/)
})

test("o evento de criação guarda quem criou: o cálculo da rodada reconhece o desafio do admin (forma)", () => {
  // round-actions marca adminCreatedIds pelo autor do evento "created" e o
  // cálculo ignora distância, acesso e janela nesses jogos. Com o desafiante
  // como autor, o desafio manual fora da regra travava o Salvar.
  const route = readFileSync(new URL("../../app/api/challenges/route.ts", import.meta.url), "utf8")
  assert.match(route, /created_by: Number\(session\.userId\) \|\| challengerId/)
  assert.doesNotMatch(route, /created_by: challengerId,/)
  const actions = readFileSync(new URL("./round-actions.ts", import.meta.url), "utf8")
  assert.match(actions, /if \(event\.users\?\.role === "admin"\) adminCreatedIds\.add\(event\.challenge_id\)/)
})

test("tela: posição no nome, rodada, avisos em amarelo e motivo (forma)", () => {
  const client = readFileSync(new URL("../../components/challenges/DesafiosClient.tsx", import.meta.url), "utf8")
  for (const text of ["dry_run: true", "Vai para a ", "Motivo (obrigatório)", "Criar mesmo assim", "Licença · "]) {
    assert.ok(client.includes(text), `falta "${text}"`)
  }
})
