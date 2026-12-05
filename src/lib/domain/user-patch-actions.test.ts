import assert from "node:assert/strict"
import { test } from "node:test"

import { attachPositions, categoriesToLock, userPatchActions, type UserState } from "./user-patch-actions"

// Edição de usuário pela equipe (spec 2026-12-04-historico-acoes-design.md, R1):
// só o que mudou vira registro; dados pessoais sem valores.

const state = (patch: Partial<UserState> = {}): UserState => ({
  role: "player",
  profile: { first_name: "Ana", phone: "(12) 90000-0000", email: "ana@x.local" },
  collaboratorRankingIds: [],
  memberships: [{ rankingId: 1, suspended: false, bluePoint: false, access: false }],
  ...patch,
})
const opts = { tempPassword: false, movedFrom: null }
const member = (patch: Partial<UserState["memberships"][number]> & { rankingId: number }) => ({
  suspended: false,
  bluePoint: false,
  access: false,
  ...patch,
})

test("nada mudou: nenhum registro (formulário manda as flags iguais)", () => {
  assert.deepEqual(userPatchActions(state(), state(), opts), [])
})

test("licença entra e sai", () => {
  const on = state({ memberships: [member({ rankingId: 1, suspended: true })] })
  assert.deepEqual(userPatchActions(state(), on, opts), [{ action: "license_on", rankingId: 1 }])
  assert.deepEqual(userPatchActions(on, state(), opts), [{ action: "license_off", rankingId: 1 }])
})

// Volta da licença (revisão final, opção A do usuário): a equipe desfaz a
// volta marcada e o jogador continua de licença. Tirar a licença também apaga a
// volta, mas aí o registro é só o da licença.
test("volta marcada desfeita pela equipe vira registro; tirar a licença não duplica", () => {
  const marked = state({ memberships: [member({ rankingId: 1, suspended: true, returnMode: "challenge" })] })
  const cleared = state({ memberships: [member({ rankingId: 1, suspended: true, returnMode: null })] })
  assert.deepEqual(userPatchActions(marked, cleared, opts), [
    { action: "license_return_cleared", rankingId: 1, details: { mode: "challenge" } },
  ])
  const back = state({ memberships: [member({ rankingId: 1, suspended: false, returnMode: null })] })
  assert.deepEqual(userPatchActions(marked, back, opts), [{ action: "license_off", rankingId: 1 }])
  assert.deepEqual(userPatchActions(cleared, cleared, opts), [])
})

test("ponto azul e acesso guardam o valor novo", () => {
  const after = state({ memberships: [member({ rankingId: 1, bluePoint: true, access: true })] })
  assert.deepEqual(userPatchActions(state(), after, opts), [
    { action: "blue_point_set", rankingId: 1, details: { value: true } },
    { action: "access_set", rankingId: 1, details: { value: true } },
  ])
})

test("troca de categoria é uma ação só; saída e entrada sem troca são duas", () => {
  const moved = state({ memberships: [member({ rankingId: 2 })] })
  assert.deepEqual(userPatchActions(state(), moved, { ...opts, movedFrom: 1 }), [
    { action: "member_moved", rankingId: 2, details: { fromRankingId: 1, toRankingId: 2 } },
  ])
  assert.deepEqual(userPatchActions(state(), moved, opts), [
    { action: "member_removed", rankingId: 1 },
    { action: "member_added", rankingId: 2 },
  ])
})

test("conta desativada/reativada no lugar da licença por categoria", () => {
  const two = state({ memberships: [member({ rankingId: 1 }), member({ rankingId: 3 })] })
  const off = state({
    memberships: [member({ rankingId: 1, suspended: true }), member({ rankingId: 3, suspended: true })],
  })
  assert.deepEqual(userPatchActions(two, off, { ...opts, active: false }), [
    { action: "account_deactivated", rankingId: null },
  ])
  assert.deepEqual(userPatchActions(off, two, { ...opts, active: true }), [
    { action: "account_reactivated", rankingId: null },
  ])
})

test("função, senha provisória e categorias do colaborador", () => {
  const after = state({ role: "collaborator", collaboratorRankingIds: [2] })
  assert.deepEqual(userPatchActions(state(), after, { ...opts, tempPassword: true }), [
    { action: "role_changed", rankingId: null, details: { from: "player", to: "collaborator" } },
    { action: "temp_password", rankingId: null },
    { action: "collaborator_rankings_changed", rankingId: null, details: { from: [], to: [2] } },
  ])
})

test("dados pessoais: só os nomes dos campos, nunca os valores", () => {
  const after = state({ profile: { first_name: "Ana", phone: "(12) 98888-7777", email: "nova@x.local" } })
  const result = userPatchActions(state(), after, opts)
  assert.deepEqual(result, [{ action: "profile_changed", rankingId: null, details: { fields: ["email", "phone"] } }])
  assert.ok(!JSON.stringify(result).includes("98888"))
  assert.ok(!JSON.stringify(result).includes("nova@"))
})

test("attachPositions: cada ação leva as posições da própria categoria e os dados do alvo", () => {
  const diff = [
    { rankingId: 1, userId: 7, from: 18, to: null },
    { rankingId: 1, userId: 8, from: 19, to: 18 },
  ]
  const result = attachPositions(
    [
      { action: "license_on", rankingId: 1 },
      { action: "blue_point_set", rankingId: 2, details: { value: true } },
    ],
    diff,
    7
  )
  assert.deepEqual(result[0], { action: "license_on", rankingId: 1, details: { from: 18 }, positions: diff })
  // Ponto azul não muda posição.
  assert.deepEqual(result[1], { action: "blue_point_set", rankingId: 2, details: { value: true }, positions: [] })
})

test("attachPositions: linha de categoria sem ação de posição vai para a primeira que muda posição", () => {
  const diff = [
    { rankingId: 1, userId: 8, from: 19, to: 18 },
    { rankingId: 4, userId: 9, from: 4, to: 5 },
  ]
  const [license] = attachPositions([{ action: "license_on", rankingId: 1 }], diff, 7)
  assert.deepEqual(license.positions, diff)
  assert.deepEqual(attachPositions([{ action: "role_changed", rankingId: null }], diff, 7)[0].positions, [])
})

test("attachPositions: troca de categoria leva as duas categorias; conta leva o resto", () => {
  const diff = [
    { rankingId: 1, userId: 7, from: 18, to: null },
    { rankingId: 1, userId: 8, from: 19, to: 18 },
    { rankingId: 2, userId: 7, from: null, to: 30 },
  ]
  const [moved] = attachPositions(
    [{ action: "member_moved", rankingId: 2, details: { fromRankingId: 1, toRankingId: 2 } }],
    diff,
    7
  )
  assert.deepEqual(moved.positions, diff)
  assert.deepEqual(moved.details, { fromRankingId: 1, toRankingId: 2, from: 18, to: 30 })

  const [off] = attachPositions([{ action: "account_deactivated", rankingId: null }], diff, 7)
  assert.deepEqual(off.positions, diff)
})

// B1 (spec 2026-12-04-blocos-6-7): a edição trava as categorias envolvidas,
// em ordem crescente, antes de ler o jogador (mesma trava da abertura).
test("categorias a travar: todas as envolvidas, sem repetir, em ordem crescente", () => {
  assert.deepEqual(categoriesToLock({ current: [3, 1], moveTo: 2, membershipRanking: 1, playerRankings: [4] }), [1, 2, 3, 4])
  assert.deepEqual(categoriesToLock({ current: [] }), [])
  assert.deepEqual(categoriesToLock({ current: [5], moveTo: null, membershipRanking: null, playerRankings: null }), [5])
})
