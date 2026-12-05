import type { Role } from "@/lib/auth/types"

// Leitor do docs/REGULAMENTO-RANKING.md para a página /regulamento. Entende o que o
// regulamento usa: título (#), seções numeradas (##), subitens (###), parágrafos,
// listas (- e 1.), listas dentro de listas, tabela, **negrito** e `código`. O que
// não reconhece vira texto comum, nunca some.

export type InlinePart = { text: string; bold?: boolean; code?: boolean }
export type ListItem = { text: string; children: ListBlock[] }
// start: número do primeiro item de uma lista numerada, como está no documento.
export type ListBlock = { type: "list"; ordered: boolean; start?: number; items: ListItem[] }
export type Block =
  | { type: "paragraph"; text: string }
  | ListBlock
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "subheading"; text: string; id: string }
export type Section = { number: number | null; title: string; id: string; blocks: Block[] }
export type Regulamento = { title: string; intro: Block[]; sections: Section[] }

// Seções que só admin e colaborador veem: 8 (passo a passo do admin). A 10 (pontos a
// confirmar) saiu em 05/12/2026: os pontos foram para o corpo do regulamento.
export const ADMIN_ONLY_SECTIONS = [8]

const LIST_ITEM = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/
const indentOf = (line: string) => line.length - line.trimStart().length
const isBlank = (line: string) => !line.trim()
const isHeading = (line: string) => /^#{1,3}\s/.test(line)
const isTableRow = (line: string) => line.trimStart().startsWith("|")

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

export function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = []
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) parts.push({ text: text.slice(last, index) })
    if (match[1] !== undefined) parts.push({ text: match[1], bold: true })
    else parts.push({ text: match[2], code: true })
    last = index + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

const parseList = (lines: string[], start: number, indent: number): [ListBlock, number] => {
  const firstNumber = LIST_ITEM.exec(lines[start])?.[2]
  const ordered = Boolean(firstNumber)
  const items: ListItem[] = []
  let index = start
  while (index < lines.length) {
    const line = lines[index]
    if (isBlank(line)) {
      // A lista continua depois da linha em branco só se vier outro item dela.
      let next = index + 1
      while (next < lines.length && isBlank(lines[next])) next += 1
      const following = next < lines.length ? LIST_ITEM.exec(lines[next]) : null
      if (following && following[1].length >= indent && items.length) {
        index = next
        continue
      }
      break
    }
    const match = LIST_ITEM.exec(line)
    if (!match) {
      // Linha recuada sem marcador: continuação do item anterior.
      if (items.length && indentOf(line) > indent && !isHeading(line.trim())) {
        items[items.length - 1].text += ` ${line.trim()}`
        index += 1
        continue
      }
      break
    }
    const lineIndent = match[1].length
    if (lineIndent < indent) break
    if (lineIndent > indent && items.length) {
      const [child, next] = parseList(lines, index, lineIndent)
      items[items.length - 1].children.push(child)
      index = next
      continue
    }
    if (Boolean(match[2]) !== ordered && items.length) break
    items.push({ text: match[3].trim(), children: [] })
    index += 1
  }
  const list: ListBlock = { type: "list", ordered, items }
  if (ordered) list.start = Number(firstNumber)
  return [list, index]
}

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim())

const isSeparatorRow = (cells: string[]) => cells.every((cell) => /^:?-{3,}:?$/.test(cell))

export function parseRegulamento(markdown: string): Regulamento {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n")
  let title = ""
  const intro: Block[] = []
  const sections: Section[] = []
  let blocks = intro
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (isBlank(line)) {
      index += 1
      continue
    }

    const h1 = /^#\s+(.+)$/.exec(line)
    if (h1 && !title) {
      title = h1[1].trim()
      index += 1
      continue
    }

    const h2 = /^##\s+(.+)$/.exec(line)
    if (h2) {
      const raw = h2[1].trim()
      // "## 8. Título" ou "## 8 Título": o número decide quem vê a seção.
      const numbered = /^(\d+)\.?\s+(.*)$/.exec(raw)
      const number = numbered ? Number(numbered[1]) : null
      const section: Section = {
        number,
        title: numbered ? numbered[2].trim() : raw,
        id: number !== null ? `secao-${number}` : `secao-${slug(raw)}`,
        blocks: [],
      }
      sections.push(section)
      blocks = section.blocks
      index += 1
      continue
    }

    const h3 = /^###\s+(.+)$/.exec(line)
    if (h3) {
      const raw = h3[1].trim()
      const numbered = /^(\d+(?:\.\d+)*)\.?\s/.exec(raw)
      blocks.push({
        type: "subheading",
        text: raw,
        id: numbered ? `item-${numbered[1].replace(/\./g, "-")}` : `item-${slug(raw)}`,
      })
      index += 1
      continue
    }

    if (isTableRow(line)) {
      const rows: string[][] = []
      while (index < lines.length && isTableRow(lines[index])) {
        const cells = cellsOf(lines[index])
        if (!isSeparatorRow(cells)) rows.push(cells)
        index += 1
      }
      blocks.push({ type: "table", header: rows[0] ?? [], rows: rows.slice(1) })
      continue
    }

    if (LIST_ITEM.test(line)) {
      const [list, next] = parseList(lines, index, indentOf(line))
      blocks.push(list)
      index = next
      continue
    }

    const paragraph: string[] = []
    while (
      index < lines.length &&
      !isBlank(lines[index]) &&
      !isHeading(lines[index]) &&
      !isTableRow(lines[index]) &&
      !LIST_ITEM.test(lines[index])
    ) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    if (!paragraph.length) {
      // Linha que nenhuma regra acima consumiu (ex.: um segundo "# título").
      paragraph.push(line.replace(/^#+\s*/, "").trim())
      index += 1
    }
    blocks.push({ type: "paragraph", text: paragraph.join(" ") })
  }

  return { title, intro, sections }
}

export function sectionsForRole(sections: Section[], role: Role): Section[] {
  if (role === "admin" || role === "collaborator") return sections
  return sections.filter(
    (section) => section.number === null || !ADMIN_ONLY_SECTIONS.includes(section.number)
  )
}
