"use client"

import Link from "next/link"

import {
  ruleHref,
  type PositionChangeText,
  type RuleRef,
} from "@/lib/ui/position-change-text"
import { cn } from "@/lib/utils"

// Explicação da mudança de posição no mês (item 4; links das regras e limite de
// queda no item 2.4). Usada no histórico, no olhinho do Ranking e no Dashboard.

const RuleLinks = ({ rules }: { rules: RuleRef[] }) =>
  rules.length ? (
    <>
      {rules.map((rule) => (
        <Link
          key={rule}
          href={ruleHref(rule)}
          className="ml-1 whitespace-nowrap font-medium text-primary hover:underline"
        >
          Regra {rule} →
        </Link>
      ))}
    </>
  ) : null

const CrossedList = ({
  title,
  list,
  rule = null,
}: {
  title: string
  list: PositionChangeText["passedAhead"]
  rule?: RuleRef | null
}) => {
  if (!list.items.length) return null
  return (
    <div>
      <p className="font-medium text-foreground">{title}</p>
      <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
        {list.items.map((item, index) => (
          <li key={`${index}-${item}`}>{item}</li>
        ))}
        {list.more > 0 ? <li>e mais {list.more}</li> : null}
      </ul>
      {rule ? (
        <p className="mt-0.5">
          <RuleLinks rules={[rule]} />
        </p>
      ) : null}
    </div>
  )
}

export function PositionChangeExplanation({ change }: { change: PositionChangeText }) {
  const fellLess = change.fellBehind.title !== "Caíram para trás:"
  return (
    <div className="space-y-2 text-xs text-muted-foreground">
      {change.beforeRound?.length ? (
        <div className="space-y-0.5">
          <p className="font-medium text-foreground">Antes de a rodada começar:</p>
          {change.beforeRound.map((line, index) => (
            <p key={`${index}-${line}`}>{line}</p>
          ))}
        </div>
      ) : null}
      <div className="space-y-0.5">
        {change.own.map((line, index) => (
          <p key={`${index}-${line.text}`}>
            {line.text}
            <RuleLinks rules={line.rules} />
          </p>
        ))}
      </div>
      {/* "Caiu menos que o limite" vem logo depois do jogo, que é o que ela explica. */}
      {fellLess ? <CrossedList title={change.fellBehind.title} list={change.fellBehind} /> : null}
      <CrossedList title="Passaram à frente:" list={change.passedAhead} rule={change.passedRule} />
      {fellLess ? null : <CrossedList title={change.fellBehind.title} list={change.fellBehind} />}
      {change.legacy ? <p className="italic">Mês calculado pela regra anterior.</p> : null}
    </div>
  )
}

export function PositionChangeSummary({
  monthSaved,
  positionChange,
}: {
  // undefined: resposta antiga da API, sem estes campos.
  monthSaved?: boolean
  positionChange?: PositionChangeText | null
}) {
  if (monthSaved === undefined) return null
  if (!monthSaved) {
    return (
      <p className="text-xs text-muted-foreground">
        O ranking deste mês ainda não foi atualizado.
      </p>
    )
  }
  if (!positionChange) return null

  const { delta } = positionChange
  return (
    <div className="space-y-1">
      <p
        className={cn(
          "text-sm font-medium",
          delta !== null && delta > 0 && "text-success",
          delta !== null && delta < 0 && "text-destructive",
          (delta === null || delta === 0) && "text-foreground"
        )}
      >
        {positionChange.summary}
      </p>
      {delta !== null && delta !== 0 ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Por que mudou?
          </summary>
          <div className="mt-2">
            <PositionChangeExplanation change={positionChange} />
          </div>
        </details>
      ) : null}
    </div>
  )
}
