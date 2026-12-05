"use client"

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  CalendarDays,
  ChevronRight,
  CircleCheck,
  MessageCircle,
  Sparkles,
  Swords,
  Trophy,
} from "lucide-react"

import ChallengeResultForm from "@/components/dashboard/ChallengeResultForm"
import PlayerDashboard from "@/components/dashboard/PlayerDashboard"
import EmptyState from "@/components/app/EmptyState"
import SectionTitle from "@/components/app/SectionTitle"
import StatPill from "@/components/app/StatPill"
import UserAvatar from "@/components/app/UserAvatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { apiGet } from "@/lib/http"
import { parseCategoryParam } from "@/lib/domain/dashboard-category"
import { cn } from "@/lib/utils"
import { prefetchApiGet } from "@/lib/http-prefetch"
import {
  CHALLENGES_UPDATED_EVENT,
  consumeChallengesRefreshMarker,
  readChallengesRefreshMarker,
} from "@/lib/preferences/challenge-refresh-client"
import { formatDayTimeInAppTz } from "@/lib/timezone-client"
import { isCurrentOrPending } from "@/lib/ui/my-challenges"
import type { LastMonthChange } from "@/lib/ui/position-change-label"
import { buildWhatsAppUrl } from "@/lib/whatsapp"
import { scheduledDateLabel } from "@/lib/domain/challenge-schedule"
import { categorySummaryText, type CategorySummary } from "@/lib/domain/dashboard-categories"
import type { DashboardPlayer } from "@/lib/domain/dashboard-player-loader"

const statusTone = {
  scheduled: "warning",
  accepted: "success",
  declined: "danger",
  completed: "success",
  cancelled: "neutral",
} as const

const statusLabel = {
  scheduled: "Pendente",
  accepted: "Aceito",
  declined: "Recusado",
  completed: "Confirmado",
  cancelled: "Cancelado",
} as const

const resultTone = {
  win: "success",
  loss: "danger",
  pending: "neutral",
} as const

