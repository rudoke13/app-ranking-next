"use client"

import { useEffect, useMemo, useState } from "react"

import SectionTitle from "@/components/app/SectionTitle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { formatMonthYearPt } from "@/lib/date"
import { apiGet } from "@/lib/http"
import { pageOf } from "@/lib/ui/admin-users-list"
import { bluePanelReason, bluePanelTotals, bluePanelVisible } from "@/lib/ui/blue-panel"

// Painel de ponto azul (spec 2026-12-04-blocos-6-7, 6.7): por padrão só quem tem
// ou vai ter ponto azul, com a razão na regra do regulamento; os números por
// mês ficam no detalhe de cada jogador.

type MonthItem = {
  value: string
  label: string
}

type PlayerMonthHistory = {
  month: MonthItem
  challengedCount: number
  totalMatches: number
  wasBluePoint: boolean
}

type BluePointPlayer = {
  userId: number
  name: string
  position: number
  recentChallengeCount: number
  recentChallengeMonths: MonthItem[]
  lastUnusedBluePointMonth: MonthItem | null
  shouldBeBluePoint: boolean
  currentBluePoint: boolean
  currentByRule: boolean
  locked: boolean
  isSuspended: boolean
  monthHistory: PlayerMonthHistory[]
}

type BluePointRanking = {
  id: number
  name: string
  roundOpen: boolean
  evaluatedMonth: string
  referenceMonth: MonthItem
  players: BluePointPlayer[]
}

type BluePointHistoryData = {
  threshold: number
  rankings: BluePointRanking[]
  generatedAt: string
}

const summaryCardClassName = "rounded-lg border bg-muted/30 p-4 shadow-none"

const placeText = (player: BluePointPlayer) => (player.position > 0 ? `${player.position}º` : "licença")

