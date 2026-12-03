"use client"

import { useEffect, useRef, useState } from "react"

import StatPill, { type StatPillTone } from "@/components/app/StatPill"
import UserAvatar from "@/components/app/UserAvatar"
import { PositionChangeSummary } from "@/components/ranking/PositionChangeDetails"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { apiGet } from "@/lib/http"
import type { PositionChangeText } from "@/lib/ui/position-change-text"
import { penaltyHeaderPill, penaltyMonthPill } from "@/lib/ui/walkover-penalty-label"

type RankingSummary = {
  id: number
  name: string
  position: number | null
}

type ChallengeHistoryItem = {
  id: number
  status: "scheduled" | "accepted" | "declined" | "completed" | "cancelled"
  winner: "challenger" | "challenged" | null
  scheduledFor: string
  playedAt: string | null
  challengerGames: number | null
  challengedGames: number | null
  challengerWalkover: boolean
  challengedWalkover: boolean
  challengerRetired: boolean
  challengedRetired: boolean
  challenger: {
    id: number
    name: string
    avatarUrl: string | null
  }
  challenged: {
    id: number
    name: string
    avatarUrl: string | null
  }
}

type PlayerHistoryMonth = {
  month: { value: string; label: string }
  wasBluePoint: boolean
  // Item 4: por que a posição mudou (ausentes em resposta antiga da API).
  monthSaved?: boolean
  positionChange?: PositionChangeText | null
  stats: {
    total: number
    wins: number
    losses: number
    pending: number
  }
  items: ChallengeHistoryItem[]
}

type WalkoverPenaltyReason = "consecutive" | "year"

type WalkoverPenaltyMonth = {
  month: { value: string; label: string }
  walkoverCount: number
  penaltyReasons: WalkoverPenaltyReason[]
  // "pending": o mês ainda não foi salvo pelo admin.
  penaltyStatus?: "applied" | "pending" | null
}

type BluePointMonth = {
  month: { value: string; label: string }
  challengedCount: number
  totalMatches: number
  wasBluePoint: boolean
}

type PlayerHistoryResponse = {
  player: {
    userId: number
    name: string
    avatarUrl: string | null
  }
  bluePoint: {
    currentBluePoint: boolean
    bluePointMonthsCount: number
    challengedCountInMonth: number
    totalMatchesInMonth: number
    monthHistory: BluePointMonth[]
  }
  walkoverPenalty: {
    penaltyPositions: number
    consecutiveTrigger: number
    yearTrigger: number
    yearRuleStart: string
    consecutive: number
    yearCount: number | null
    months: WalkoverPenaltyMonth[]
  }
  months: PlayerHistoryMonth[]
}

type ProfileHistoryTabsProps = {
  userId: number
  rankings: RankingSummary[]
}

const statusTone = {
  scheduled: "warning",
  accepted: "success",
  declined: "danger",
  completed: "success",
  cancelled: "neutral",
} as const

const statusLabelMap: Record<ChallengeHistoryItem["status"], string> = {
  scheduled: "Pendente",
  accepted: "Aceito",
  declined: "Recusado",
  completed: "Concluído",
  cancelled: "Cancelado",
}

const formatChallengeDateTime = (value?: string | null) => {
  if (!value) return "Sem data"
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return "Sem data"
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed)
}

const getChallengeScoreLabel = (challenge: ChallengeHistoryItem) => {
  if (challenge.challengerWalkover) return "W.O. (desafiante)"
  if (challenge.challengedWalkover) return "W.O. (desafiado)"
  if (challenge.challengerRetired) return "Desistência (desafiante)"
  if (challenge.challengedRetired) return "Desistência (desafiado)"
  if (
    challenge.challengerGames === null ||
    challenge.challengedGames === null
  ) {
    return "-"
  }
  return `${challenge.challengerGames}/${challenge.challengedGames}`
}

const getPlayerChallengeTone = (
  challenge: ChallengeHistoryItem,
  playerId: number
): StatPillTone => {
  if (challenge.status === "completed") {
    if (
      (challenge.winner === "challenger" && challenge.challenger.id === playerId) ||
      (challenge.winner === "challenged" && challenge.challenged.id === playerId)
    ) {
      return "success"
    }
    if (challenge.winner) return "danger"
  }
  return statusTone[challenge.status]
}

