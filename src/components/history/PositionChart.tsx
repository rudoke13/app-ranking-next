import { cn } from "@/lib/utils"

// Gráfico de linha da posição mês a mês (item 2.1): 1º no topo, um ponto por
// mês com posição final; recesso fica sem ponto. SVG simples, nas cores do tema.

const SHORT_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

export const shortMonthLabel = (month: string) => SHORT_MONTHS[Number(month.slice(5, 7)) - 1] ?? month

export function PositionChart({
  points,
  compact = false,
  className,
}: {
  points: Array<{ month: string; position: number }>
  compact?: boolean
  className?: string
}) {
  if (points.length < 2) return null

  const width = 320
  const height = compact ? 56 : 150
  const padX = compact ? 6 : 28
  const padTop = compact ? 6 : 14
  const padBottom = compact ? 6 : 24
  const positions = points.map((point) => point.position)
  const best = Math.min(...positions)
  const worst = Math.max(...positions)
  const span = worst - best
  const x = (index: number) => padX + (index * (width - 2 * padX)) / (points.length - 1)
  // 1º no topo: posição menor fica mais acima.
  const y = (position: number) =>
    span === 0
      ? (padTop + height - padBottom) / 2
      : padTop + ((position - best) / span) * (height - padTop - padBottom)
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(index)},${y(point.position)}`).join(" ")

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={cn("w-full text-primary", compact ? "h-14" : "h-40", className)}
      role="img"
      aria-label={`Posição mês a mês: ${points.map((point) => `${shortMonthLabel(point.month)} ${point.position}º`).join(", ")}`}
    >
      {!compact ? (
        <>
          <text x={2} y={padTop + 4} className="fill-muted-foreground text-[10px]">
            {best}º
          </text>
          <text x={2} y={height - padBottom + 4} className="fill-muted-foreground text-[10px]">
            {worst}º
          </text>
        </>
      ) : null}
      <path d={path} fill="none" stroke="currentColor" strokeWidth={compact ? 2 : 2.5} strokeLinejoin="round" />
      {points.map((point, index) => (
        <g key={point.month}>
          <circle cx={x(index)} cy={y(point.position)} r={compact ? 2.5 : 3.5} className="fill-current" />
          {!compact ? (
            <>
              <text
                x={x(index)}
                y={y(point.position) - 7}
                textAnchor="middle"
                className="fill-foreground text-[10px] font-medium"
              >
                {point.position}º
              </text>
              <text
                x={x(index)}
                y={height - 6}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {shortMonthLabel(point.month)}
              </text>
            </>
          ) : null}
        </g>
      ))}
    </svg>
  )
}
