import assert from "node:assert/strict"
import { test } from "node:test"

import { windowOpensLabel } from "./window-label"

const HOUR = 3_600_000
// 01/02/2027 às 07:00 em Brasília.
const opensAt = new Date("2027-02-01T10:00:00Z").getTime()

test("faltando mais de 24 h mostra a data e a hora no fuso do app", () => {
  assert.equal(
    windowOpensLabel("Desafios livres", opensAt, opensAt - 24 * HOUR - 1_000),
    "Desafios livres abrem em 01/02 às 07:00"
  )
  assert.equal(
    windowOpensLabel("Ponto azul", opensAt, opensAt - 30 * 24 * HOUR),
    "Ponto azul abre em 01/02 às 07:00"
  )
})

test("faltando exatamente 24 h mostra a contagem", () => {
  assert.equal(windowOpensLabel("Desafios livres", opensAt, opensAt - 24 * HOUR), "Desafios livres em 24:00:00")
  assert.equal(windowOpensLabel("Ponto azul", opensAt, opensAt - 90_000), "Ponto azul em 01:30")
})

test("janela que já abriu não mostra nada", () => {
  assert.equal(windowOpensLabel("Desafios livres", opensAt, opensAt), null)
  assert.equal(windowOpensLabel("Ponto azul", opensAt, opensAt + HOUR), null)
})
