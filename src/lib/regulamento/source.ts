import { readFile } from "node:fs/promises"
import path from "node:path"

// O texto da página /regulamento é o próprio docs/REGULAMENTO-RANKING.md. No build
// publicado (output: "standalone") o arquivo vai junto pelo outputFileTracingIncludes
// do next.config.ts.
export const REGULAMENTO_PATH = path.join(process.cwd(), "docs", "REGULAMENTO-RANKING.md")

export async function readRegulamentoMarkdown(): Promise<string | null> {
  try {
    return await readFile(REGULAMENTO_PATH, "utf8")
  } catch (error) {
    console.error("[regulamento] arquivo não encontrado", error)
    return null
  }
}
