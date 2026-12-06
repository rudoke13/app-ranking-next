import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { describeAdminAction } from "./admin-action-text"

// 6.3 (spec 2026-12-04-blocos-6-7): as regras de cada categoria são editadas em
// Admin → Configurações → Categorias.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

test("rota da categoria: aceita as 4 regras com limites e exige a posição do acesso (forma)", () => {
  const route = read("../../app/api/admin/rankings/[id]/route.ts")
  assert.match(route, /challengeRange: z\.number\(\)\.int\(\)\.min\(1\)\.max\(50\)\.optional\(\)/)
  assert.match(route, /hasAccessChallenge: z\.boolean\(\)\.optional\(\)/)
  assert.match(route, /accessFromPosition: z\.number\(\)\.int\(\)\.min\(1\)\.max\(999\)\.nullable\(\)\.optional\(\)/)
  assert.match(route, /inCloseAll: z\.boolean\(\)\.optional\(\)/)
  assert.match(route, /"Informe a posição do acesso\."/)
  for (const key of ["challengeRange: ranking.challenge_range", "hasAccessChallenge: ranking.has_access_challenge", "accessFromPosition: ranking.access_from_position", "inCloseAll: ranking.in_close_all"]) {
    assert.ok(route.includes(key), `PATCH devolve ${key}`)
  }
  const list = read("../../app/api/admin/rankings/route.ts")
  for (const key of ["challengeRange: ranking.challenge_range", "hasAccessChallenge: ranking.has_access_challenge", "accessFromPosition: ranking.access_from_position", "inCloseAll: ranking.in_close_all"]) {
    assert.ok(list.includes(key), `GET devolve ${key}`)
  }
})

test("tela Categorias: as regras com nomes claros (forma)", () => {
  const page = read("../../app/(app)/admin/configuracoes/page.tsx")
  for (const text of ["Alcance do desafio", "Desafio de acesso", "a partir da posição", "Entra no “Fechar todas”", "Regras da categoria"]) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
})

test("histórico: a edição das regras diz quais campos mudaram", () => {
  const text = describeAdminAction({
    action: "category_edited",
    details: { name: "Masculino Geral", fields: ["challenge_range", "access_from_position", "in_close_all", "has_access_challenge"] },
    ranking: "Masculino Geral",
  } as never)
  assert.deepEqual(text.lines, ["campos: alcance do desafio, posição do acesso, Fechar todas, desafio de acesso"])
})