const getPlayerChallengeLabel = (
  challenge: ChallengeHistoryItem,
  playerId: number
) => {
  if (challenge.status === "completed") {
    if (
      (challenge.winner === "challenger" && challenge.challenger.id === playerId) ||
      (challenge.winner === "challenged" && challenge.challenged.id === playerId)
    ) {
      return "Vitória"
    }
    if (challenge.winner) return "Derrota"
    return "Concluído"
  }
  return statusLabelMap[challenge.status]
}

const emptyHistoryState = (message: string | null = null) => ({
  loading: false,
  error: message,
  data: null as PlayerHistoryResponse | null,
})

export default function ProfileHistoryTabs({
  userId,
  rankings,
}: ProfileHistoryTabsProps) {
  const [activeTab, setActiveTab] = useState(String(rankings[0]?.id ?? ""))
  const requestedHistoryKeysRef = useRef(new Set<string>())
  const [historyByRanking, setHistoryByRanking] = useState<
    Record<number, ReturnType<typeof emptyHistoryState> & { loading: boolean }>
  >({})

  useEffect(() => {
    if (!rankings.length) return
    const exists = rankings.some((ranking) => String(ranking.id) === activeTab)
    if (!exists) {
      setActiveTab(String(rankings[0].id))
    }
  }, [activeTab, rankings])

  useEffect(() => {
    const rankingId = Number(activeTab)
    if (!rankingId) return
    const requestKey = `${userId}:${rankingId}`
    if (requestedHistoryKeysRef.current.has(requestKey)) {
      return
    }
    requestedHistoryKeysRef.current.add(requestKey)

    let cancelled = false
    setHistoryByRanking((current) => ({
      ...current,
      [rankingId]: { loading: true, error: null, data: null },
    }))

    apiGet<PlayerHistoryResponse>(`/api/rankings/${rankingId}/players/${userId}/history`)
      .then((response) => {
        if (cancelled) return
        setHistoryByRanking((current) => ({
          ...current,
          [rankingId]: response.ok
            ? { loading: false, error: null, data: response.data }
            : emptyHistoryState(
                response.message ?? "Não foi possível carregar seu histórico."
              ),
        }))
      })
      .catch(() => {
        if (cancelled) return
        setHistoryByRanking((current) => ({
          ...current,
          [rankingId]: emptyHistoryState("Não foi possível carregar seu histórico."),
        }))
      })

    return () => {
      cancelled = true
    }
  }, [activeTab, userId])

  if (!rankings.length) {
    return null
  }

  return (
    <Card>
      <CardHeader className="space-y-2">
        <CardTitle>Meu histórico nas categorias</CardTitle>
        <p className="text-sm text-muted-foreground">
          Acompanhe seus confrontos, ponto azul e a regra automática de W.O. por
          categoria.
        </p>
      </CardHeader>
      <CardContent>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="h-auto w-full flex-wrap justify-start">
            {rankings.map((ranking) => (
              <TabsTrigger
                key={ranking.id}
                value={String(ranking.id)}
                className="flex-none"
              >
                {ranking.name}
              </TabsTrigger>
            ))}
          </TabsList>

          {rankings.map((ranking) => {
            const state = historyByRanking[ranking.id]
            const data = state?.data ?? null
            const latestPenaltyMonth =
              data?.walkoverPenalty.months.find(
                (month) => month.penaltyReasons.length > 0
              ) ?? null

            return (
              <TabsContent
                key={ranking.id}
                value={String(ranking.id)}
                className="space-y-4"
              >
                {state?.loading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-36 w-full" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                ) : state?.error ? (
                  <p className="text-sm text-destructive">{state.error}</p>
                ) : data ? (
                  <>
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3">
                      <UserAvatar
                        name={data.player.name}
                        src={data.player.avatarUrl}
                        size={40}
                        sizes="40px"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {data.player.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ranking.name} · Posição atual:{" "}
                          {ranking.position ? `#${ranking.position}` : "-"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <StatPill
                          label={`W.O. em rodadas seguidas: ${data.walkoverPenalty.consecutive}/${data.walkoverPenalty.consecutiveTrigger}`}
                          tone={
                            data.walkoverPenalty.consecutive > 0
                              ? "warning"
                              : "neutral"
                          }
                        />
                        <StatPill
                          label={
                            data.walkoverPenalty.yearCount === null
                              ? `${data.walkoverPenalty.yearTrigger} W.O. no ano: conta a partir de ${data.walkoverPenalty.yearRuleStart.slice(0, 4)}`
                              : `W.O. no ano: ${data.walkoverPenalty.yearCount}/${data.walkoverPenalty.yearTrigger}`
                          }
                          tone={
                            (data.walkoverPenalty.yearCount ?? 0) > 0
                              ? "warning"
                              : "neutral"
                          }
                        />
                        <StatPill
                          {...penaltyHeaderPill({
                            positions: data.walkoverPenalty.penaltyPositions,
                            monthLabel: latestPenaltyMonth?.month.label ?? null,
                            reasons: latestPenaltyMonth?.penaltyReasons ?? [],
                            status: latestPenaltyMonth?.penaltyStatus,
                          })}
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Regra de ponto azul
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Acompanhe em quais meses você foi ponto azul e quantas
                          vezes foi desafiado em cada rodada.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <StatPill
                          label={
                            data.bluePoint.currentBluePoint
                              ? "Foi ponto azul neste mês"
                              : "Não foi ponto azul neste mês"
                          }
                          tone={
                            data.bluePoint.currentBluePoint ? "info" : "neutral"
                          }
                        />
                        <StatPill
                          label={`Meses como ponto azul: ${data.bluePoint.bluePointMonthsCount}`}
                          tone={data.bluePoint.bluePointMonthsCount > 0 ? "info" : "neutral"}
                        />
                        <StatPill
                          label={`Desafiado no mês: ${data.bluePoint.challengedCountInMonth}x`}
                          tone={
                            data.bluePoint.challengedCountInMonth > 0
                              ? "warning"
                              : "neutral"
                          }
                        />
                        <StatPill
                          label={`Jogos no mês: ${data.bluePoint.totalMatchesInMonth}`}
                          tone="neutral"
                        />
                      </div>
                      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {data.bluePoint.monthHistory.map((month) => (
                          <Card
                            key={`${ranking.id}-blue-point-history-${month.month.value}`}
                            className="gap-3 py-4 shadow-none"
                          >
                            <CardHeader className="space-y-2 px-4 pb-0">
                              <CardTitle className="text-sm">
                                {month.month.label}
                              </CardTitle>
                              <div className="flex flex-wrap gap-2">
                                <StatPill
                                  label={`Desafiado ${month.challengedCount}x`}
                                  tone={
                                    month.challengedCount > 0 ? "warning" : "neutral"
                                  }
                                  className="text-xs"
                                />
                                <StatPill
                                  label={`Jogos ${month.totalMatches}`}
                                  tone="neutral"
                                  className="text-xs"
                                />
                                <StatPill
                                  label={
                                    month.wasBluePoint
                                      ? "Foi ponto azul"
                                      : "Não foi ponto azul"
                                  }
                                  tone={month.wasBluePoint ? "info" : "neutral"}
                                  className="text-xs"
                                />
                              </div>
                            </CardHeader>
                          </Card>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Regra de W.O.
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Perde {data.walkoverPenalty.penaltyPositions} posições
                          quem der W.O. em {data.walkoverPenalty.consecutiveTrigger}{" "}
                          rodadas seguidas ou somar{" "}
                          {data.walkoverPenalty.yearTrigger} W.O. no ano (janeiro a
                          dezembro; conta a partir de{" "}
                          {data.walkoverPenalty.yearRuleStart.slice(0, 4)}). A perda
                          vale no próprio mês do W.O. Quem perde
                          pelos {data.walkoverPenalty.yearTrigger} no ano começa a
                          conta do ano de novo. W.O. duplo conta para os dois.
                          Desistência não conta.
                        </p>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {data.walkoverPenalty.months.map((month) => (
                          <Card key={`${ranking.id}-${month.month.value}`} className="gap-3 py-4 shadow-none">
                            <CardHeader className="space-y-2 px-4 pb-0">
                              <CardTitle className="text-sm">
                                {month.month.label}
                              </CardTitle>
                              <div className="flex flex-wrap gap-2">
                                <StatPill
                                  label={
                                    month.walkoverCount > 0
                                      ? `${month.walkoverCount} W.O. (não compareceu)`
                                      : "Sem W.O."
                                  }
                                  tone={month.walkoverCount > 0 ? "warning" : "neutral"}
                                  className="text-xs"
                                />
                                {month.walkoverCount > 0 ? (
                                  <StatPill
                                    {...penaltyMonthPill({
                                      positions: data.walkoverPenalty.penaltyPositions,
                                      reasons: month.penaltyReasons,
                                      status: month.penaltyStatus,
                                    })}
                                    className="text-xs"
                                  />
                                ) : null}
                              </div>
                            </CardHeader>
                          </Card>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Histórico de confrontos
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Últimos meses desta categoria, com ponto azul e status
                          de cada jogo.
                        </p>
                      </div>

                      {data.months.map((monthBlock) => (
                        <Card key={`${ranking.id}-${monthBlock.month.value}`} className="shadow-none">
                          <CardHeader className="space-y-3 pb-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <CardTitle className="text-sm">
                                {monthBlock.month.label}
                              </CardTitle>
                              <div className="flex flex-wrap gap-2">
                                <StatPill
                                  label={
                                    monthBlock.wasBluePoint
                                      ? "Foi ponto azul"
                                      : "Não foi ponto azul"
                                  }
                                  tone={
                                    monthBlock.wasBluePoint ? "info" : "neutral"
                                  }
                                  className="text-xs"
                                />
                              </div>
                            </div>
                            <PositionChangeSummary
                              monthSaved={monthBlock.monthSaved}
                              positionChange={monthBlock.positionChange}
                            />
                            <div className="flex flex-wrap gap-2">
                              <StatPill
                                label={`${monthBlock.stats.total} jogos`}
                                tone="neutral"
                                className="text-xs"
                              />
                              <StatPill
                                label={`${monthBlock.stats.wins} vitórias`}
                                tone="success"
                                className="text-xs"
                              />
                              <StatPill
                                label={`${monthBlock.stats.losses} derrotas`}
                                tone="danger"
                                className="text-xs"
                              />
                              <StatPill
                                label={`${monthBlock.stats.pending} pendentes`}
                                tone="warning"
                                className="text-xs"
                              />
                            </div>
                          </CardHeader>
                          <CardContent className="space-y-2">
                            {monthBlock.items.length ? (
                              <div className="space-y-2">
                                {monthBlock.items.map((challenge) => {
                                  const selectedIsChallenger =
                                    challenge.challenger.id === data.player.userId
                                  const opponent = selectedIsChallenger
                                    ? challenge.challenged
                                    : challenge.challenger
                                  const challengeDate =
                                    challenge.playedAt ?? challenge.scheduledFor

                                  return (
                                    <div
                                      key={`${ranking.id}-${monthBlock.month.value}-${challenge.id}`}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                                    >
                                      <div className="min-w-0">
                                        <p className="truncate text-sm font-medium text-foreground">
                                          {selectedIsChallenger
                                            ? "vs "
                                            : "Desafiado por "}
                                          {opponent.name}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                          {getChallengeScoreLabel(challenge)} ·{" "}
                                          {formatChallengeDateTime(challengeDate)}
                                        </p>
                                      </div>
                                      <StatPill
                                        label={getPlayerChallengeLabel(
                                          challenge,
                                          data.player.userId
                                        )}
                                        tone={getPlayerChallengeTone(
                                          challenge,
                                          data.player.userId
                                        )}
                                        className="text-xs"
                                      />
                                    </div>
                                  )
                                })}
                              </div>
                            ) : (
                              <p className="text-sm text-muted-foreground">
                                Sem confrontos neste mês.
                              </p>
                            )}
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Sem dados de histórico para esta categoria.
                  </p>
                )}
              </TabsContent>
            )
          })}
        </Tabs>
      </CardContent>
    </Card>
  )
}
