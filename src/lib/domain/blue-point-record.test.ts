import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { blueRecordReason, blueRecordRows, manualRecordAction, restoredBlueFlags } from "./blue-point-record"

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8")

// Trecho de uma função: do "export async function nome(" até a próxima função exportada.
const functionBody = (source: string, name: string) => {
  const start = source.indexOf(`export async function ${name}(`)
  assert.ok(start >= 0, `função ${name} não encontrada`)
  const next = source.indexOf("\nexport ", start + 1)
  return source.slice(start, next < 0 ? undefined : next)
}

test("motivo gravado: sem avaliação ou não habilitado é manual", () => {
  assert.equal(blueRecordReason(undefined), "manual")
  assert.equal(blueRecordReason({ enabled: true, locked: true }), "no_reachable_opponent")
  assert.equal(blueRecordReason({ enabled: true, locked: false }), "consecutive_challenges")
  assert.equal(blueRecordReason({ enabled: false, locked: false }), "manual")
})

test("linhas da abertura: só quem tem a marca, sem repetir quem já tem linha no mês", () => {
  const rows = blueRecordRows({
    flaggedUserIds: [10, 20, 30, 40],
    items: [
      { userId: 10, enabled: true, locked: false },
      { userId: 20, enabled: true, locked: true },
      { userId: 30, enabled: false, locked: false },
      { userId: 50, enabled: true, locked: false },
    ],
    existingUserIds: new Set([40]),
  })
  assert.deepEqual(rows, [
    { user_id: 10, reason: "consecutive_challenges" },
    { user_id: 20, reason: "no_reachable_opponent" },
    { user_id: 30, reason: "manual" },
  ])
})

test("admin troca o ponto azul: grava ou apaga só com a rodada aberta, ainda sem Salvar, a partir de fev/2027", () => {
  const open = { roundMonth: "2027-02", saved: false }
  assert.equal(manualRecordAction({ before: false, after: true, ...open }), "create")
  assert.equal(manualRecordAction({ before: true, after: false, ...open }), "delete")
  assert.equal(manualRecordAction({ before: true, after: true, ...open }), null)
  assert.equal(manualRecordAction({ before: false, after: true, roundMonth: "2027-02", saved: true }), null)
  assert.equal(manualRecordAction({ before: false, after: true, roundMonth: null, saved: false }), null)
  assert.equal(manualRecordAction({ before: false, after: true, roundMonth: "2026-11", saved: false }), null)
})

test("Restaurar: marca quem tem linha no mês, tira dos outros; sem adversário volta travado", () => {
  const flags = restoredBlueFlags([1, 2, 3], [
    { user_id: 1, reason: "consecutive_challenges" },
    { user_id: 2, reason: "no_reachable_opponent" },
  ])
  assert.deepEqual([...flags.entries()], [
    [1, { is_blue_point: true, is_locked: false }],
    [2, { is_blue_point: true, is_locked: true }],
    [3, { is_blue_point: false, is_locked: false }],
  ])
})

test("as duas aberturas gravam o registro depois da volta da licença", () => {
  const source = read("src/lib/domain/round-lifecycle.ts")
  for (const name of ["openDueRounds", "openRoundNow"]) {
    const body = functionBody(source, name)
    const afterReturns = body.indexOf("await afterLicenseReturns(")
    const record = body.indexOf("await recordRoundBluePoints(")
    assert.ok(afterReturns >= 0, `${name}: afterLicenseReturns`)
    assert.ok(record > afterReturns, `${name}: recordRoundBluePoints depois de afterLicenseReturns`)
  }
})

test("Restaurar devolve a marcação dentro da transação", () => {
  const body = functionBody(read("src/lib/domain/round-actions.ts"), "restoreMonth")
  const transaction = body.indexOf("await db.$transaction(")
  assert.ok(transaction >= 0)
  assert.ok(body.indexOf("await restoreRoundBluePoints(tx, rankingId, monthKey)") > transaction)
})

test("rota de usuários grava ou apaga a linha manual na mesma transação", () => {
  const route = read("src/app/api/admin/users/[id]/route.ts")
  assert.match(route, /await syncManualBlueRecord\(tx, \{/)
  const record = read("src/lib/domain/blue-point-record.ts")
  assert.match(record, /blue_point_history\.deleteMany\(/)
  assert.match(record, /reason: "manual"/)
  assert.match(record, /snapshot_type: "end"/)
  assert.match(record, /skipDuplicates: true/)
})
