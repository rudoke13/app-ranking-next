import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "node:test"

import { licenseReturnProblem, planLicenseReturns } from "./license-return"

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R4 e R5): onde
// cada volta entra e contra quem é o desafio de volta, na abertura da rodada.

const twenty = Array.from({ length: 20 }, (_, index) => 101 + index) // 101 é o 1º
const at = (order: number[], userId: number) => order.indexOf(userId) + 1
const day = (n: number) => new Date(Date.UTC(2027, 0, n))

test("abaixo: entra 1 abaixo de onde saiu, sem jogo", () => {
  const { order, placements } = planLicenseReturns({
    active: twenty,
    returners: [{ userId: 900, licensePosition: 12, mode: "below", requestedAt: day(1) }],
    busy: new Set(),
  })
  assert.equal(at(order, 900), 13)
  assert.deepEqual(placements, [
    { userId: 900, mode: "below", position: 13, orderAfter: order, opponentId: null, fallback: null },
  ])
  assert.equal(order.length, 21)
})

test("desafio: entra 1 abaixo e desafia quem ficou na posição de onde saiu", () => {
  const { placements } = planLicenseReturns({
    active: twenty,
    returners: [{ userId: 900, licensePosition: 12, mode: "challenge", requestedAt: day(1) }],
    busy: new Set(),
  })
  assert.equal(placements[0].position, 13)
  assert.equal(placements[0].opponentId, 112)
  assert.equal(placements[0].fallback, null)
})

test("fim da lista: entra no último lugar e desafia o último", () => {
  const ten = twenty.slice(0, 10)
  const { placements } = planLicenseReturns({
    active: ten,
    returners: [{ userId: 900, licensePosition: 12, mode: "challenge", requestedAt: day(1) }],
    busy: new Set(),
  })
  assert.equal(placements[0].position, 11)
  assert.equal(placements[0].opponentId, 110)
})

test("mesma posição: quem marcou antes fica na frente; o outro entra logo abaixo, sem jogo", () => {
  const { order, placements } = planLicenseReturns({
    active: twenty,
    returners: [
      { userId: 902, licensePosition: 12, mode: "challenge", requestedAt: day(2) },
      { userId: 901, licensePosition: 12, mode: "challenge", requestedAt: day(1) },
    ],
    busy: new Set(),
  })
  assert.deepEqual(
    placements.map(({ userId, position, opponentId, fallback }) => ({ userId, position, opponentId, fallback })),
    [
      { userId: 901, position: 13, opponentId: 112, fallback: null },
      { userId: 902, position: 14, opponentId: null, fallback: "opponent_returning" },
    ]
  )
  assert.equal(at(order, 901), 13)
  assert.equal(at(order, 902), 14)
})

test("encostadas: quem está logo acima também voltou, então entra sem jogo", () => {
  const { placements } = planLicenseReturns({
    active: twenty,
    returners: [
      { userId: 901, licensePosition: 12, mode: "below", requestedAt: day(1) },
      { userId: 902, licensePosition: 13, mode: "challenge", requestedAt: day(1) },
    ],
    busy: new Set(),
  })
  assert.deepEqual(
    placements.map(({ userId, position, fallback }) => ({ userId, position, fallback })),
    [
      { userId: 901, position: 13, fallback: null },
      { userId: 902, position: 14, fallback: "opponent_returning" },
    ]
  )
})

test("adversário já tem jogo na rodada: entra sem jogo", () => {
  const { placements } = planLicenseReturns({
    active: twenty,
    returners: [{ userId: 900, licensePosition: 12, mode: "challenge", requestedAt: day(1) }],
    busy: new Set([112]),
  })
  assert.equal(placements[0].position, 13)
  assert.equal(placements[0].opponentId, null)
  assert.equal(placements[0].fallback, "opponent_busy")
})

test("lista vazia: entra em 1º, sem ninguém para desafiar", () => {
  const { placements } = planLicenseReturns({
    active: [],
    returners: [{ userId: 900, licensePosition: 3, mode: "challenge", requestedAt: day(1) }],
    busy: new Set(),
  })
  assert.equal(placements[0].position, 1)
  assert.equal(placements[0].fallback, "no_one_above")
})

