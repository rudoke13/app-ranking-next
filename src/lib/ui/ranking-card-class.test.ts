import assert from "node:assert/strict"
import { test } from "node:test"

import { playerCardClassName, rankingRowActions, rankingRowTone } from "./ranking-card-class"

// Revisão final do 2.3 (meses anteriores).

const classes = (value: string) => value.split(/\s+/).filter(Boolean)
const blueRow = "bg-sky-100 border-sky-400/70 ring-1 ring-sky-300/60 dark:border-sky-400/60"

test("destaque de 2 s vence a cor da linha selecionada e a do ponto azul", () => {
  const value = classes(
    playerCardClassName({ base: blueRow, isSelected: true, isDragging: false, isHighlighted: true })
  )
  for (const expected of ["ring-2", "ring-primary", "border-primary", "dark:border-primary"]) {
    assert.ok(value.includes(expected), expected)
  }
  for (const gone of ["ring-primary/40", "border-primary/60", "ring-sky-300/60", "border-sky-400/70", "dark:border-sky-400/60", "ring-1"]) {
    assert.ok(!value.includes(gone), gone)
  }
})

test("sem destaque, a linha fica como antes (selecionada, azul ou sem anel)", () => {
  const selected = classes(playerCardClassName({ base: "bg-white", isSelected: true, isDragging: false, isHighlighted: false }))
  assert.ok(selected.includes("ring-primary/40") && selected.includes("border-primary/60"))
  const blue = classes(playerCardClassName({ base: blueRow, isSelected: false, isDragging: false, isHighlighted: false }))
  // o anel azul continua (a classe ring-0 vem junto, como antes; o CSS mantém o ring-1)
  assert.ok(blue.includes("ring-1") && blue.includes("ring-sky-300/60"))
})

test("mês passado é só consulta: sem Desafiar e sem Editar", () => {
  assert.deepEqual(rankingRowActions({ canManage: true, editing: false, isPastMonth: true, hasOpenRound: true }), {
    challenge: false,
    adminEdit: false,
  })
  assert.deepEqual(rankingRowActions({ canManage: true, editing: false, isPastMonth: false, hasOpenRound: true }), {
    challenge: true,
    adminEdit: true,
  })
  assert.deepEqual(rankingRowActions({ canManage: true, editing: true, isPastMonth: false, hasOpenRound: true }), {
    challenge: false,
    adminEdit: false,
  })
  assert.deepEqual(rankingRowActions({ canManage: false, editing: false, isPastMonth: false, hasOpenRound: true }), {
    challenge: true,
    adminEdit: false,
  })
})

test("linhas do Ranking: alternadas nas cores do tema; ponto azul mais escuro com borda azul no escuro", () => {
  const even = rankingRowTone({ index: 0, isBluePoint: false })
  const odd = rankingRowTone({ index: 1, isBluePoint: false })
  const blue = rankingRowTone({ index: 0, isBluePoint: true })
  assert.match(even, /(^| )bg-sky-50\/80( |$)/)
  assert.match(even, /(^| )dark:bg-card( |$)/)
  assert.match(odd, /(^| )bg-white( |$)/)
  assert.match(odd, /(^| )dark:bg-muted( |$)/)
  assert.match(blue, /(^| )bg-sky-100( |$)/)
  assert.match(blue, /(^| )dark:bg-\[#1a2328\]( |$)/)
  assert.match(blue, /(^| )dark:border-primary( |$)/)
  assert.doesNotMatch(`${even} ${odd} ${blue}`, /slate-|sky-900/)
})

// R9 (spec 2026-12-04-rodadas-independentes): sem rodada aberta, as posições de
// hoje aparecem sem o botão Desafiar; o admin ainda edita o jogador.
test("sem rodada aberta: sem Desafiar", () => {
  assert.deepEqual(
    rankingRowActions({ canManage: true, editing: false, isPastMonth: false, hasOpenRound: false }),
    { challenge: false, adminEdit: true }
  )
  assert.deepEqual(
    rankingRowActions({ canManage: false, editing: false, isPastMonth: false, hasOpenRound: false }),
    { challenge: false, adminEdit: false }
  )
})
