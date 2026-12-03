import SectionTitle from "@/components/app/SectionTitle"
import RegulamentoView from "@/components/regulamento/RegulamentoView"
import { getSessionFromCookies } from "@/lib/auth/session"
import { parseRegulamento, sectionsForRole } from "@/lib/regulamento/parse"
import { readRegulamentoMarkdown } from "@/lib/regulamento/source"

export default async function RegulamentoPage() {
  const [session, markdown] = await Promise.all([
    getSessionFromCookies(),
    readRegulamentoMarkdown(),
  ])
  const regulamento = markdown ? parseRegulamento(markdown) : null

  return (
    <div className="space-y-6">
      <SectionTitle title="Regulamento" subtitle="Regras do ranking" />
      {regulamento ? (
        <RegulamentoView
          regulamento={regulamento}
          sections={sectionsForRole(regulamento.sections, session?.role ?? "player")}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Regulamento indisponível no momento.
        </p>
      )}
    </div>
  )
}