test("a ordem é pela posição de onde saiu, não por quem marcou primeiro", () => {
  const { order, placements } = planLicenseReturns({
    active: twenty,
    returners: [
      { userId: 901, licensePosition: 20, mode: "below", requestedAt: day(1) },
      { userId: 902, licensePosition: 5, mode: "below", requestedAt: day(2) },
    ],
    busy: new Set(),
  })
  assert.deepEqual(placements.map((item) => [item.userId, item.position]), [[902, 6], [901, 21]])
  assert.equal(at(order, 902), 6)
  assert.equal(at(order, 901), 21)
  // a ordem logo depois da primeira volta ainda não tem a segunda
  assert.equal(placements[0].orderAfter.includes(901), false)
})

test("quem pode marcar a volta: só quem está em licença na categoria", () => {
  assert.equal(licenseReturnProblem(null), "Você não está nesta categoria.")
  assert.equal(
    licenseReturnProblem({ is_suspended: false, license_position: null }),
    "Você não está em licença nesta categoria."
  )
  assert.equal(
    licenseReturnProblem({ is_suspended: true, license_position: null }),
    "Você não está em licença nesta categoria."
  )
  assert.equal(licenseReturnProblem({ is_suspended: true, license_position: 12 }), null)
})

// Rota do jogador e limpeza pela equipe (R1). A prova com o banco fica no
// fluxo de teste; aqui só a forma, para não voltar.
const source = (path: string) => {
  const url = new URL(path, import.meta.url)
  return existsSync(url) ? readFileSync(url, "utf8") : ""
}

