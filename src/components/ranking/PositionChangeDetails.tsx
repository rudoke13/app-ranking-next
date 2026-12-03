"use client"

import Link from "next/link"

import { POSITION_RULE_TEXT, type PositionChangeText } from "@/lib/ui/position-change-text"
import { cn } from "@/lib/utils"

// Explicação da mudança de posição no mês (item 4). Usada no Perfil, na janela
// do Ranking e no Dashboard.

const CrossedList = ({
  title,
  list,
}: {
  title: string
  list: PositionChangeText["passedAhead"]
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
    </div>
  )
}

export function PositionChangeExplanation({ change }: { change: PositionChangeText }) {
  return (
    <div className="space-y-2 text-xs text-muted-foreground">
      <div className="space-y-0.5">
        {change.own.map((line, index) => (
          <p key={`${index}-${line}`}>{line}</p>
        ))}
      </div>
      <CrossedList title="Passaram à frente:" list={change.passedAhead} />
      <CrossedList title="Caíram para trás:" list={change.fellBehind} />
      {change.showRule ? (
        <p>
          {POSITION_RULE_TEXT}{" "}
          <Link href="/regulamento" className="font-medium text-primary hover:underline">
            Regras completas: item 7
          </Link>
        </p>
      ) : null}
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
