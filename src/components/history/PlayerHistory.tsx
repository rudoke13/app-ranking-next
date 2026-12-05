"use client"

import { useEffect, useState } from "react"

import StatPill, { type StatPillTone } from "@/components/app/StatPill"
import UserAvatar from "@/components/app/UserAvatar"
import { PositionChart, shortMonthLabel } from "@/components/history/PositionChart"
import { PositionChangeExplanation } from "@/components/ranking/PositionChangeDetails"
import { Card, CardContent } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import type {
  HistoryGameView,
  HistoryMonthView,
  PlayerHistoryPayload,
} from "@/lib/domain/player-history-loader"
import { headToHeadRoleLabel, monthPositionLabel } from "@/lib/domain/player-history"
import { cn } from "@/lib/utils"

// Histórico do jogador (itens 2.1 e 2.2): a mesma tela em "Meu histórico" e no
// olhinho do Ranking. Um ano por vez; o mês em andamento fica num cartão próprio.

const MONTH_NAMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
]

const monthTitle = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]}/${month.slice(0, 4)}`
const monthShort = (month: string) => `${shortMonthLabel(month)}/${month.slice(0, 4)}`
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

const resultLabel: Record<HistoryGameView["result"], { label: string; tone: StatPillTone }> = {
  win: { label: "Vitória", tone: "success" },
  loss: { label: "Derrota", tone: "danger" },
  double_wo: { label: "W.O. duplo", tone: "warning" },
  pending: { label: "Pendente", tone: "neutral" },
}

const scoreText = (game: { score: string | null; walkoverGiven?: boolean; walkoverReceived?: boolean; walkover?: boolean; retired: boolean }) => {
  if (game.walkover || game.walkoverGiven || game.walkoverReceived) return "W.O."
  if (game.retired) return game.score ? `${game.score} · desistência` : "Desistência"
  return game.score
}

function GameLine({ game, showDate }: { game: HistoryGameView; showDate: boolean }) {
  const who = `${game.opponentName}${game.opponentStart ? ` (${game.opponentStart}º)` : ""}`
  const score = scoreText(game)
  const result = resultLabel[game.result]
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p className="min-w-0 text-foreground">
        {game.role === "challenger" ? `Desafiou ${who}` : `Desafiado por ${who}`}
        {score ? <span className="text-muted-foreground"> · {score}</span> : null}
        {showDate && game.result === "pending" && game.dateLabel ? (
          <span className="text-muted-foreground"> · Jogo: {game.dateLabel}</span>
        ) : null}
      </p>
      <StatPill label={result.label} tone={result.tone} />
    </div>
  )
}

function MonthPositions({ month }: { month: HistoryMonthView }) {
  if (month.kind === "recess") return <span className="text-sm text-muted-foreground">Recesso</span>
  if (month.kind === "out") return <span className="text-sm text-muted-foreground">Fora do ranking neste mês</span>
  if (month.kind === "in_progress") {
    return (
      <span className="text-sm text-muted-foreground">
        Em andamento{month.startPosition ? ` · começou em ${month.startPosition}º` : ""}
      </span>
    )
  }
  const { startPosition: start, endPosition: end } = month
  const delta = start !== null && end !== null ? start - end : null
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-sm">
      <span className="font-semibold text-foreground">
        {monthPositionLabel(start, end)}
      </span>
      {delta !== null && delta !== 0 ? (
        <span className={cn("font-medium", delta > 0 ? "text-success" : "text-destructive")}>
          {delta > 0 ? `▲${delta}` : `▼${-delta}`}
        </span>
      ) : null}
      {month.endEstimated ? <span className="text-xs text-muted-foreground">(estimada)</span> : null}
      {month.awaitingClose ? (
        <span className="text-xs text-muted-foreground">aguardando o fechamento</span>
      ) : null}
    </span>
  )
}

function MonthCard({ month, current = false }: { month: HistoryMonthView; current?: boolean }) {
  const change = month.positionChange
  const muted = month.kind === "recess" || month.kind === "out"
  return (
    <Card className={cn("gap-2 py-3 shadow-none", muted && "bg-muted/30")}>
      <CardContent className="space-y-2 px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-foreground">
            {current ? `Mês atual · ${monthTitle(month.month)}` : monthTitle(month.month)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <MonthPositions month={month} />
            {month.bluePoint ? <StatPill label="Ponto azul" tone="info" /> : null}
          </div>
        </div>
        {month.blueLine ? <p className="text-xs text-muted-foreground">{month.blueLine}</p> : null}
        {month.games.length ? (
          <div className="space-y-1.5">
            {month.games.map((game) => (
              <GameLine key={game.id} game={game} showDate={current} />
            ))}
          </div>
        ) : month.kind === "closed" || month.kind === "in_progress" ? (
          <p className="text-xs text-muted-foreground">Sem jogo neste mês.</p>
        ) : null}
        {change && change.delta !== 0 ? (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
              Por que mudou?
            </summary>
            <div className="mt-2">
              <PositionChangeExplanation change={change} />
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  )
}

function SummaryCard({ data }: { data: PlayerHistoryPayload }) {
  const { summary } = data
  return (
    <Card className="gap-3 py-4 shadow-none">
      <CardContent className="space-y-3 px-4">
        <p className="font-semibold text-foreground">Resumo de {data.year}</p>
        <p className="text-sm text-foreground">
          {[
            plural(summary.games, "jogo", "jogos"),
            plural(summary.wins, "vitória", "vitórias"),
            plural(summary.losses, "derrota", "derrotas"),
            `${summary.walkovers} W.O.`,
            plural(summary.retirements, "desistência", "desistências"),
          ].join(" · ")}
        </p>
        {summary.best && summary.worst ? (
          <p className="text-sm text-muted-foreground">
            Melhor posição {summary.best.position}º ({shortMonthLabel(summary.best.month)}) · Pior{" "}
            {summary.worst.position}º ({shortMonthLabel(summary.worst.month)})
          </p>
        ) : null}
        {data.chart.length >= 2 ? (
          <div>
            <p className="text-xs text-muted-foreground">Posição mês a mês (1º no topo)</p>
            <PositionChart points={data.chart} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function HeadToHeadCard({ data }: { data: PlayerHistoryPayload }) {
  const h2h = data.headToHead
  if (!h2h) return null
  return (
    <Card className="gap-2 py-3 shadow-none">
      <CardContent className="space-y-2 px-4">
        <p className="font-semibold text-foreground">
          Confronto direto: você {h2h.wins} × {h2h.losses} {data.player.name}
        </p>
        {h2h.items.length ? (
          <ul className="space-y-1 text-sm">
            {h2h.items.map((item) => {
              const score = scoreText(item)
              const result = resultLabel[item.result]
              return (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-foreground">
                    {monthShort(item.month)} · {headToHeadRoleLabel(item.viewerRole, data.player.name)}
                    {score ? ` · ${score}` : ""}
                    {item.rankingName && item.rankingName !== data.ranking.name ? (
                      <span className="text-muted-foreground"> · {item.rankingName}</span>
                    ) : null}
                  </span>
                  <StatPill label={result.label} tone={result.tone} />
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Vocês ainda não se enfrentaram.</p>
        )}
      </CardContent>
    </Card>
  )
}

function SituationLine({ data }: { data: PlayerHistoryPayload }) {
  const situation = data.situation
  if (!situation) return null
  const yearPart =
    situation.yearCount === null
      ? `0/${situation.yearTrigger} no ano (vale a partir de ${situation.yearRuleStart.slice(0, 4)})`
      : `${situation.yearCount}/${situation.yearTrigger} no ano`
  // A primeira frase em negrito ("Ponto azul na próxima rodada: sim.") e a explicação depois.
  const cut = situation.blueText.indexOf(". ")
  const blueHead = cut >= 0 ? situation.blueText.slice(0, cut + 1) : situation.blueText
  const blueRest = cut >= 0 ? situation.blueText.slice(cut + 2) : ""
  return (
    <div className="space-y-1.5">
      <p className="text-sm text-muted-foreground">
        {situation.position ? `Posição atual ${situation.position}º · ` : ""}
        W.O.: {situation.consecutive}/{situation.consecutiveTrigger} seguidos · {yearPart}
      </p>
      <p className="rounded-lg border border-primary/20 bg-primary/10 px-3 py-2 text-sm text-secondary-foreground dark:text-primary">
        <span className="font-semibold">{blueHead}</span>
        {blueRest ? ` ${blueRest}` : null}
      </p>
    </div>
  )
}

type LoadState = { loading: boolean; error: string | null; data: PlayerHistoryPayload | null }

export default function PlayerHistory({
  userId,
  rankingId,
  isSelf,
}: {
  userId: number
  rankingId?: number
  isSelf: boolean
}) {
  const [selectedRanking, setSelectedRanking] = useState<number | null>(rankingId ?? null)
  const [year, setYear] = useState<number | null>(null)
  const [state, setState] = useState<LoadState>({ loading: true, error: null, data: null })

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams()
    if (selectedRanking) params.set("ranking", String(selectedRanking))
    if (year) params.set("year", String(year))
    setState((previous) => ({ ...previous, loading: true, error: null }))
    fetch(`/api/players/${userId}/history?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null)
        if (!response.ok || !body?.ok) {
          throw new Error(body?.message ?? "Não foi possível carregar o histórico.")
        }
        setState({ loading: false, error: null, data: body.data as PlayerHistoryPayload })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          loading: false,
          error: error instanceof Error ? error.message : "Não foi possível carregar o histórico.",
          data: null,
        })
      })
    return () => controller.abort()
  }, [userId, selectedRanking, year])

  const data = state.data
  if (!data) {
    return state.error ? (
      <p className="text-sm text-destructive">{state.error}</p>
    ) : (
      <div className="space-y-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  const yearOptions = data.years.includes(data.year) ? data.years : [data.year, ...data.years]

  return (
    <div className={cn("space-y-4", state.loading && "opacity-60")} aria-busy={state.loading}>
      {!isSelf ? (
        <div className="flex items-center gap-3">
          <UserAvatar name={data.player.name} src={data.player.avatarUrl} size={44} />
          <div>
            <p className="font-semibold text-foreground">{data.player.name}</p>
            <p className="text-sm text-muted-foreground">{data.ranking.name}</p>
          </div>
        </div>
      ) : null}

      {data.categories.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categoria">
          {data.categories.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={category.id === data.ranking.id}
              onClick={() => {
                setSelectedRanking(category.id)
                setYear(null)
              }}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                category.id === data.ranking.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-foreground hover:bg-muted"
              )}
            >
              {category.name}
            </button>
          ))}
        </div>
      ) : null}

      <SituationLine data={data} />
      <HeadToHeadCard data={data} />
      {data.currentMonth ? <MonthCard month={data.currentMonth} current /> : null}

      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-foreground">Histórico de {data.year}</p>
        {yearOptions.length > 1 ? (
          <Select value={String(data.year)} onValueChange={(value) => setYear(Number(value))}>
            <SelectTrigger className="w-28" aria-label="Ano">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {yearOptions.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

      <SummaryCard data={data} />

      {data.months.length ? (
        <div className="space-y-2">
          {data.months.map((month) => (
            <MonthCard key={month.month} month={month} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum mês neste ano.</p>
      )}
    </div>
  )
}
