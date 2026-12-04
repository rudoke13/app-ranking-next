import assert from "node:assert/strict"
import { test } from "node:test"

import { appWallTime } from "@/lib/app-month"

import { noRoundText } from "./no-round-text"

// Spec 2026-12-04-rodadas-independentes-design.md (R9): sem rodada aberta na
// categoria, Ranking, Início e Desafios mostram a próxima ou "Nenhuma rodada
// programada".

const NOW = appWallTime(2026, 12, 10, 12, 0)

test("sem rodada aberta: mostra a próxima com dia e hora", () => {
  assert.deepEqual(
    noRoundText({ label: "1ª rodada de 2027 · fevereiro", opensAt: appWallTime(2027, 1, 28, 7, 0).toISOString() }, NOW),
    { title: "Sem rodada aberta", description: "Próxima: 1ª rodada de 2027 · fevereiro, abre em 28/01 às 07:00" }
  )
})

test("sem rodada aberta e nada programado", () => {
  assert.deepEqual(noRoundText(null, NOW), {
    title: "Sem rodada aberta",
    description: "Nenhuma rodada programada.",
  })
})

test("próxima com a data de abrir já passada (esperando ou atrasada): abre em breve", () => {
  assert.deepEqual(
    noRoundText({ label: "1ª rodada de 2027 · fevereiro", opensAt: appWallTime(2026, 12, 1, 7, 0).toISOString() }, NOW),
    { title: "Sem rodada aberta", description: "Próxima: 1ª rodada de 2027 · fevereiro, abre em breve." }
  )
})
