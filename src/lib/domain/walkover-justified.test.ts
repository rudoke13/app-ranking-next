import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { describeAdminAction } from "../ui/admin-action-text"
import { justifiedNotice, justifiedRoundState } from "./walkover-justified"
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
  assert.match(list, /challengerWalkoverJustified: Boolean\(challenge\.challenger_walkover_justified\)/)
  assert.match(list, /challengedWalkoverJustified: Boolean\(challenge\.challenged_walkover_justified\)/)
  const card = read("../../components/challenges/ChallengeCard.tsx")
  for (const text of ["W.O. justificado", "Atestado de ", "Tirar atestado", "/walkover-justified"]) {
    assert.ok(card.includes(text), `falta "${text}"`)
  }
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
