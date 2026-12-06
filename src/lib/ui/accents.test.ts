import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"

// Acentos que faltavam nas telas do admin (spec 2026-12-04-blocos-6-7, 6.8):
// fora de comentários, nenhum destes textos.
const root = fileURLToPath(new URL("../../", import.meta.url))
const TARGETS = [
  "app/(app)/admin",
  "components/admin",
  "components/ranking/RankingList.tsx",
  "app/api",
  "components/profile/ProfileForm.tsx",
]
const FORBIDDEN = [
  "nao ",
  "não e ",
  "Não e ",
  "estao",
  "serao",
  " e permitido",
  " e possivel",
  "Licenca",
  "Vinculos",
  "permissoes",
  "Mudancas de posicao",
  "Mudanca",
  "mudanca",
  "lancado",
  "vao para o fim",
  "Mes de referencia",
  "Beneficio",
  "beneficio",
  "adversario",
  "Icone",
  "Previa ",
  "\"Publica\"",
]

const files = (path: string): string[] => {
  const full = join(root, path)
  if (statSync(full).isFile()) return /\.(ts|tsx)$/.test(full) && !/\.test\.tsx?$/.test(full) ? [full] : []
  return readdirSync(full).flatMap((name) => files(join(path, name)))
}

// Tira comentários de linha e de bloco (o suficiente para estes arquivos).
const withoutComments = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|[^:"'`])\/\/.*$/, "$1"))
    .join("\n")

test("telas do admin sem texto sem acento", () => {
  const found: string[] = []
  for (const target of TARGETS) {
    for (const file of files(target)) {
      const code = withoutComments(readFileSync(file, "utf8"))
      for (const word of FORBIDDEN) {
        if (code.includes(word)) {
          found.push(`${file.slice(root.length)}: "${word}"`)
        }
      }
    }
  }
  assert.deepEqual(found, [])
})