export default function BluePointHistoryPage() {
  const [data, setData] = useState<BluePointHistoryData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rankingFilter, setRankingFilter] = useState("all")
  const [showAll, setShowAll] = useState<Record<number, boolean>>({})
  const [pages, setPages] = useState<Record<number, number>>({})

  const loadData = async () => {
    setLoading(true)
    setError(null)

    const response = await apiGet<BluePointHistoryData>("/api/admin/blue-point-history")

    if (!response.ok) {
      setError(response.message)
      setLoading(false)
      return
    }

    setData(response.data)
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  const visibleRankings = useMemo(() => {
    if (!data) return []
    if (rankingFilter === "all") return data.rankings
    return data.rankings.filter((ranking) => String(ranking.id) === rankingFilter)
  }, [data, rankingFilter])

  const totals = useMemo(() => bluePanelTotals(visibleRankings), [visibleRankings])
  const blueNow = visibleRankings.reduce(
    (sum, ranking) => sum + ranking.players.filter((player) => player.currentBluePoint).length,
    0
  )
  const blueNext = visibleRankings.reduce(
    (sum, ranking) =>
      sum + (ranking.roundOpen ? ranking.players.filter((player) => player.shouldBeBluePoint).length : 0),
    0
  )

  const threshold = data?.threshold ?? 2

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Painel de ponto azul"
        subtitle="Quem tem ou vai ter ponto azul em cada categoria, pela regra do regulamento"
        action={
          <Button onClick={loadData} variant="outline" disabled={loading}>
            {loading ? "Atualizando..." : "Atualizar"}
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Categoria e regra</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">Categoria</p>
            <Select
              value={rankingFilter}
              onValueChange={(value) => {
                setRankingFilter(value)
                setPages({})
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as categorias</SelectItem>
                {data?.rankings.map((ranking) => (
                  <SelectItem key={ranking.id} value={String(ranking.id)}>
                    {ranking.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Regra</p>
            <p className="mt-1">
              Fica com ponto azul quem foi desafiado em{" "}
              <span className="font-semibold text-foreground">{threshold} rodadas seguidas</span> ou ficou{" "}
              <span className="font-semibold text-foreground">sem adversário possível</span> na rodada. Quem tem e
              não usa perde, e a contagem recomeça. O 1º não tem ponto azul. Com a rodada aberta, “na próxima” é a
              marcação que o Fechar rodada vai fazer.
            </p>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={`blue-point-summary-${index}`} className="h-28" />
            ))}
          </div>
          <div className="space-y-4">
            {Array.from({ length: 2 }).map((_, index) => (
              <Skeleton key={`blue-point-list-${index}`} className="h-72" />
            ))}
          </div>
        </>
      ) : error ? (
        <Card>
          <CardContent className="py-6">
            <p className="text-sm text-destructive">{error}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className={summaryCardClassName}>
              <CardContent className="space-y-1 p-0">
                <p className="text-sm text-muted-foreground">Jogadores</p>
                <p className="text-3xl font-semibold text-foreground">{totals.active} ativos</p>
                <p className="text-xs text-muted-foreground">
                  ({totals.suspended} de licença fora da conta; quem está em 2 categorias conta 1)
                </p>
              </CardContent>
            </Card>
            <Card className={summaryCardClassName}>
              <CardContent className="space-y-1 p-0">
                <p className="text-sm text-muted-foreground">Com ponto azul agora</p>
                <p className="text-3xl font-semibold text-emerald-600">{blueNow}</p>
              </CardContent>
            </Card>
            <Card className={summaryCardClassName}>
              <CardContent className="space-y-1 p-0">
                <p className="text-sm text-muted-foreground">Na próxima rodada</p>
                <p className="text-3xl font-semibold text-sky-600">{blueNext}</p>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            {visibleRankings.map((ranking) => {
              const all = Boolean(showAll[ranking.id])
              const categoryTotals = bluePanelTotals([ranking])
              const listed = bluePanelVisible(ranking.players, all)
              const paged = pageOf(listed, pages[ranking.id] ?? 1)
              const setPage = (page: number) => setPages((current) => ({ ...current, [ranking.id]: page }))
              return (
                <Card key={ranking.id}>
                  <CardHeader className="space-y-2">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <CardTitle className="text-base">{ranking.name}</CardTitle>
                        <p className="text-sm text-muted-foreground">
                          <span className="font-semibold text-foreground">{categoryTotals.active} ativos</span>
                          {categoryTotals.suspended
                            ? ` (${categoryTotals.suspended} de licença fora da conta)`
                            : null}
                        </p>
                      </div>
                      <Badge variant="outline">
                        {ranking.roundOpen
                          ? `Rodada aberta: ${ranking.referenceMonth.label}`
                          : `Sem rodada aberta · regra de ${formatMonthYearPt(ranking.evaluatedMonth)}`}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">
                        {all ? `Mostrando: todos (${listed.length})` : `Mostrando: com ponto azul (${listed.length})`}
                      </Badge>
                      <Button
                        size="sm"
                        variant="link"
                        className="h-auto p-0"
                        onClick={() => {
                          setShowAll((current) => ({ ...current, [ranking.id]: !all }))
                          setPage(1)
                        }}
                      >
                        {all ? "Mostrar só com ponto azul" : "Mostrar todos"}
                      </Button>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-2">
                    {paged.items.length ? (
                      paged.items.map((player) => (
                        <details key={`${ranking.id}-${player.userId}`} className="rounded-lg border bg-muted/20">
                          <summary className="flex cursor-pointer flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <span className="text-sm font-semibold text-foreground">
                              {placeText(player)} {player.name}
                              {player.currentBluePoint ? (
                                <Badge className="ml-2 border-emerald-200 bg-emerald-50 text-emerald-700">
                                  {ranking.roundOpen ? "tem agora" : "tem"}
                                </Badge>
                              ) : null}
                              {player.shouldBeBluePoint && ranking.roundOpen ? (
                                <Badge className="ml-2 border-sky-200 bg-sky-50 text-sky-700">na próxima</Badge>
                              ) : null}
                              {player.shouldBeBluePoint && !ranking.roundOpen && !player.currentBluePoint ? (
                                <Badge className="ml-2 border-amber-200 bg-amber-50 text-amber-700">
                                  pela regra, sem marcação
                                </Badge>
                              ) : null}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {bluePanelReason(
                                {
                                  position: player.position,
                                  month: ranking.evaluatedMonth,
                                  shouldBeBluePoint: player.shouldBeBluePoint,
                                  currentBluePoint: player.currentBluePoint,
                                  currentByRule: player.currentByRule,
                                  locked: player.locked,
                                  recentChallengeMonths: player.recentChallengeMonths.map((month) => month.value),
                                  recentChallengeCount: player.recentChallengeCount,
                                  lastUnusedBluePointMonth: player.lastUnusedBluePointMonth?.value ?? null,
                                },
                                threshold
                              )}
                            </span>
                          </summary>
                          <div className="grid gap-2 border-t p-3 sm:grid-cols-2 xl:grid-cols-4">
                            {player.monthHistory.map((history) => (
                              <div key={`${player.userId}-${history.month.value}`} className="rounded-lg border bg-background p-3">
                                <p className="text-xs font-medium text-foreground">{history.month.label}</p>
                                <p className="mt-1 text-xs text-muted-foreground">Desafiado: {history.challengedCount}x</p>
                                <p className="text-xs text-muted-foreground">Jogos: {history.totalMatches}</p>
                                <p className="text-xs text-muted-foreground">
                                  {history.wasBluePoint ? "Teve ponto azul" : "Sem ponto azul"}
                                </p>
                              </div>
                            ))}
                          </div>
                        </details>
                      ))
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {all ? "Nenhum jogador nesta categoria." : "Ninguém com ponto azul nesta categoria."}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{paged.label}</span>
                      {paged.pages > 1 ? (
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPage(paged.page - 1)}
                            disabled={paged.page <= 1}
                            aria-label="Página anterior"
                          >
                            ‹
                          </Button>
                          <span>
                            Página {paged.page} de {paged.pages}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPage(paged.page + 1)}
                            disabled={paged.page >= paged.pages}
                            aria-label="Próxima página"
                          >
                            ›
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
