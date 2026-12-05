import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Fechar rodada marca o ponto azul (spec 2026-12-04-blocos-6-7-design.md, A2).
const source = readFileSync(new URL("./round-actions.ts", import.meta.url), "utf8")
const close = source.slice(source.indexOf("export async function closeRound("), source.indexOf("export async function updateSavedMonthOrder("))

test("Fechar avalia o ponto azul antes de fechar e grava depois, antes de abrir a próxima", () => {
  const evaluate = close.indexOf("evaluateBluePointAfterRound(")
  const transaction = close.indexOf("await db.$transaction(")
  const persist = close.indexOf("persistBluePointEvaluation(")
  const open = close.indexOf("return openDueRounds(")
  assert.ok(evaluate > 0 && evaluate < transaction, "avalia antes da transação (o acesso ainda está marcado)")
  assert.ok(persist > transaction && persist < open, "grava depois de fechar e antes de abrir a próxima")
})

test("Fechar mantém o ajuste manual feito depois do Salvar", () => {
  const helper = source.slice(source.indexOf("const manualBlueAfterSave = async"), source.indexOf("const evaluateBluePoints = async"))
  assert.match(helper, /action: "blue_point_set"/)
  assert.match(helper, /created_at: \{ gt: /)
  assert.match(close, /withoutManualChanges\(/)
})

// Achado no teste completo (Envio 1): o Modo edição depois do Salvar recalculava
// o ponto azul e desfazia o que o admin deu ou tirou à mão. O ajuste manual vale
// até o próximo Salvar (A1); Modo edição e Fechar mantêm.
test("Modo edição depois do Salvar mantém o ponto azul mexido à mão", () => {
  const reevaluate = source.slice(source.indexOf("export async function reevaluateSavedMonthBluePoints("))
  assert.match(reevaluate, /await manualBlueAfterSave\(/)
  assert.match(reevaluate, /withoutManualChanges\(/)
  assert.match(close, /await manualBlueAfterSave\(/)
})
