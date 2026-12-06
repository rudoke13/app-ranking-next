import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { describeAdminAction } from "../ui/admin-action-text"
import { justifiedNotice, justifiedRoundState, monthPenaltyReasons, savedPenaltyReasons } from "./walkover-justified"
import { walkoversFromChallenges } from "./walkover-rules"

// W.O. justificado (spec 2026-12-04-blocos-6-7, 6.9): por jogador; não conta
// para a penalidade (2 seguidos e 3 no ano); o resultado do jogo não muda.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const nov = { reference_month: new Date(Date.UTC(2026, 10, 1)) }

test("W.O. duplo com atestado de um só: só o outro conta", () => {
  const entries = walkoversFromChallenges([
    {
      challenger_id: 1,
      challenged_id: 2,
      challenger_walkover: true,
      challenged_walkover: true,
      challenger_walkover_justified: true,
      challenged_walkover_justified: false,
      rounds: nov,
    },
    { challenger_id: 3, challenged_id: 4, challenger_walkover: false, challenged_walkover: true, rounds: nov },
  ])
  assert.deepEqual(entries, [
    { userId: 2, month: "2026-11" },
    { userId: 4, month: "2026-11" },
  ])
})

test("estado da rodada do jogo: aberta, salva ou fechada", () => {
  assert.equal(justifiedRoundState({ status: "open" }, false), "open")
  assert.equal(justifiedRoundState({ status: "open" }, true), "saved")
  assert.equal(justifiedRoundState({ status: "closed" }, true), "closed")
  assert.equal(justifiedRoundState(null, false), "closed")
})

test("aviso depois de marcar: quando passa a valer", () => {
  assert.equal(justifiedNotice("open", true), "Vale no Salvar desta rodada.")
  assert.equal(justifiedNotice("saved", true), "Para valer nesta rodada, Restaurar e Salvar de novo.")
  assert.equal(
    justifiedNotice("closed", true),
    "A penalidade daquela rodada não é devolvida; o W.O. deixa de contar só nas rodadas seguintes."
  )
  assert.equal(justifiedNotice("open", false), "O W.O. volta a contar no Salvar desta rodada.")
  assert.equal(justifiedNotice("saved", false), "Para contar nesta rodada, Restaurar e Salvar de novo.")
  assert.equal(justifiedNotice("closed", false), "A rodada já fechou; o W.O. volta a contar nas rodadas seguintes.")
})

