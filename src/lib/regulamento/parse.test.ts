import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { parseInline, parseRegulamento, sectionsForRole, type ListBlock } from "./parse"

// O regulamento de verdade, o mesmo que a página mostra.
const markdown = fs.readFileSync(path.join(process.cwd(), "docs", "REGULAMENTO-RANKING.md"), "utf8")
const regulamento = parseRegulamento(markdown)
const section = (number: number) => regulamento.sections.find((item) => item.number === number)!

test("lê as 10 seções do regulamento, com número e título", () => {
  assert.equal(regulamento.title, "Regulamento do Ranking TCC")
  assert.deepEqual(
    regulamento.sections.map((item) => item.number),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  )
  assert.equal(section(1).title, "Categorias e limites")
  assert.equal(section(1).id, "secao-1")
})

test("tabela de categorias com 4 linhas", () => {
  const table = section(1).blocks[0]
  assert.equal(table.type, "table")
  if (table.type !== "table") return
  assert.equal(table.header[0], "Categoria")
  assert.equal(table.rows.length, 4)
  assert.equal(table.rows[3][0], "Feminino B")
})

test("item numerado com sub-itens não quebra a lista", () => {
  const list = section(2).blocks[0] as ListBlock
  assert.equal(list.type, "list")
  assert.equal(list.ordered, true)
  assert.equal(list.items.length, 6)
  assert.equal(list.items[0].children.length, 1)
  assert.equal(list.items[0].children[0].items.length, 3)
  assert.equal(list.items[0].children[0].ordered, false)
  assert.equal(list.items[1].children.length, 0)
})

test("subitens 7.1 a 7.10 viram subtítulos", () => {
  const subheadings = section(7).blocks.filter((block) => block.type === "subheading")
  assert.deepEqual(
    subheadings.map((block) => (block.type === "subheading" ? block.id : "")),
    Array.from({ length: 10 }, (_, index) => `item-7-${index + 1}`)
  )
})

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, R9): o link
// "7.10" do "Por que mudou?" aponta para cá.
test("7.10 Volta da licença: quem volta e perde o desafio de volta não cai", () => {
  const blocks = section(7).blocks
  const at = blocks.findIndex((block) => block.type === "subheading" && block.id === "item-7-10")
  assert.ok(at >= 0)
  const heading = blocks[at]
  assert.equal(heading.type === "subheading" ? heading.text : "", "7.10. Volta da licença")
  const body = JSON.stringify(blocks.slice(at + 1))
  assert.match(body, /não cai/)
  assert.match(body, /abertura da próxima rodada/)
})

test("jogador não vê as seções 8 e 10; admin e colaborador veem tudo", () => {
  const numbers = (role: Parameters<typeof sectionsForRole>[1]) =>
    sectionsForRole(regulamento.sections, role).map((item) => item.number)
  assert.deepEqual(numbers("player"), [1, 2, 3, 4, 5, 6, 7, 9])
  assert.deepEqual(numbers("member"), [1, 2, 3, 4, 5, 6, 7, 9])
  assert.deepEqual(numbers("admin"), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.deepEqual(numbers("collaborator"), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})

test("linha fora do formato vira parágrafo, sem sumir", () => {
  const parsed = parseRegulamento("# T\n\n## 1. A\n\nTexto com *itálico* e [link](x).\n")
  assert.deepEqual(parsed.sections[0].blocks, [
    { type: "paragraph", text: "Texto com *itálico* e [link](x)." },
  ])
})

test("negrito e código no meio do texto", () => {
  assert.deepEqual(parseInline("a **b** c `d`"), [
    { text: "a " },
    { text: "b", bold: true },
    { text: " c " },
    { text: "d", code: true },
  ])
})

// Revisão de 03/12/2026: quem editar o .md não pode, sem perceber, mostrar ao
// jogador a parte do admin nem mudar os números dos itens.
test("as seções só do admin são mesmo a 8 e a 10", () => {
  assert.equal(section(8).title, "Como o admin fecha a rodada")
  assert.equal(section(10).title, "Pontos a confirmar")
})

test("seção sem ponto depois do número continua com o número", () => {
  const parsed = parseRegulamento("# T\n\n## 8 Como o admin fecha o mês\n\nTexto.\n")
  assert.equal(parsed.sections[0].number, 8)
  assert.equal(parsed.sections[0].title, "Como o admin fecha o mês")
  assert.deepEqual(sectionsForRole(parsed.sections, "player"), [])
})

test("lista numerada mantém o número do primeiro item", () => {
  const parsed = parseRegulamento("# T\n\n## 1. A\n\n5. cinco\n6. seis\n\nTexto no meio.\n\n7. sete\n\n- solto\n")
  const lists = parsed.sections[0].blocks.filter((block): block is ListBlock => block.type === "list")
  assert.deepEqual(
    lists.map((list) => list.start),
    [5, 7, undefined]
  )
})
