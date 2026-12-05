import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { calcularRankingDoMes } from "../domain/month-ranking"
import type { RankingRoundEvent } from "../domain/ranking-round-processor"
import { ADMIN_ONLY_SECTIONS, parseInline, parseRegulamento, sectionsForRole, type ListBlock } from "./parse"

// O regulamento de verdade, o mesmo que a página mostra.
const markdown = fs.readFileSync(path.join(process.cwd(), "docs", "REGULAMENTO-RANKING.md"), "utf8")
const regulamento = parseRegulamento(markdown)
const section = (number: number) => regulamento.sections.find((item) => item.number === number)!

test("lê as 9 seções do regulamento, com número e título", () => {
  assert.equal(regulamento.title, "Regulamento do Ranking TCC")
  assert.deepEqual(
    regulamento.sections.map((item) => item.number),
    [1, 2, 3, 4, 5, 6, 7, 8, 9]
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
  assert.equal(list.items.length, 7)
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

test("jogador não vê a seção 8; admin e colaborador veem tudo", () => {
  const numbers = (role: Parameters<typeof sectionsForRole>[1]) =>
    sectionsForRole(regulamento.sections, role).map((item) => item.number)
  assert.deepEqual(numbers("player"), [1, 2, 3, 4, 5, 6, 7, 9])
  assert.deepEqual(numbers("member"), [1, 2, 3, 4, 5, 6, 7, 9])
  assert.deepEqual(numbers("admin"), [1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.deepEqual(numbers("collaborator"), [1, 2, 3, 4, 5, 6, 7, 8, 9])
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
test("a seção só do admin é a 8; a seção 10 (pontos a confirmar) saiu", () => {
  assert.deepEqual(ADMIN_ONLY_SECTIONS, [8])
  assert.equal(section(8).title, "Como o admin fecha a rodada")
  assert.equal(regulamento.sections.some((item) => item.number === 10), false)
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

// Bloco 7 (spec 2026-12-04-blocos-6-7, Parte D): os pontos decididos no texto.
test("regulamento: 1 jogo por rodada, rodadas seguidas, ponto azul e W.O.", () => {
  assert.match(markdown, /no máximo 1 jogo por rodada/)
  assert.match(markdown, /Vale também para o desafio criado pelo admin e para o desafio de volta da licença\./)
  assert.match(markdown, /Novembro e fevereiro são seguidas/)
  assert.match(markdown, /2 rodadas seguidas/)
  assert.match(markdown, /a contagem recomeça/)
  assert.match(markdown, /Quem estava de licença ou teve o jogo de volta da licença na rodada não perde por não usar\./)
  assert.match(markdown, /lista do início da rodada/)
  assert.match(markdown, /no momento em que o desafio foi criado/)
  assert.match(markdown, /o 12º termina em 19º/)
  assert.match(markdown, /o 16º termina em 16º, o 27º em 17º e o 17º em 18º/)
  assert.match(markdown, /Se houver menos de 10 jogadores abaixo, ele vai para o último lugar\./)
  assert.match(markdown, /não zera/)
  assert.match(markdown, /W\.O\. justificado/)
  assert.match(markdown, /Feminino B/)
  assert.doesNotMatch(markdown, /Pontos a confirmar/)
  assert.doesNotMatch(markdown, /1 posição abaixo do seu limite/)
  assert.doesNotMatch(markdown, /2 meses seguidos/)
})

// Os exemplos escritos são o que o app calcula (decisão do usuário: o texto
// segue o app). 30 jogadores; o id do jogador é 1000 + a posição de início.
const id = (position: number) => 1000 + position
const finalPositions = (events: Array<[number, number, RankingRoundEvent["result"]]>) => {
  const players = Array.from({ length: 30 }, (_, index) => index + 1)
  const result = calcularRankingDoMes({
    start: players.map((position) => ({ userId: id(position), position })),
    members: players.map((position) => ({ userId: id(position), membershipId: id(position), isSuspended: false, position })),
    events: events.map(([challenger, challenged, outcome]) => ({
      challengerId: id(challenger),
      challengedId: id(challenged),
      result: outcome,
      isAccess: false,
      challengerSnapshot: challenger,
      challengedSnapshot: challenged,
    })),
    penalizedUserIds: [],
    maxPositionsUp: 10,
  })
  return (position: number) => result.active.indexOf(id(position)) + 1
}

test("exemplos do regulamento batem com o cálculo do app", () => {
  // 7.4: o 12º desafiou 8 acima e o 13º 7 acima; os dois perderam.
  const limit = finalPositions([[12, 4, "challenger_loss"], [13, 6, "challenger_loss"]])
  assert.deepEqual([limit(12), limit(13)], [19, 20])
  // 7.5, 1º exemplo: o 16º desafiou o 15º e perdeu; o 27º venceu o 17º.
  const first = finalPositions([[16, 15, "challenger_loss"], [27, 17, "challenger_win"]])
  assert.deepEqual([first(16), first(27), first(17)], [16, 17, 18])
  // 7.5, 2º exemplo: o 7º desafiou o 3º e perdeu; o 11º venceu o 10º. O vencedor termina na frente.
  const second = finalPositions([[7, 3, "challenger_loss"], [11, 10, "challenger_win"]])
  assert.ok(second(11) < second(7))
  // 7.6, exceção: o 2º perdeu para o 1º; o 5º venceu o 3º. Fica 1º, 2º, 5º, 3º.
  const exception = finalPositions([[2, 1, "challenger_loss"], [5, 3, "challenger_win"]])
  assert.deepEqual([exception(1), exception(2), exception(5), exception(3)], [1, 2, 3, 4])
})