test("rota do jogador: trava da categoria e só quem está em licença", () => {
  const route = source("../../app/api/rankings/[id]/license-return/route.ts")
  assert.match(route, /export async function POST/)
  assert.match(route, /export async function DELETE/)
  assert.match(route, /db\.\$transaction\(/)
  assert.match(route, /lockCategory\(tx, rankingId\)/)
  assert.match(route, /licenseReturnProblem\(/)
  // a trava vem antes de ler a inscrição
  assert.ok(route.indexOf("lockCategory(tx") < route.indexOf("ranking_memberships.findUnique"))
})

test("equipe tirando a licença ou trocando a categoria apaga a volta marcada", () => {
  const users = source("../../app/api/admin/users/[id]/route.ts")
  const reactivate = users.slice(users.indexOf("const reactivateMembership"), users.indexOf("export async function PATCH"))
  assert.match(reactivate, /return_mode: null/)
  assert.match(reactivate, /return_requested_at: null/)
  const moveStart = users.indexOf("if (moveToRankingId !== undefined) {")
  const move = users.slice(moveStart, users.indexOf("if (Object.keys(membershipUpdates).length > 0) {", moveStart))
  assert.ok(move.includes("ranking_id: moveToRankingId"))
  assert.match(move, /return_mode: null/)
})

// Revisão final, opção A do usuário: a equipe desfaz a volta marcada e o
// jogador continua de licença (pode marcar de novo).
test("equipe: Desfazer volta em Admin → Usuários, com registro no histórico", () => {
  const users = source("../../app/api/admin/users/[id]/route.ts")
  assert.match(users, /clear_return: z\.literal\(true\)\.optional\(\)/)
  assert.match(users, /if \(membershipInput\.clear_return\) \{\s*membershipUpdates\.return_mode = null\s*membershipUpdates\.return_requested_at = null/)
  const log = source("./user-patch-log.ts")
  assert.match(log, /return_mode: true/)
  const page = source("../../app/(app)/admin/usuarios/page.tsx")
  assert.match(page, /Desfazer volta/)
  assert.match(page, /clear_return: true/)
  assert.match(page, /Ele continua de licença e pode marcar a volta de novo\./)
})

test("Desafios: jogo de volta marcado, sem os 5 minutos de cancelar para o jogador", () => {
  const list = source("../../app/api/challenges/route.ts")
  assert.match(list, /licenseReturn/)
  assert.match(list, /licenseReturnChallengeIds\(/)
  assert.match(list, /\(isAdmin \|\| \(cancelWindowOpen && !licenseReturn\)\)/)
  const cancel = source("../../app/api/challenges/[id]/cancel/route.ts")
  assert.match(cancel, /license_return/)
  assert.match(cancel, /O desafio de volta da licença só pode ser cancelado pela administração\./)
  const card = source("../../components/challenges/ChallengeCard.tsx")
  assert.match(card, /licenseReturn\?: boolean/)
  assert.match(card, /"Volta da licença"/)
})

test("Dashboard: o quadro do jogo de volta sabe que é jogo de volta", () => {
  const loader = source("./dashboard-player-loader.ts")
  assert.match(loader, /licenseReturn: licenseReturnIds\.has\(pick\.row\.id\)/)
})

test("Dashboard: os números da volta seguem a lista de hoje (revisão final)", () => {
  const loader = source("./dashboard-player-loader.ts")
  assert.match(loader, /activeCount: memberships\.filter\(\(membership\) => !membership\.is_suspended\)\.length/)
  const dialog = source("../../components/dashboard/LicenseReturnDialog.tsx")
  assert.match(dialog, /licenseReturnOptions\(action\)/)
  assert.doesNotMatch(dialog, /from \+ 1/)
})

// B1 (spec 2026-12-04-blocos-6-7): edição de usuário e volta marcada pelo
// jogador não se cruzam.
test("edição de usuário trava as categorias antes de ler o jogador", () => {
  const users = source("../../app/api/admin/users/[id]/route.ts")
  const patch = users.slice(users.indexOf("export async function PATCH"))
  const start = patch.indexOf("const result = await db.$transaction(async (tx) => {")
  assert.ok(start >= 0)
  const body = patch.slice(start)
  const lockLoop = body.indexOf("for (const rankingId of categoriesToLock(")
  const lock = body.indexOf("await lockCategory(tx, rankingId)")
  const read = body.indexOf("await readUserState(tx")
  assert.ok(lockLoop >= 0 && lock > lockLoop && read > lock, "trava antes de readUserState")
})

test("licença ligada pela equipe apaga a volta marcada", () => {
  const users = source("../../app/api/admin/users/[id]/route.ts")
  const suspend = users.slice(users.indexOf("const suspendMembership"), users.indexOf("const reactivateMembership"))
  assert.match(suspend, /return_mode: null/)
  assert.match(suspend, /return_requested_at: null/)
})

test("jogador marca a volta só se ainda estiver de licença na hora de gravar", () => {
  const route = source("../../app/api/rankings/[id]/license-return/route.ts")
  assert.match(route, /ranking_memberships\.updateMany\(\{\s*where: \{ id: membership\.id, is_suspended: true \}/)
})

// B2 (spec 2026-12-04-blocos-6-7): a foto de início extra só quando algum jogo
// de volta foi criado.
test("abertura: foto de início extra só com jogo de volta", () => {
  const code = source("./license-return.ts")
  const body = code.slice(code.indexOf("export async function afterLicenseReturns("))
  const guard = body.indexOf("if (!games.length) return")
  const photo = body.indexOf("await ensureBaselineSnapshot(")
  assert.ok(guard >= 0 && photo > guard, "ensureBaselineSnapshot depois de if (!games.length) return")
})

// B5: o jogo de volta não tem os 5 minutos de cancelar, então é "Válido" na hora.
test("Desafios: jogo de volta aparece como Válido logo depois de criado", () => {
  const card = source("../../components/challenges/ChallengeCard.tsx")
  assert.match(card, /!challenge\.licenseReturn && cancelWindowOpen/)
  const loader = source("./dashboard-player-loader.ts")
  assert.match(loader, /resultOpensAt: /)
  const screen = source("../../components/dashboard/PlayerDashboard.tsx")
  assert.match(screen, /resultOpensText\(/)
})
