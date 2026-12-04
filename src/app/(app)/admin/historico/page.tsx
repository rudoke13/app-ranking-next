"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import SectionTitle from "@/components/app/SectionTitle"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { appMonthOf } from "@/lib/app-month"
import { shiftMonthValue } from "@/lib/date"
import { groupPositions, type AdminActionItem, type AdminActionsPage } from "@/lib/domain/admin-actions-query"
import { monthLabel } from "@/lib/domain/round-schedule"
import { apiGet } from "@/lib/http"
import { formatDayTimeInAppTz } from "@/lib/timezone-client"

// Admin → Histórico de ações (spec 2026-12-04-historico-acoes-design.md, Telas):
// o que a equipe e o sistema fizeram, com as posições que mudaram. O admin vê
// tudo; o colaborador, só as categorias dele.

const GROUP_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "players", label: "Jogadores" },
  { value: "challenges", label: "Desafios" },
  { value: "ranking", label: "Ranking e rodadas" },
  { value: "settings", label: "Configurações" },
]

const MONTHS_BACK = 24

const place = (value: number | null) => (value === null ? "—" : `${value}º`)
const changedCount = (count: number) => (count === 1 ? "1 posição mudou" : `${count} posições mudaram`)

function ActionCard({ item }: { item: AdminActionItem }) {
  const [open, setOpen] = useState(false)
  const when = item.undated ? "Registrado depois · sem data" : formatDayTimeInAppTz(item.at)
  const header = [when, item.actor ?? "Automático", item.ranking].filter(Boolean).join(" · ")
  return (
    <Card className="py-4">
      <CardContent className="space-y-1">
        <p className="text-xs text-muted-foreground">{header}</p>
        <p className="text-sm font-medium text-foreground">{item.title}</p>
        {item.lines.map((line, index) => (
          <p key={index} className="text-sm text-muted-foreground">
            {line}
          </p>
        ))}
        {item.positions.length ? (
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-0.5">
              {(item.positionsSummary.length ? item.positionsSummary : [changedCount(item.positions.length)]).map(
                (line) => (
                  <p key={line} className="text-sm text-muted-foreground">
                    {line}
                  </p>
                )
              )}
            </div>
            <Button size="sm" variant="outline" onClick={() => setOpen((current) => !current)}>
              {open ? "Esconder posições" : "Ver posições"}
            </Button>
          </div>
        ) : null}
        {open ? (
          // Uma categoria por bloco, cada uma em ordem de posição; a categoria da
          // própria ação, sozinha, fica sem título.
          <div className="mt-2 space-y-3 border-t border-border pt-2 text-sm">
            {groupPositions(item.positions, item.ranking).map((group) => (
              <div key={group.ranking ?? "-"} className="space-y-1">
                {group.ranking ? (
                  <p className="text-xs font-medium text-muted-foreground">{group.ranking}</p>
                ) : null}
                <ul className="space-y-1">
                  {group.rows.map((row, index) => (
                    <li
                      key={`${row.player}-${index}`}
                      className={group.ranking ? "flex justify-between gap-3 pl-3" : "flex justify-between gap-3"}
                    >
                      <span className="text-foreground">{row.player}</span>
                      <span className="whitespace-nowrap text-muted-foreground">
                        {place(row.from)} → {place(row.to)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export default function AdminHistoricoPage() {
  const thisMonth = useMemo(() => appMonthOf(new Date()), [])
  const monthOptions = useMemo(
    () => Array.from({ length: MONTHS_BACK }, (_, index) => shiftMonthValue(thisMonth, -index)),
    [thisMonth]
  )

  const [rankingId, setRankingId] = useState("all")
  const [month, setMonth] = useState(thisMonth)
  const [group, setGroup] = useState("all")
  const [rankings, setRankings] = useState<AdminActionsPage["rankings"]>([])
  const [items, setItems] = useState<AdminActionItem[]>([])
  const [nextBefore, setNextBefore] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const query = useCallback(
    (before: number | null) => {
      const params = new URLSearchParams({ month })
      if (rankingId !== "all") params.set("ranking_id", rankingId)
      if (group !== "all") params.set("group", group)
      if (before !== null) params.set("before", String(before))
      return apiGet<AdminActionsPage>(`/api/admin/actions?${params.toString()}`, { fresh: true })
    },
    [month, rankingId, group]
  )

  const load = useCallback(async () => {
    setLoading(true)
    const response = await query(null)
    if (!response.ok) {
      setError(response.message)
      setItems([])
      setNextBefore(null)
      setLoading(false)
      return
    }
    setError(null)
    setRankings(response.data.rankings)
    setItems(response.data.items)
    setNextBefore(response.data.nextBefore)
    setLoading(false)
  }, [query])

  useEffect(() => {
    void load()
  }, [load])

  const loadMore = async () => {
    if (nextBefore === null) return
    setLoadingMore(true)
    const response = await query(nextBefore)
    setLoadingMore(false)
    if (!response.ok) {
      setError(response.message)
      return
    }
    setError(null)
    setItems((current) => [...current, ...response.data.items])
    setNextBefore(response.data.nextBefore)
  }

  return (
    <div className="space-y-6">
      <SectionTitle title="Histórico de ações" subtitle="O que a equipe e o sistema mudaram, com as posições" />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="historico-categoria" className="text-xs">
            Categoria
          </Label>
          <Select value={rankingId} onValueChange={setRankingId}>
            <SelectTrigger id="historico-categoria">
              <SelectValue placeholder="Todas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {rankings.map((ranking) => (
                <SelectItem key={ranking.id} value={String(ranking.id)}>
                  {ranking.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="historico-mes" className="text-xs">
            Mês
          </Label>
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger id="historico-mes">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {monthOptions.map((value) => (
                <SelectItem key={value} value={value}>
                  {monthLabel(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="historico-tipo" className="text-xs">
            Tipo
          </Label>
          <Select value={group} onValueChange={setGroup}>
            <SelectTrigger id="historico-tipo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GROUP_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : items.length ? (
        <div className="space-y-3">
          {items.map((item) => (
            <ActionCard key={item.id} item={item} />
          ))}
          {nextBefore !== null ? (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? "Carregando..." : "Carregar mais"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : !error ? (
        <p className="text-sm text-muted-foreground">Nenhuma ação registrada neste mês.</p>
      ) : null}
    </div>
  )
}
