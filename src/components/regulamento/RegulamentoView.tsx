import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  parseInline,
  type Block,
  type ListBlock,
  type Regulamento,
  type Section,
} from "@/lib/regulamento/parse"

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, index) =>
        part.bold ? (
          <strong key={index} className="font-semibold text-foreground">
            {part.text}
          </strong>
        ) : part.code ? (
          <code key={index} className="rounded bg-muted px-1 py-0.5 text-xs">
            {part.text}
          </code>
        ) : (
          <span key={index}>{part.text}</span>
        )
      )}
    </>
  )
}

function List({ list }: { list: ListBlock }) {
  const Tag = list.ordered ? "ol" : "ul"
  return (
    <Tag
      start={list.ordered ? list.start : undefined}
      className={
        list.ordered
          ? "list-decimal space-y-1.5 pl-5 marker:text-muted-foreground"
          : "list-disc space-y-1.5 pl-5 marker:text-muted-foreground"
      }
    >
      {list.items.map((item, index) => (
        <li key={index} className="pl-1">
          <Inline text={item.text} />
          {item.children.map((child, childIndex) => (
            <div key={childIndex} className="mt-1.5">
              <List list={child} />
            </div>
          ))}
        </li>
      ))}
    </Tag>
  )
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p>
          <Inline text={block.text} />
        </p>
      )
    case "list":
      return <List list={block} />
    case "subheading":
      return (
        <h4 id={block.id} className="scroll-mt-20 pt-2 font-semibold text-foreground">
          {block.text}
        </h4>
      )
    case "table":
      return (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[28rem] border-collapse text-left">
            <thead className="bg-muted/50">
              <tr>
                {block.header.map((cell, index) => (
                  <th key={index} className="px-3 py-2 font-semibold text-foreground">
                    <Inline text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t">
                  {row.map((cell, index) => (
                    <td key={index} className="px-3 py-2">
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

const sectionLabel = (section: Section) =>
  section.number !== null ? `${section.number}. ${section.title}` : section.title

export default function RegulamentoView({
  regulamento,
  sections,
}: {
  regulamento: Regulamento
  sections: Section[]
}) {
  return (
    <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
      {regulamento.intro.map((block, index) => (
        <BlockView key={index} block={block} />
      ))}

      <Card className="gap-3 py-4 shadow-none">
        <CardHeader className="px-4">
          <CardTitle className="text-base">Sumário</CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <ul className="space-y-1.5">
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="text-primary hover:underline">
                  {sectionLabel(section)}
                </a>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {sections.map((section) => (
        <Card key={section.id} id={section.id} className="scroll-mt-20 gap-3 py-4 shadow-none">
          <CardHeader className="px-4">
            <CardTitle className="text-base">{sectionLabel(section)}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 px-4">
            {section.blocks.map((block, index) => (
              <BlockView key={index} block={block} />
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
