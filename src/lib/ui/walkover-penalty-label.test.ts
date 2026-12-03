import assert from "node:assert/strict"
import { test } from "node:test"

import { penaltyHeaderPill, penaltyMonthPill } from "./walkover-penalty-label"

test("mês salvo: perdeu as posições", () => {
  assert.deepEqual(
    penaltyMonthPill({ positions: 10, reasons: ["consecutive"], status: "applied" }),
    { label: "Perdeu 10 posições (2 seguidos)", tone: "danger" }
  )
  assert.deepEqual(
    penaltyHeaderPill({ positions: 10, monthLabel: "Novembro de 2026", reasons: ["year"], status: "applied" }),
    { label: "Perdeu 10 posições em novembro de 2026", tone: "danger" }
  )
})

test("mês ainda não salvo: avisa que vai perder", () => {
  assert.deepEqual(
    penaltyMonthPill({ positions: 10, reasons: ["consecutive", "year"], status: "pending" }),
    {
      label: "Vai perder 10 posições quando o ranking do mês for atualizado (2 seguidos e 3 no ano)",
      tone: "warning",
    }
  )
  assert.deepEqual(
    penaltyHeaderPill({ positions: 10, monthLabel: "Fevereiro de 2027", reasons: ["consecutive"], status: "pending" }),
    { label: "Vai perder 10 posições em fevereiro de 2027", tone: "warning" }
  )
})

test("sem penalidade", () => {
  const none = { label: "Sem penalidade", tone: "neutral" }
  assert.deepEqual(penaltyMonthPill({ positions: 10, reasons: [], status: null }), none)
  assert.deepEqual(penaltyHeaderPill({ positions: 10, monthLabel: null, reasons: [], status: null }), none)
})