const monthKeyFromValue = (value: string | null) => {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

type DashboardData = {
  viewerId: number
  isAdmin: boolean
  // Item 1.1: só para quem não tem categoria (o admin).
  categories?: CategorySummary[] | null
  defaultRanking: {
    id: number
    name: string
    slug: string
    position: number | null
  } | null
  // Jogador com categoria: os cartões do Dashboard novo (bloco 3).
  player?: DashboardPlayer | null
  // B3: as categorias do jogador, só quando são 2 ou mais (seletor no topo).
  myCategories?: Array<{ id: number; name: string }>
  // Daqui para baixo, só para quem não tem categoria (o admin), como antes.
  round?: {
    id: number
    title: string
    referenceMonth: string
    rankingName: string
    bluePointOpensAt: string
    openChallengesAt: string
    matchesDeadline: string
    status: string
  } | null
  stats?: {
    activePlayers: number
    bluePoints: number
    challengeMonthCount: number
    pendingMonthCount: number
    myPendingCount: number
    myPosition: number | null
    rankingUpdatedAt?: string | null
    // Item 4: variação no último mês salvo (ausente em resposta antiga da API).
    lastMonthChange?: LastMonthChange | null
  }
  licensePlayers?: {
    id: number
    name: string
    avatarUrl: string | null
  }[]
  inactivePlayers?: {
    id: number
    name: string
    avatarUrl: string | null
  }[]
  received?: {
    id: number
    status: keyof typeof statusLabel
    scheduledFor: string
    dateToBeAgreed?: boolean
    opponent: string
  }[]
  myChallenges?: {
    id: number
    status: keyof typeof statusLabel
    scheduledFor: string
    roundMonth: string | null
    dateToBeAgreed?: boolean
    ranking: string
    isChallenger: boolean
    challenger: { id: number; name: string; avatarUrl: string | null; phone: string | null }
    challenged: { id: number; name: string; avatarUrl: string | null; phone: string | null }
  }[]
  recentResults?: {
    id: number
    winner: "challenger" | "challenged" | null
    result: "win" | "loss" | "pending"
    playedAt: string | null
    challenger: { id: number; name: string }
    challenged: { id: number; name: string }
    score: {
      challengerGames: number | null
      challengedGames: number | null
      challengerTiebreak: number | null
      challengedTiebreak: number | null
      challengerWalkover: boolean
      challengedWalkover: boolean
      challengerRetired: boolean
      challengedRetired: boolean
    }
  }[]
}

const EMPTY_LICENSE_PLAYERS: NonNullable<DashboardData["licensePlayers"]> = []
const EMPTY_INACTIVE_PLAYERS: NonNullable<DashboardData["inactivePlayers"]> = []
const EMPTY_RECEIVED_CHALLENGES: NonNullable<DashboardData["received"]> = []
const EMPTY_MY_CHALLENGES: NonNullable<DashboardData["myChallenges"]> = []
const EMPTY_RECENT_RESULTS: NonNullable<DashboardData["recentResults"]> = []

const DASHBOARD_CACHE_TTL_MS = 30_000

type DashboardCacheEntry = {
  // Categoria pedida ("padrao" = a primeira): cada uma tem a sua guarda.
  key: string
  data: DashboardData
  cachedAt: number
}

type DashboardFetchResult = {
  data: DashboardData | null
  error: string | null
}

let dashboardCache: DashboardCacheEntry | null = null
let dashboardInFlight: { key: string; promise: Promise<DashboardFetchResult> } | null = null

const clearDashboardCache = () => {
  dashboardCache = null
  dashboardInFlight = null
}

// "28/11 às 19:30": sem segundos (item 3 das telas).
const formatDate = (value: string | null) => formatDayTimeInAppTz(value, "-")

const formatScore = (score: NonNullable<DashboardData["recentResults"]>[number]["score"]) => {
  if (score.challengerWalkover || score.challengedWalkover) return "W.O."
  if (score.challengerRetired || score.challengedRetired) return "Desistência"
  if (score.challengerGames === null || score.challengedGames === null) return "-"
  let base = `${score.challengerGames}/${score.challengedGames}`
  if (score.challengerTiebreak !== null && score.challengedTiebreak !== null) {
    base = `${base} (${score.challengerTiebreak}/${score.challengedTiebreak})`
  }
  return base
}

export default function DashboardCards() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultOpenId, setResultOpenId] = useState<number | null>(null)
  const [challengeRefreshToken, setChallengeRefreshToken] = useState(0)
  const mountedRef = useRef(true)
  const router = useRouter()
  // Categoria pedida no endereço (?categoria=); null = a primeira.
  const categoryRef = useRef<number | null>(null)
  const lastChallengeMarkerRef = useRef<string | null>(null)
  const deferredLicensePlayers = useDeferredValue(
    data?.player?.onLeave ?? data?.licensePlayers ?? EMPTY_LICENSE_PLAYERS
  )
  const deferredInactivePlayers = useDeferredValue(
    data?.player?.inactive ?? data?.inactivePlayers ?? EMPTY_INACTIVE_PLAYERS
  )
  const deferredReceivedChallenges = useDeferredValue(
    data?.received ?? EMPTY_RECEIVED_CHALLENGES
  )
  const deferredMyChallenges = useDeferredValue(
    data?.myChallenges ?? EMPTY_MY_CHALLENGES
  )
  const deferredRecentResults = useDeferredValue(
    data?.recentResults ?? EMPTY_RECENT_RESULTS
  )

  const loadDashboard = useCallback(
    async (options?: { preserveUi?: boolean; fresh?: boolean }) => {
      const preserveUi = options?.preserveUi ?? false
      const fresh = options?.fresh ?? false
      const finish = () => {
        if (!mountedRef.current) return
        if (preserveUi) {
          setRefreshing(false)
        } else {
          setLoading(false)
        }
      }

      if (preserveUi) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }

      const category = categoryRef.current
      const requestKey = category ? String(category) : "padrao"
      const now = Date.now()
      if (
        !fresh &&
        dashboardCache &&
        dashboardCache.key === requestKey &&
        now - dashboardCache.cachedAt <= DASHBOARD_CACHE_TTL_MS
      ) {
        if (mountedRef.current) {
          setError(null)
          setData(dashboardCache.data)
        }
        finish()
        return
      }

      const pending =
        !fresh && dashboardInFlight?.key === requestKey
          ? dashboardInFlight.promise
          : apiGet<DashboardData>(category ? `/api/dashboard?categoria=${category}` : "/api/dashboard", {
              cacheTtlMs: DASHBOARD_CACHE_TTL_MS,
              fresh,
            }).then((response): DashboardFetchResult =>
              response.ok
                ? { data: response.data, error: null }
                : { data: null, error: response.message }
            )

      if (!fresh && !dashboardInFlight) {
        dashboardInFlight = { key: requestKey, promise: pending }
      }

      const result = await pending
      if (!fresh && dashboardInFlight?.promise === pending) {
        dashboardInFlight = null
      }

      if (!mountedRef.current) return
      // Trocou de categoria enquanto carregava: fica a resposta da nova.
      if (categoryRef.current !== category) {
        if (preserveUi) finish()
        return
      }

      if (!result.data) {
        setError(result.error ?? "Erro ao carregar dados.")
        finish()
        return
      }

      dashboardCache = {
        key: requestKey,
        data: result.data,
        cachedAt: Date.now(),
      }
      setError(null)
      setData(result.data)
      finish()
    },
    []
  )

  // B3: troca a categoria do Início sem sair da página.
  const selectCategory = useCallback(
    (categoryId: number) => {
      if (categoryRef.current === categoryId) return
      categoryRef.current = categoryId
      router.replace(`/dashboard?categoria=${categoryId}`, { scroll: false })
      void loadDashboard({ preserveUi: true })
    },
    [loadDashboard, router]
  )

  useEffect(() => {
    mountedRef.current = true
    categoryRef.current = parseCategoryParam(new URLSearchParams(window.location.search).get("categoria"))
    void loadDashboard()
    return () => {
      mountedRef.current = false
    }
  }, [loadDashboard])

  useEffect(() => {
    if (typeof window === "undefined") return
    const pendingMarker = consumeChallengesRefreshMarker()
    lastChallengeMarkerRef.current =
      pendingMarker ?? readChallengesRefreshMarker()
    if (pendingMarker) {
      clearDashboardCache()
      setChallengeRefreshToken((current) => current + 1)
    }

    const handleChallengesUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ marker?: string }>).detail
      const marker =
        typeof detail?.marker === "string"
          ? detail.marker
          : readChallengesRefreshMarker()
      if (!marker || marker === lastChallengeMarkerRef.current) {
        return
      }
      lastChallengeMarkerRef.current = marker
      clearDashboardCache()
      setChallengeRefreshToken((current) => current + 1)
    }

    window.addEventListener(
      CHALLENGES_UPDATED_EVENT,
      handleChallengesUpdated as EventListener
    )
    return () => {
      window.removeEventListener(
        CHALLENGES_UPDATED_EVENT,
        handleChallengesUpdated as EventListener
      )
    }
  }, [])

  useEffect(() => {
    if (challengeRefreshToken === 0) return
    void loadDashboard({
      preserveUi: true,
      fresh: true,
    })
  }, [challengeRefreshToken, loadDashboard])

  const currentRoundKey = useMemo(
    () => (data?.round ? monthKeyFromValue(data.round.referenceMonth) : null),
    [data]
  )
  const welcomeMessage = useMemo(() => {
    const pendingCount = data?.stats?.myPendingCount ?? 0
    return pendingCount > 0
      ? `Você tem ${pendingCount} desafios pendentes nesta rodada.`
      : "Sem desafios pendentes nesta rodada."
  }, [data?.stats?.myPendingCount])
  const receivedChallenges = useMemo(() => {
    return deferredReceivedChallenges.map((challenge) => ({
      ...challenge,
      scheduledLabel: scheduledDateLabel({
        status: challenge.status,
        dateToBeAgreed: challenge.dateToBeAgreed,
        formatted: formatDate(challenge.scheduledFor),
      }),
    }))
  }, [deferredReceivedChallenges])
  // Só os do mês da rodada atual e os que ainda estão sem resultado.
  const roundMonth = data?.round ? data.round.referenceMonth.slice(0, 7) : null
  const myChallenges = useMemo(() => {
    return deferredMyChallenges
      .filter((challenge) => isCurrentOrPending(challenge, roundMonth))
      .sort((left, right) => {
      const leftTime = new Date(left.scheduledFor).getTime()
      const rightTime = new Date(right.scheduledFor).getTime()
      if (leftTime !== rightTime) return rightTime - leftTime
      return right.id - left.id
    })
  }, [deferredMyChallenges, roundMonth])
  const recentResults = useMemo(() => {
    return deferredRecentResults.map((result) => ({
      ...result,
      scoreLabel: formatScore(result.score),
      playedLabel: formatDate(result.playedAt),
    }))
  }, [deferredRecentResults])

  useEffect(() => {
    if (!data) return
    prefetchApiGet("/api/rankings", { minIntervalMs: 25_000 })
    prefetchApiGet("/api/challenges/months", { minIntervalMs: 25_000 })
    if (currentRoundKey) {
      prefetchApiGet(`/api/challenges?month=${currentRoundKey}&sort=recent`, {
        minIntervalMs: 25_000,
      })
    }
  }, [currentRoundKey, data])

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <EmptyState
        title="Não foi possível carregar o dashboard"
        description={error ?? "Tente novamente em alguns instantes."}
      />
    )
  }
  const isAdmin = data.isAdmin
  const handleResultDone = () => {
    setResultOpenId(null)
    loadDashboard({ preserveUi: true, fresh: true })
  }

  // Licença (todos) e inativos (só admin): a tela do Ranking não mostra quem
  // está suspenso, então as duas listas ficam no Dashboard, como antes.
  const leaveSections = (
    <>
      <SectionTitle
        title="Jogadores em licença"
        subtitle="Voltam em breve para o ranking"
      />
      <Card>
        <CardContent className="space-y-3">
          {deferredLicensePlayers.length ? (
            deferredLicensePlayers.map((player) => (
              <div
                key={player.id}
                className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm sm:flex-row sm:items-center sm:justify-between [content-visibility:auto] [contain-intrinsic-size:72px]"
              >
                <div className="flex items-center gap-3">
                  <UserAvatar name={player.name} src={player.avatarUrl} size={36} />
                  <div>
                    <p className="font-semibold text-foreground">{player.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Licença ativa nesta rodada
                    </p>
                  </div>
                </div>
                <Badge variant="secondary">Licença</Badge>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">
              Nenhum jogador em licença nesta rodada.
            </p>
          )}
        </CardContent>
      </Card>

      {isAdmin ? (
        <>
          <SectionTitle
            title="Jogadores inativos"
            subtitle="Fora do ranking nesta rodada"
          />
          <Card>
            <CardContent className="space-y-3">
              {deferredInactivePlayers.length ? (
                deferredInactivePlayers.map((player) => (
                  <div
                    key={player.id}
                    className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm sm:flex-row sm:items-center sm:justify-between [content-visibility:auto] [contain-intrinsic-size:72px]"
                  >
                    <div className="flex items-center gap-3">
                      <UserAvatar
                        name={player.name}
                        src={player.avatarUrl}
                        size={36}
                      />
                      <div>
                        <p className="font-semibold text-foreground">
                          {player.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Inativo nesta rodada
                        </p>
                      </div>
                    </div>
                    <Badge variant="secondary">Inativo</Badge>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nenhum jogador inativo nesta rodada.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </>
  )

  return (
    <div className="space-y-8">
      <SectionTitle
        title="Dashboard"
        subtitle="Resumo do ranking neste mês"
        action={
          isAdmin ? (
            <Button
              asChild
              className="bg-success text-success-foreground hover:bg-success/90"
            >
              <Link href="/ranking">
                <Swords className="size-4" />
                Desafiar
              </Link>
            </Button>
          ) : undefined
        }
      />
      {data.myCategories && data.myCategories.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categoria">
          {data.myCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={category.id === data.defaultRanking?.id}
              onClick={() => selectCategory(category.id)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                category.id === data.defaultRanking?.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-foreground hover:bg-muted"
              )}
            >
              {category.name}
            </button>
          ))}
        </div>
      ) : null}

      {refreshing ? (
        <p className="text-xs text-muted-foreground">Atualizando dados...</p>
      ) : null}

      {data.player ? (
        <>
          <PlayerDashboard
            player={data.player}
            rankingName={data.defaultRanking?.name ?? ""}
            viewerId={data.viewerId}
            onReload={() => loadDashboard({ preserveUi: true, fresh: true })}
          />
          {leaveSections}
        </>
      ) : (
        <>
      <Card className="border-primary/20 bg-primary/10">
        <CardContent className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-primary">
            <Sparkles className="size-4" />
            <span className="text-sm font-semibold">Bem-vindo de volta!</span>
          </div>
          <p className="text-sm text-muted-foreground">
            {welcomeMessage}
          </p>
        </CardContent>
      </Card>

      <Separator />

      {data.categories ? (
        <Card>
          <CardHeader>
            <CardTitle>Categorias</CardTitle>
            <CardDescription>Rodada atual de cada categoria</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.categories.length ? (
              data.categories.map((category) => (
                <Link
                  key={category.id}
                  href={`/ranking?categoria=${category.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3 transition-colors hover:bg-muted"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-foreground">{category.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {categorySummaryText(category)}
                    </p>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma categoria ativa.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {leaveSections}

      <SectionTitle
        title="Histórico de desafios recebidos"
        subtitle="Últimos desafios recebidos"
      />
      {receivedChallenges.length ? (
        <div className="grid gap-4 md:grid-cols-3">
          {receivedChallenges.map((challenge) => (
            <Card key={challenge.id} className="shadow-none">
              <CardContent className="space-y-3 [content-visibility:auto] [contain-intrinsic-size:108px]">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-foreground">
                    {challenge.opponent}
                  </p>
                  <StatPill
                    tone={statusTone[challenge.status]}
                    label={statusLabel[challenge.status]}
                  />
                </div>
                {challenge.scheduledLabel ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <CalendarDays className="size-3" />
                    {challenge.scheduledLabel}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          title="Sem desafios recebidos"
          description="Você ainda não recebeu desafios."
        />
      )}

      <SectionTitle
        title="Meus desafios"
        subtitle="Atualize os resultados das partidas"
      />
      {myChallenges.length ? (
        <div className="space-y-3">
          {myChallenges.map((challenge) => {
            const opponent = challenge.isChallenger
              ? challenge.challenged
              : challenge.challenger
            const isPending =
              challenge.status === "scheduled" || challenge.status === "accepted"
            const whatsappUrl = isPending
              ? buildWhatsAppUrl(
                  opponent.phone,
                  `Olá ${opponent.name}, vamos combinar nosso desafio no ${challenge.ranking}?`
                )
              : null
            // Mês do desafio = mês da rodada dele (spec 2026-12-04, R2).
            const challengeKey = challenge.roundMonth
            const canUpdate =
              isPending &&
              (!currentRoundKey || challengeKey === currentRoundKey)
            const isOpen = resultOpenId === challenge.id

            return (
              <Card key={challenge.id} className="shadow-none">
                <CardContent className="space-y-4 [content-visibility:auto] [contain-intrinsic-size:136px]">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <UserAvatar
                        name={opponent.name}
                        src={opponent.avatarUrl}
                        size={40}
                      />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          {opponent.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <Badge variant="secondary">{challenge.ranking}</Badge>
                          {(() => {
                            const label = scheduledDateLabel({
                              status: challenge.status,
                              dateToBeAgreed: challenge.dateToBeAgreed,
                              formatted: formatDate(challenge.scheduledFor),
                            })
                            return label ? <span>{label}</span> : null
                          })()}
                          <StatPill
                            tone={statusTone[challenge.status]}
                            label={statusLabel[challenge.status]}
                          />
                        </div>
                      </div>
                    </div>
                    {canUpdate || whatsappUrl ? (
                      <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
                        {whatsappUrl ? (
                          <Button
                            asChild
                            className="w-full bg-[#25D366] text-white shadow-sm hover:bg-[#1ebe5b] sm:w-auto"
                          >
                            <a href={whatsappUrl} target="_blank" rel="noreferrer">
                              <MessageCircle className="size-4" />
                              WhatsApp
                            </a>
                          </Button>
                        ) : null}
                        {canUpdate ? (
                          <Button
                            variant="default"
                            className="w-full shadow-sm sm:w-auto"
                            onClick={() => setResultOpenId(challenge.id)}
                          >
                            Atualizar placar
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {isOpen ? (
                    <ChallengeResultForm
                      challenge={{
                        id: challenge.id,
                        scheduledFor: challenge.scheduledFor,
                        challengerName: challenge.challenger.name,
                        challengedName: challenge.challenged.name,
                      }}
                      onDone={handleResultDone}
                      onCancel={() => setResultOpenId(null)}
                    />
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      ) : (
        <EmptyState
          title="Sem desafios nesta rodada"
          description="Aqui aparecem os desafios do mês e os que ainda estão sem resultado."
        />
      )}

      <SectionTitle
        title="Resultados recentes"
        subtitle="Suas últimas partidas confirmadas"
      />
      {recentResults.length ? (
        <div className="grid gap-4 md:grid-cols-3">
          {recentResults.map((result) => (
            <Card key={result.id} className="shadow-none">
              <CardContent className="space-y-3 [content-visibility:auto] [contain-intrinsic-size:108px]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Trophy className="size-4 text-primary" />
                    {result.challenger.name} (desafiante) x {result.challenged.name}
                  </div>
                  <StatPill
                    tone={resultTone[result.result]}
                    label={
                      result.result === "win"
                        ? "Vitória"
                        : result.result === "loss"
                        ? "Derrota"
                        : "Pendente"
                    }
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{result.scoreLabel}</span>
                  <div className="flex items-center gap-1">
                    <CircleCheck className="size-3 text-success" />
                    {result.playedLabel}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          title="Sem resultados recentes"
          description="Quando um desafio for concluído, ele aparecerá aqui."
        />
      )}
        </>
      )}
    </div>
  )
}
