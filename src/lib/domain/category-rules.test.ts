import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"

import { CATEGORY_RULES_SELECT, categoryAccessFrom, categoryChallengeRange } from "./category-rules"
import { closeAllTargets } from "./round-schedule"

// 6.3 (spec 2026-12-04-blocos-6-7): as regras de cada categoria vêm das colunas
// de `rankings`, não mais do slug.

test("acesso: só com o desafio de acesso ligado e a posição preenchida", () => {
  assert.equal(categoryAccessFrom({ has_access_challenge: true, access_from_position: 30 }), 30)
  assert.equal(categoryAccessFrom({ has_access_challenge: false, access_from_position: 30 }), null)
  assert.equal(categoryAccessFrom({ has_access_challenge: true, access_from_position: null }), null)
  assert.equal(categoryAccessFrom(null), null)
  assert.equal(categoryAccessFrom(undefined), null)
})

test("alcance do desafio: o da categoria; vazio ou inválido vale 10", () => {
  assert.equal(categoryChallengeRange({ challenge_range: 12 }), 12)
  assert.equal(categoryChallengeRange({ challenge_range: 0 }), 10)
  assert.equal(categoryChallengeRange(null), 10)
  assert.equal(categoryChallengeRange(undefined), 10)
})

test("select das regras pede as 4 colunas", () => {
  assert.deepEqual(CATEGORY_RULES_SELECT, {
    challenge_range: true,
    has_access_challenge: true,
    access_from_position: true,
    in_close_all: true,
  })
})

test("Fechar todas: a categoria atual e as marcadas, sem repetir", () => {
  const rankings = [
    { id: 1, name: "Masculino Geral", in_close_all: true },
    { id: 2, name: "Feminino A", in_close_all: true },
    { id: 3, name: "Master 45+", in_close_all: true },
    { id: 4, name: "Feminino B", in_close_all: false },
  ]
  assert.deepEqual(closeAllTargets(rankings, 2).map((item) => item.name), ["Feminino A", "Masculino Geral", "Master 45+"])
  assert.deepEqual(closeAllTargets(rankings, 4).map((item) => item.name), ["Feminino B", "Masculino Geral", "Feminino A", "Master 45+"])
})

test("nenhuma regra lê mais o slug nem o alcance fixo (forma)", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const files = (path: string): string[] => {
    const full = join(root, path)
    if (statSync(full).isFile()) return /\.(ts|tsx)$/.test(full) && !/\.test\.tsx?$/.test(full) ? [full] : []
    return readdirSync(full).flatMap((name) => files(join(path, name)))
  }
  const found: string[] = []
  for (const file of files(".")) {
    const code = readFileSync(file, "utf8")
    for (const word of ["ranking-masculino", "ranking-master-45", "accessEntryRules", "CLOSE_ALL_SLUGS", "getAccessThreshold", "maxPositionsUp()", "rankingConfig.maxPositionsUp"]) {
      if (code.includes(word)) found.push(`${file.slice(root.length)}: ${word}`)
    }
  }
  assert.deepEqual(found, [])
})