test("rota do atestado: só admin, só no lado que teve W.O., com registro (forma)", () => {
  const route = read("../../app/api/challenges/[id]/walkover-justified/route.ts")
  assert.match(route, /side: z\.enum\(\["challenger", "challenged"\]\)/)
  assert.match(route, /justified: z\.boolean\(\)/)
  assert.match(route, /if \(!hasAdminAccess\(session\)\)[\s\S]*?status: 403/)
  assert.match(route, /"Este jogador não teve W\.O\. neste jogo\."/)
  assert.match(route, /action: "walkover_justified"/)
  assert.match(route, /challenger_walkover_justified/)
  assert.match(route, /challenged_walkover_justified/)
  assert.match(route, /justifiedNotice\(/)
  const log = read("./admin-log.ts")
  assert.match(log, /"walkover_justified"/)
})

test("as contas de W.O. leem o atestado (forma)", () => {
  const penalty = read("./walkover-penalty.ts")
  assert.equal((penalty.match(/challenger_walkover_justified: true,\s*challenged_walkover_justified: true,/g) ?? []).length, 2)
  const actions = read("./round-actions.ts")
  assert.match(actions, /challenged_walkover: true,\s*challenger_walkover_justified: true,\s*challenged_walkover_justified: true,/)
})

test("Desafios: o atestado aparece no jogo e o admin marca (forma)", () => {
  const list = read("../../app/api/challenges/route.ts")
  // Atestado é dado de saúde: só a equipe vê (pedido do usuário, 06/12).
  assert.match(list, /challengerWalkoverJustified: viewerIsStaff && Boolean\(challenge\.challenger_walkover_justified\)/)
  assert.match(list, /challengedWalkoverJustified: viewerIsStaff && Boolean\(challenge\.challenged_walkover_justified\)/)
  const card = read("../../components/challenges/ChallengeCard.tsx")
  for (const text of ["W.O. justificado", "Atestado de ", "Tirar atestado", "/walkover-justified"]) {
    assert.ok(card.includes(text), `falta "${text}"`)
  }
  // Colaborador também é equipe: o card mostra o que a API mandar (a API já
  // manda falso para o jogador).
  assert.match(card, /\{justifiedNames\.length \? \(/)
  assert.doesNotMatch(card, /isAdmin && justifiedNames/)
})

test("histórico: atestado marcado e retirado", () => {
  const base = { action: "walkover_justified", challengeId: 37, target: "P5 Envio", nameOf: (id: number) => `J${id}` }
  assert.deepEqual(describeAdminAction({ ...base, details: { justified: true, notice: "Vale no Salvar desta rodada." } } as never), {
    title: "W.O. justificado (atestado): P5 Envio · desafio #37",
    lines: ["Vale no Salvar desta rodada."],
  })
  assert.equal(
    describeAdminAction({ ...base, details: { justified: false } } as never).title,
    "Atestado retirado: P5 Envio · desafio #37"
  )
})

// Revisão final do Envio 3: marcar o atestado depois do Salvar não pode travar o
// Fechar rodada (o resultado não muda; o registro fica no histórico do admin).
test("rota do atestado não mexe no updated_at do jogo (forma)", () => {
  const route = read("../../app/api/challenges/[id]/walkover-justified/route.ts")
  const update = route.slice(route.indexOf("tx.challenges.update("), route.indexOf("await logAction("))
  assert.ok(update.length > 0)
  assert.doesNotMatch(update, /updated_at/)
})

// Revisão final do Envio 3: a penalidade aplicada num Salvar não é devolvida; o
// Perfil mostra o que o Salvar aplicou, mesmo com atestado marcado depois.
test("penalidade guardada no Salvar: lida do registro do Salvar", () => {
  const details = { month: "2026-11", penalties: [{ userId: 5, reasons: ["consecutive"] }] }
  assert.deepEqual(savedPenaltyReasons(details, 5), ["consecutive"])
  assert.deepEqual(savedPenaltyReasons(details, 6), [])
  assert.deepEqual(savedPenaltyReasons(JSON.stringify(details), 5), ["consecutive"])
  assert.equal(savedPenaltyReasons({ month: "2026-11", autoWalkovers: [] }, 5), null)
  assert.equal(savedPenaltyReasons(null, 5), null)
})

test("penalidade do mês no Perfil: salvo usa o Salvar; sem registro conta todo W.O.; aberto usa o atestado", () => {
  const base = { stored: null, withJustified: [], countingAll: ["consecutive" as const] }
  assert.deepEqual(monthPenaltyReasons({ ...base, saved: true, stored: ["year"] }), ["year"])
  assert.deepEqual(monthPenaltyReasons({ ...base, saved: true, stored: [] }), [])
  assert.deepEqual(monthPenaltyReasons({ ...base, saved: true }), ["consecutive"])
  assert.deepEqual(monthPenaltyReasons({ ...base, saved: false }), [])
})

test("Salvar guarda quem perdeu posições; o Perfil lê de lá (forma)", () => {
  const actions = read("./round-actions.ts")
  assert.match(actions, /penalties: calc\.penalties\.map\(\(penalty\) => \(\{ userId: penalty\.userId, reasons: penalty\.reasons \}\)\)/)
  const penalty = read("./walkover-penalty.ts")
  assert.match(penalty, /action: "month_saved"/)
  assert.match(penalty, /savedPenaltyReasons\(/)
  assert.match(penalty, /monthPenaltyReasons\(/)
})

// Revisão (06/12/2026): a contagem de W.O. do mês deixa de fora o W.O. com
// atestado. Vista junto com os jogos, ela entrega o atestado de outro jogador.
// Só o próprio jogador e a equipe da categoria recebem essa parte.
test("histórico pela API: a contagem de W.O. só vai para o próprio jogador e a equipe", () => {
  const route = read("../../app/api/rankings/[id]/players/[userId]/history/route.ts")
  assert.match(route, /walkoverPenalty: viewerId === targetUserId \|\| canManage \? walkoverPenalty : null,/)
  assert.doesNotMatch(route, /^\s*walkoverPenalty,\s*$/m)
})
