import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { autoWalkoverIdsFromEvents, undoAutoWalkoverData } from "./auto-walkover"

// W.O. automático (spec 2026-12-04-blocos-6-7, 6.9): o Salvar marca o jogo sem
// resultado como W.O. duplo; o Restaurar desfaz. Só vale o último evento do jogo.
const at = (minute: number) => new Date(Date.UTC(2026, 10, 30, 12, minute))
const mark = { automatic_double_walkover: true, reason: "Sem resultado quando o ranking do mês foi salvo." }

test("último evento é a marca do Salvar: W.O. automático", () => {
  const ids = autoWalkoverIdsFromEvents([
    { id: 1, challenge_id: 10, event_type: "updated", created_at: at(0), payload: { status: "scheduled" } },
    { id: 2, challenge_id: 10, event_type: "updated", created_at: at(5), payload: mark },
  ])
  assert.deepEqual([...ids], [10])
})

test("resultado lançado ou W.O. desfeito depois da marca: não é mais automático", () => {
  const ids = autoWalkoverIdsFromEvents([
    { id: 1, challenge_id: 10, event_type: "updated", created_at: at(5), payload: mark },
    { id: 2, challenge_id: 10, event_type: "completed", created_at: at(9), payload: { winner: "challenger" } },
    { id: 3, challenge_id: 11, event_type: "updated", created_at: at(5), payload: mark },
    { id: 4, challenge_id: 11, event_type: "updated", created_at: at(7), payload: { automatic_double_walkover_undone: true } },
    { id: 5, challenge_id: 12, event_type: "updated", created_at: at(5), payload: mark },
    { id: 6, challenge_id: 12, event_type: "updated", created_at: at(8), payload: { scheduled_for: null, result: { winner: "challenged", challenger_games: 2, challenged_games: 6 } } },
  ])
  assert.deepEqual([...ids], [])
})

test("Editar sem mudar o resultado (só a data, ou o mesmo W.O. duplo): continua automático", () => {
  // O formulário Editar do admin já vem com W.O. duplo escolhido: salvar só a
  // data grava um "updated" com o mesmo resultado, que não tira a marca.
  const ids = autoWalkoverIdsFromEvents([
    { id: 1, challenge_id: 10, event_type: "updated", created_at: at(5), payload: mark },
    { id: 2, challenge_id: 10, event_type: "updated", created_at: at(9), payload: { scheduled_for: "2026-11-20T15:00:00.000Z", result: null } },
    { id: 3, challenge_id: 11, event_type: "updated", created_at: at(5), payload: mark },
    { id: 4, challenge_id: 11, event_type: "updated", created_at: at(9), payload: { scheduled_for: "2026-11-20T15:00:00.000Z", result: { double_walkover: true } } },
    { id: 5, challenge_id: 12, event_type: "updated", created_at: at(5), payload: mark },
    { id: 6, challenge_id: 12, event_type: "updated", created_at: at(9), payload: JSON.stringify({ scheduled_for: null, result: { challenger_walkover: true, challenged_walkover: true } }) },
  ])
  assert.deepEqual([...ids].sort(), [10, 11, 12])
})

test("resultado mudado e depois o W.O. duplo de volta pelo admin: não é automático", () => {
  const ids = autoWalkoverIdsFromEvents([
    { id: 1, challenge_id: 10, event_type: "updated", created_at: at(5), payload: mark },
    { id: 2, challenge_id: 10, event_type: "updated", created_at: at(8), payload: { result: { winner: "challenger" } } },
    { id: 3, challenge_id: 10, event_type: "updated", created_at: at(9), payload: { result: { double_walkover: true } } },
  ])
  assert.deepEqual([...ids], [])
})

test("payload em texto (banco real) e empate de horário decidido pelo id", () => {
  const ids = autoWalkoverIdsFromEvents([
    { id: 7, challenge_id: 12, event_type: "updated", created_at: at(5), payload: JSON.stringify({ automatic_double_walkover_undone: true }) },
    { id: 8, challenge_id: 12, event_type: "updated", created_at: at(5), payload: JSON.stringify(mark) },
    { id: 9, challenge_id: 13, event_type: "updated", created_at: null, payload: "texto que não é JSON" },
  ])
  assert.deepEqual([...ids], [12])
})

test("desfazer devolve o jogo a sem resultado", () => {
  const now = at(30)
  assert.deepEqual(undoAutoWalkoverData(now), {
    status: "scheduled",
    winner: null,
    challenger_walkover: false,
    challenged_walkover: false,
    played_at: null,
    result_reported_at: null,
    updated_at: now,
  })
})

test("Restaurar desfaz os W.O. automáticos da rodada (forma)", () => {
  const actions = readFileSync(new URL("./round-actions.ts", import.meta.url), "utf8")
  const restore = actions.slice(actions.indexOf("export async function restoreMonth"), actions.indexOf("const rolloverTargetIds"))
  assert.match(restore, /roundAutoWalkoverIds\(tx, rankingId, start, end\)/)
  // A rodada é lida pela meia-noite local, como no Salvar: com a data UTC
  // (monthKey) e o servidor fora de UTC, o período cairia no mês anterior.
  assert.match(restore, /const \{ monthStart, monthKey \} = parseMonth\(referenceMonth\)/)
  assert.match(restore, /monthRange\(monthStart\)/)
  assert.doesNotMatch(actions, /monthRange\(monthKey\)/)
  assert.match(restore, /automatic_double_walkover_undone: true/)
  assert.match(restore, /autoWalkoversUndone/)
  const own = readFileSync(new URL("./auto-walkover.ts", import.meta.url), "utf8")
  assert.doesNotMatch(own, /path:/)
})

test("Desafios mostram o selo e o Ranking recebe a contagem (forma)", () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8")
  const challenges = read("../../app/api/challenges/route.ts")
  assert.match(challenges, /autoWalkoverChallengeIds\(\s*db,/)
  assert.match(challenges, /autoWalkover: autoWalkoverIds\.has\(challenge\.id\)/)
  const card = read("../../components/challenges/ChallengeCard.tsx")
  assert.match(card, /label="W\.O\. automático"/)
  assert.match(card, /Sem resultado no fechamento da rodada\./)
  const players = read("../../app/api/rankings/[id]/players/route.ts")
  assert.match(players, /autoWalkovers:\s+canManage && monthSaved/)
})
