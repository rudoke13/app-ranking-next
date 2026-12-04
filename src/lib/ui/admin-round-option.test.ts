import assert from "node:assert/strict"
import { test } from "node:test"

import { adminRoundOptionLabel } from "./admin-round-option"

// Seletor "Rodada" do painel do admin no Ranking (spec 2026-12-04, R9): sem
// rodada aberta, o mês de hoje é "Agora", não uma rodada que não existe.

test("rodada aberta: nome da rodada + (aberta)", () => {
  assert.equal(
    adminRoundOptionLabel({
      value: "2027-02",
      liveMonth: "2027-02",
      openRoundMonth: "2027-02",
      roundLabel: "1ª rodada de 2027 · fevereiro",
      fallback: "Fevereiro 2027",
    }),
    "1ª rodada de 2027 · fevereiro (aberta)"
  )
})

test("sem rodada aberta: o mês de hoje vira 'Agora (sem rodada aberta)'", () => {
  assert.equal(
    adminRoundOptionLabel({ value: "2026-12", liveMonth: "2026-12", openRoundMonth: null, fallback: "Dezembro 2026" }),
    "Agora (sem rodada aberta)"
  )
  // Mesmo quando a rodada daquele mês já fechou.
  assert.equal(
    adminRoundOptionLabel({
      value: "2026-12",
      liveMonth: "2026-12",
      openRoundMonth: null,
      roundLabel: "10ª rodada de 2026 · dezembro",
      fallback: "Dezembro 2026",
    }),
    "Agora (sem rodada aberta)"
  )
})

test("rodadas passadas: nome da rodada, ou o mês quando não há rodada", () => {
  const base = { liveMonth: "2026-12", openRoundMonth: null }
  assert.equal(
    adminRoundOptionLabel({ ...base, value: "2026-11", roundLabel: "10ª rodada de 2026 · novembro", fallback: "Novembro 2026" }),
    "10ª rodada de 2026 · novembro"
  )
  assert.equal(adminRoundOptionLabel({ ...base, value: "2026-05", fallback: "Maio 2026" }), "Maio 2026")
})
