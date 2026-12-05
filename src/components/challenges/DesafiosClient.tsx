"use client"

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { CircleX, Clock, Filter, Flag, Swords, Trophy, UserX, Users, X } from "lucide-react"

import ChallengeCard, {
  type ChallengeItem,
} from "@/components/challenges/ChallengeCard"
import EmptyState from "@/components/app/EmptyState"
import SectionTitle from "@/components/app/SectionTitle"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { apiGet, apiPost } from "@/lib/http"
import {
  desafiosView,
  onlyMineEmptyApplies,
  onlyMineEmptyText,
  summaryCards,
  visibleChallenges,
} from "@/lib/ui/challenge-summary"
import { prefetchApiGet } from "@/lib/http-prefetch"
import {
  consumeRankingVisibilityRefreshMarker,
  RANKING_VISIBILITY_UPDATED_EVENT,
  readRankingVisibilityRefreshMarker,
} from "@/lib/preferences/ranking-visibility-client"
import {
  CHALLENGES_UPDATED_EVENT,
  consumeChallengesRefreshMarker,
  markChallengesUpdated,
  readChallengesRefreshMarker,
} from "@/lib/preferences/challenge-refresh-client"
import { pickDefaultChallengeMonth } from "@/lib/ui/challenge-months"
import { noRoundText } from "@/lib/ui/no-round-text"
import {
  formatMonthYearInAppTz,
  nowInAppTimeZone,
  toDateTimeInputInAppTz,
} from "@/lib/timezone-client"

type RankingItem = {
  id: number
  name: string
  slug: string
}

type ChallengesResponse = {
  items: ChallengeItem[]
  isAdmin: boolean
  isStaff: boolean
}

const monthValue = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

const monthLabel = (date: Date) => formatMonthYearInAppTz(date)

const monthDateFromValue = (value: string) => {
  const [yearRaw, monthRaw] = value.split("-")
  const year = Number(yearRaw)
  const month = Number(monthRaw)
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return new Date(value)
  }
  return new Date(year, month - 1, 1)
}

const mapMonthsToOptions = (values: string[], labels: Record<string, string> = {}) =>
  values
    .map((value) => ({ value, label: labels[value] ?? monthLabel(monthDateFromValue(value)) }))
    .sort((a, b) => b.value.localeCompare(a.value))

const formatName = (
  first?: string | null,
  last?: string | null,
  nickname?: string | null
) => {
  const full = `${first ?? ""} ${last ?? ""}`.trim()
  const nick = (nickname ?? "").trim()
  if (!full && !nick) return "Jogador"
  if (nick && full) return `${full} \"${nick}\"`
  return nick || full
}

const statusOptions = [
  { value: "all", label: "Todos" },
  { value: "scheduled", label: "Pendentes" },
  { value: "accepted", label: "Aceitos" },
  { value: "declined", label: "Recusados" },
  { value: "completed", label: "Concluídos" },
  { value: "cancelled", label: "Cancelados" },
]

const sortOptions = [
  { value: "recent", label: "Mais recentes" },
  { value: "oldest", label: "Mais antigos" },
  { value: "pending_first", label: "Pendentes primeiro" },
  { value: "completed_first", label: "Concluídos primeiro" },
  { value: "played_recent", label: "Resultados recentes" },
  { value: "challenger", label: "Nome do desafiante" },
]

type RankingPlayer = {
  userId: number
  position: number
  firstName: string
  lastName: string
  nickname: string | null
  isSuspended: boolean
}

type RankingPlayersResponse = {
  players: RankingPlayer[]
  suspended: RankingPlayer[]
}

type MonthOption = {
  value: string
  label: string
}

type MonthsResponse = {
  months: string[]
  currentMonth?: string | null
  monthsWithChallenges?: string[]
  // Nome curto de cada rodada ("1ª/2027 · fev") e, sem rodada aberta, a próxima.
  labels?: Record<string, string>
  nextRound?: { label: string; opensAt: string } | null
}

// R9 (rodadas independentes): aviso acima do filtro sem rodada aberta nas
// categorias de quem vê.
const noRoundFor = (data: MonthsResponse) =>
  data.currentMonth ? null : noRoundText(data.nextRound ?? null)

// Mês em que a tela abre: a rodada aberta se ela já tem desafio; senão o último
// mês com jogos (decisão de 03/12/2026). Só escolhe meses que estão na lista.
const defaultMonthFor = (
  data: MonthsResponse,
  list: MonthOption[],
  current: string
) => {
  const inList = (value: string) => list.some((item) => item.value === value)
  return (
    pickDefaultChallengeMonth({
      months: list.map((item) => item.value),
      currentMonth: inList(current) ? current : null,
      monthsWithChallenges: (data.monthsWithChallenges ?? []).filter(inList),
    }) ?? undefined
  )
}

// Item 4.1: ícone e cor de cada cartão de resumo.
const metricIcons = {
  games: Swords,
  pending: Clock,
  wins: Trophy,
  losses: CircleX,
  done: Swords,
  wo: UserX,
  double_wo: Users,
  retired: Flag,
} as const
const metricIconClass = {
  games: "text-primary",
  pending: "text-warning",
  wins: "text-success",
  losses: "text-destructive",
  done: "text-primary",
  wo: "text-warning",
  double_wo: "text-destructive",
  retired: "text-muted-foreground",
} as const

const DESAFIOS_CACHE_TTL_MS = 30_000
const MAX_CHALLENGES_CACHE_ENTRIES = 120
const MAX_RANKING_PLAYERS_CACHE_ENTRIES = 80

type CacheEntry<T> = {
  data: T
  cachedAt: number
}

let rankingsCache: CacheEntry<RankingItem[]> | null = null
let monthsCache: CacheEntry<MonthsResponse> | null = null
const challengesCache = new Map<string, CacheEntry<ChallengesResponse>>()
const rankingPlayersCache = new Map<string, CacheEntry<RankingPlayersResponse>>()
let rankingsInFlight: Promise<RankingItem[] | null> | null = null
let monthsInFlight: Promise<MonthsResponse | null> | null = null
const challengesInFlight = new Map<string, Promise<ChallengesResponse | null>>()
const rankingPlayersInFlight = new Map<
  string,
  Promise<RankingPlayersResponse | null>
>()

const nowMs = () => Date.now()

const isFresh = (cachedAt: number) => nowMs() - cachedAt <= DESAFIOS_CACHE_TTL_MS

const pruneMapCache = <T,>(
  map: Map<string, CacheEntry<T>>,
  maxEntries: number
) => {
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value
    if (oldestKey === undefined) break
    map.delete(oldestKey)
  }
}

const writeChallengesCache = (key: string, data: ChallengesResponse) => {
  challengesCache.set(key, {
    data,
    cachedAt: nowMs(),
  })
  pruneMapCache(challengesCache, MAX_CHALLENGES_CACHE_ENTRIES)
}

const writeRankingPlayersCache = (
  key: string,
  data: RankingPlayersResponse
) => {
  rankingPlayersCache.set(key, {
    data,
    cachedAt: nowMs(),
  })
  pruneMapCache(rankingPlayersCache, MAX_RANKING_PLAYERS_CACHE_ENTRIES)
}

const clearChallengesCaches = () => {
  challengesCache.clear()
  monthsCache = null
  monthsInFlight = null
  challengesInFlight.clear()
}

const clearDesafiosClientCaches = () => {
  rankingsCache = null
  rankingsInFlight = null
  monthsCache = null
  monthsInFlight = null
  challengesCache.clear()
  challengesInFlight.clear()
  rankingPlayersCache.clear()
  rankingPlayersInFlight.clear()
}

export default function DesafiosClient() {
  const [isAdmin, setIsAdmin] = useState(false)
  // Equipe (admin ou colaborador): vê o clube, sem "Só os meus". null = ainda carregando.
  const [isStaff, setIsStaff] = useState<boolean | null>(null)
  const [rankings, setRankings] = useState<RankingItem[]>([])
  const [rankingFilter, setRankingFilter] = useState("all")
  const [monthFilter, setMonthFilter] = useState(monthValue(nowInAppTimeZone()))
  const [statusFilter, setStatusFilter] = useState("all")
  const [sortFilter, setSortFilter] = useState("recent")
  const [challenges, setChallenges] = useState<ChallengeItem[]>([])
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [createRankingId, setCreateRankingId] = useState("")
  const [createChallengerId, setCreateChallengerId] = useState("")
  const [createChallengedId, setCreateChallengedId] = useState("")
  const [createScheduledFor, setCreateScheduledFor] = useState(
    toDateTimeInputInAppTz(nowInAppTimeZone())
  )
  const [createResultType, setCreateResultType] = useState("none")
  const [createChallengerGames, setCreateChallengerGames] = useState("")
  const [createChallengedGames, setCreateChallengedGames] = useState("")
  const [createChallengerTiebreak, setCreateChallengerTiebreak] = useState("")
  const [createChallengedTiebreak, setCreateChallengedTiebreak] = useState("")
  const [createPlayers, setCreatePlayers] = useState<RankingPlayer[]>([])
  const [createLoading, setCreateLoading] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createSuccess, setCreateSuccess] = useState<string | null>(null)
  const [createPlayersLoading, setCreatePlayersLoading] = useState(false)
  // Desafio manual (6.5): prévia da rodada e dos avisos fora da regra, e o motivo.
  const [createCheck, setCreateCheck] = useState<{
    loading: boolean
    roundLabel: string | null
    warnings: string[]
    error: string | null
  } | null>(null)
  const [createReason, setCreateReason] = useState("")
  const [monthOptions, setMonthOptions] = useState<MonthOption[]>([])
  const [noRound, setNoRound] = useState<{ title: string; description: string } | null>(null)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  // Item 4.1: o jogador começa vendo só os desafios dele.
  const [onlyMine, setOnlyMine] = useState(true)
  const [visibilityRefreshToken, setVisibilityRefreshToken] = useState(0)
  const initializedRef = useRef(false)
  const lastVisibilityMarkerRef = useRef<string | null>(null)
  const lastChallengeMarkerRef = useRef<string | null>(null)
  const challengesRef = useRef<ChallengeItem[]>([])
  const deferredChallenges = useDeferredValue(challenges)
  const filtersRef = useRef({
    rankingFilter: "all",
    monthFilter: monthValue(nowInAppTimeZone()),
    statusFilter: "all",
    sortFilter: "recent",
  })

  const fallbackMonths = useMemo(() => {
    const list: MonthOption[] = []
    const now = nowInAppTimeZone()
    const base = new Date(now.getFullYear(), now.getMonth(), 1)
    for (let index = 0; index < 6; index += 1) {
      const date = new Date(base)
      date.setMonth(base.getMonth() - index)
      list.push({ value: monthValue(date), label: monthLabel(date) })
    }
    return list
  }, [])

  const months = monthOptions.length ? monthOptions : fallbackMonths
  const rankingSelectOptions = useMemo(
    () =>
      rankings.map((ranking) => ({
        value: String(ranking.id),
        label: ranking.name,
      })),
    [rankings]
  )
  const createPlayerSelectOptions = useMemo(
    () =>
      createPlayers.map((player) => {
        const name = formatName(player.firstName, player.lastName, player.nickname)
        return {
          value: String(player.userId),
          label: player.isSuspended || !player.position ? `Licença · ${name}` : `${player.position}º · ${name}`,
        }
      }),
    [createPlayers]
  )

  // Item 4.1: cartões do jogador (os números dele) ou do clube (equipe).
  const view = desafiosView(isStaff, onlyMine)
  const metricCards = useMemo(
    () => summaryCards(deferredChallenges, view.cards),
    [deferredChallenges, view.cards]
  )
  const showOnlyMine = view.onlyMine
  const listedChallenges = useMemo(
    () => visibleChallenges(deferredChallenges, showOnlyMine),
    [deferredChallenges, showOnlyMine]
  )
  const mineCount = useMemo(
    () => deferredChallenges.filter((challenge) => challenge.isViewerChallenge).length,
    [deferredChallenges]
  )

  useEffect(() => {
    filtersRef.current = {
      rankingFilter,
      monthFilter,
      statusFilter,
      sortFilter,
    }
  }, [rankingFilter, monthFilter, statusFilter, sortFilter])

  useEffect(() => {
    challengesRef.current = challenges
  }, [challenges])

  useEffect(() => {
    if (typeof window === "undefined") return
    const pendingMarker = consumeRankingVisibilityRefreshMarker()
    lastVisibilityMarkerRef.current =
      pendingMarker ?? readRankingVisibilityRefreshMarker()
    if (pendingMarker) {
      clearDesafiosClientCaches()
      setRankingFilter("all")
      setVisibilityRefreshToken((current) => current + 1)
    }

    const pendingChallengeMarker = consumeChallengesRefreshMarker()
    lastChallengeMarkerRef.current =
      pendingChallengeMarker ?? readChallengesRefreshMarker()
    if (pendingChallengeMarker) {
      clearDesafiosClientCaches()
      setVisibilityRefreshToken((current) => current + 1)
    }

    const handleVisibilityUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ marker?: string }>).detail
      const marker =
        typeof detail?.marker === "string"
          ? detail.marker
          : readRankingVisibilityRefreshMarker()
      if (!marker || marker === lastVisibilityMarkerRef.current) {
        return
      }
      lastVisibilityMarkerRef.current = marker
      clearDesafiosClientCaches()
      setRankingFilter("all")
      setVisibilityRefreshToken((current) => current + 1)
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
      clearDesafiosClientCaches()
      setVisibilityRefreshToken((current) => current + 1)
    }

    window.addEventListener(
      RANKING_VISIBILITY_UPDATED_EVENT,
      handleVisibilityUpdated as EventListener
    )
    window.addEventListener(
      CHALLENGES_UPDATED_EVENT,
      handleChallengesUpdated as EventListener
    )
    return () => {
      window.removeEventListener(
        RANKING_VISIBILITY_UPDATED_EVENT,
        handleVisibilityUpdated as EventListener
      )
      window.removeEventListener(
        CHALLENGES_UPDATED_EVENT,
        handleChallengesUpdated as EventListener
      )
    }
  }, [])

  const loadRankings = useCallback(async () => {
    if (rankingsCache && isFresh(rankingsCache.cachedAt)) {
      setRankings(rankingsCache.data)
      return
    }

    if (rankingsInFlight) {
      const inflightData = await rankingsInFlight
      if (inflightData) {
        setRankings(inflightData)
      }
      return
    }

    const pending = apiGet<RankingItem[]>("/api/rankings")
      .then((response) => (response.ok ? response.data : null))
      .finally(() => {
        if (rankingsInFlight === pending) {
          rankingsInFlight = null
        }
      })

    rankingsInFlight = pending
    const data = await pending
    if (data) {
      rankingsCache = {
        data,
        cachedAt: nowMs(),
      }
      setRankings(data)
    }
  }, [])

  const loadMonths = useCallback(async () => {
    if (monthsCache && isFresh(monthsCache.cachedAt)) {
      const current =
        monthsCache.data.currentMonth ?? monthValue(nowInAppTimeZone())
      const list = mapMonthsToOptions(monthsCache.data.months, monthsCache.data.labels)

      const defaultMonth = defaultMonthFor(monthsCache.data, list, current)

      setMonthOptions(list)
      setNoRound(noRoundFor(monthsCache.data))
      if (defaultMonth) {
        setMonthFilter(defaultMonth)
        return defaultMonth
      }
      return current
    }

    if (monthsInFlight) {
      const inflightData = await monthsInFlight
      if (!inflightData) {
        setMonthOptions([])
        return monthValue(new Date())
      }
      const current = inflightData.currentMonth ?? monthValue(nowInAppTimeZone())
      const list = mapMonthsToOptions(inflightData.months, inflightData.labels)
      const defaultMonth = defaultMonthFor(inflightData, list, current)
      setMonthOptions(list)
      setNoRound(noRoundFor(inflightData))
      if (defaultMonth) {
        setMonthFilter(defaultMonth)
        return defaultMonth
      }
      return current
    }

    const pending = apiGet<MonthsResponse>(
      "/api/challenges/months"
    )
      .then((response) => (response.ok ? response.data : null))
      .finally(() => {
        if (monthsInFlight === pending) {
          monthsInFlight = null
        }
      })

    monthsInFlight = pending
    const data = await pending
    if (!data) {
      setMonthOptions([])
      return monthValue(new Date())
    }

    const current = data.currentMonth ?? monthValue(nowInAppTimeZone())
    const list = mapMonthsToOptions(data.months, data.labels)

    monthsCache = {
      data,
      cachedAt: nowMs(),
    }

    const defaultMonth = defaultMonthFor(data, list, current)

    setMonthOptions(list)
    setNoRound(noRoundFor(data))
    if (defaultMonth) {
      setMonthFilter(defaultMonth)
      return defaultMonth
    }
    return current
  }, [])

  const loadChallenges = useCallback(
    async (
      monthOverride?: string,
      options?: { bypassCache?: boolean }
    ) => {
      const filters = filtersRef.current
      const params = new URLSearchParams()
      if (filters.rankingFilter !== "all") params.set("ranking", filters.rankingFilter)
      const selectedMonth = monthOverride ?? filters.monthFilter
      if (selectedMonth) params.set("month", selectedMonth)
      if (filters.statusFilter !== "all") params.set("status", filters.statusFilter)
      if (filters.sortFilter) params.set("sort", filters.sortFilter)
      const queryKey = params.toString()
      const inFlightKey = options?.bypassCache ? `${queryKey}:fresh` : queryKey
      const requestParams = new URLSearchParams(params)
      if (options?.bypassCache) {
        requestParams.set("fresh", "1")
      }

      const cached = challengesCache.get(queryKey)
      if (!options?.bypassCache && cached && isFresh(cached.cachedAt)) {
        setChallenges(cached.data.items)
        setIsAdmin(cached.data.isAdmin)
        setIsStaff(Boolean(cached.data.isStaff))
        setLoading(false)
        setRefreshing(false)
        setError(null)
        return
      }

      const pendingCached = challengesInFlight.get(inFlightKey)
      if (pendingCached) {
        const inflightData = await pendingCached
        if (!inflightData) {
          setError("Erro ao carregar dados.")
          setLoading(false)
          setRefreshing(false)
          return
        }
        setChallenges(inflightData.items)
        setIsAdmin(inflightData.isAdmin)
        setIsStaff(Boolean(inflightData.isStaff))
        setLoading(false)
        setRefreshing(false)
        setError(null)
        return
      }

      const preserveUi = challengesRef.current.length > 0
      if (preserveUi) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }
      setError(null)

      const pending = apiGet<ChallengesResponse>(
        `/api/challenges?${requestParams.toString()}`,
        {
          fresh: Boolean(options?.bypassCache),
        }
      )
        .then((response) => (response.ok ? response.data : null))
        .finally(() => {
          if (challengesInFlight.get(inFlightKey) === pending) {
            challengesInFlight.delete(inFlightKey)
          }
        })

      challengesInFlight.set(inFlightKey, pending)
      const data = await pending

      if (!data) {
        setError("Erro ao carregar dados.")
        setLoading(false)
        setRefreshing(false)
        return
      }

      writeChallengesCache(queryKey, data)
      setChallenges(data.items)
      setIsAdmin(data.isAdmin)
      setIsStaff(Boolean(data.isStaff))
      setLoading(false)
      setRefreshing(false)
    },
    []
  )

  const handleMonthFilterChange = useCallback(
    (value: string) => {
      setMonthFilter(value)
      void loadChallenges(value)
    },
    [loadChallenges]
  )

  const handleChallengeActionComplete = useCallback(() => {
    clearChallengesCaches()
    markChallengesUpdated()
    void loadChallenges(undefined, { bypassCache: true })
  }, [loadChallenges])

  const applyFilters = useCallback(() => {
    void loadChallenges()
  }, [loadChallenges])

  const challengeCards = useMemo(
    () =>
      [...listedChallenges]
        .sort((a, b) => {
          if (a.isViewerChallenge === b.isViewerChallenge) return 0
          return a.isViewerChallenge ? -1 : 1
        })
        .map((challenge, index) => (
        <ChallengeCard
          key={challenge.id}
          challenge={challenge}
          isAdmin={isAdmin}
          onActionComplete={handleChallengeActionComplete}
          className={
            challenge.isViewerChallenge
              ? "border-sky-300 bg-sky-100/90 ring-1 ring-sky-200/80 dark:border-primary/60 dark:bg-[#1a2328] dark:ring-primary/30 [content-visibility:auto] [contain-intrinsic-size:144px]"
              : index % 2 === 0
              ? "bg-sky-50/80 dark:bg-card [content-visibility:auto] [contain-intrinsic-size:144px]"
              : "bg-white dark:bg-muted [content-visibility:auto] [contain-intrinsic-size:144px]"
          }
        />
      )),
    [listedChallenges, handleChallengeActionComplete, isAdmin]
  )

  useEffect(() => {
    if (initializedRef.current) return
    initializedRef.current = true

    const init = async () => {
      const initialMonth = filtersRef.current.monthFilter
      const rankingsPromise = loadRankings()
      const monthsPromise = loadMonths()
      const challengesPromise = loadChallenges(initialMonth)
      const current = await monthsPromise
      if (current && current !== initialMonth) {
        await loadChallenges(current)
      } else {
        await challengesPromise
      }
      await rankingsPromise
    }
    void init()
  }, [loadRankings, loadMonths, loadChallenges])

  useEffect(() => {
    if (visibilityRefreshToken === 0) return
    let mounted = true

    const refreshAfterVisibilityChange = async () => {
      const currentMonth = await loadMonths()
      if (!mounted) return
      await loadRankings()
      if (!mounted) return
      await loadChallenges(currentMonth, { bypassCache: true })
    }

    void refreshAfterVisibilityChange()
    return () => {
      mounted = false
    }
  }, [visibilityRefreshToken, loadChallenges, loadMonths, loadRankings])

  useEffect(() => {
    if (!months.length) return
    const hasCurrent = months.some((option) => option.value === monthFilter)
    if (!hasCurrent) {
      setMonthFilter(months[0]?.value ?? monthValue(nowInAppTimeZone()))
    }
  }, [months, monthFilter])

  useEffect(() => {
    if (!deferredChallenges.length) return
    prefetchApiGet("/api/dashboard", { minIntervalMs: 25_000 })
    prefetchApiGet("/api/rankings", { minIntervalMs: 25_000 })
  }, [deferredChallenges.length])

  useEffect(() => {
    if (!isAdmin) return
    if (!rankings.length) return
    setCreateRankingId((current) => {
      if (current) return current
      if (rankingFilter !== "all") return rankingFilter
      return String(rankings[0]?.id ?? "")
    })
  }, [isAdmin, rankings, rankingFilter])

  useEffect(() => {
    if (!isAdmin || !showCreate || !createRankingId) return
    let mounted = true
    const loadPlayers = async () => {
      const cached = rankingPlayersCache.get(createRankingId)
      if (cached && isFresh(cached.cachedAt)) {
        const combined = [...cached.data.players, ...cached.data.suspended]
        setCreatePlayers(combined)
        setCreatePlayersLoading(false)
        return
      }

      const pendingCached = rankingPlayersInFlight.get(createRankingId)
      if (pendingCached) {
        const inflightData = await pendingCached
        if (!mounted) return
        if (!inflightData) {
          setCreatePlayers([])
          setCreatePlayersLoading(false)
          return
        }
        const combined = [...inflightData.players, ...inflightData.suspended]
        setCreatePlayers(combined)
        setCreatePlayersLoading(false)
        return
      }

      setCreatePlayersLoading(true)
      const pending = apiGet<RankingPlayersResponse>(
        `/api/rankings/${createRankingId}/players?compact=1`
      )
        .then((response) => (response.ok ? response.data : null))
        .finally(() => {
          if (rankingPlayersInFlight.get(createRankingId) === pending) {
            rankingPlayersInFlight.delete(createRankingId)
          }
        })

      rankingPlayersInFlight.set(createRankingId, pending)
      const data = await pending
      if (!mounted) return

      if (!data) {
        setCreatePlayers([])
        setCreatePlayersLoading(false)
        return
      }

      writeRankingPlayersCache(createRankingId, data)
      const combined = [...data.players, ...data.suspended]
      setCreatePlayers(combined)
      setCreatePlayersLoading(false)
    }

    setCreateChallengerId("")
    setCreateChallengedId("")
    setCreateError(null)
    setCreateSuccess(null)
    setCreateResultType("none")
    setCreateChallengerGames("")
    setCreateChallengedGames("")
    setCreateChallengerTiebreak("")
    setCreateChallengedTiebreak("")
    loadPlayers()

    return () => {
      mounted = false
    }
  }, [isAdmin, showCreate, createRankingId])

  // Com os dois jogadores escolhidos, a rota diz a rodada e o que está fora da
  // regra, sem criar nada (dry_run).
  useEffect(() => {
    setCreateReason("")
    if (!isAdmin || !createRankingId || !createChallengerId || !createChallengedId) {
      setCreateCheck(null)
      return
    }
    if (createChallengerId === createChallengedId) {
      setCreateCheck({ loading: false, roundLabel: null, warnings: [], error: "Selecione jogadores diferentes." })
      return
    }
    let active = true
    setCreateCheck({ loading: true, roundLabel: null, warnings: [], error: null })
    apiPost<{ dryRun: true; roundLabel: string; warnings: string[] }>("/api/challenges", {
      ranking_id: Number(createRankingId),
      challenger_id: Number(createChallengerId),
      challenged_id: Number(createChallengedId),
      dry_run: true,
    }).then((response) => {
      if (!active) return
      setCreateCheck(
        response.ok
          ? { loading: false, roundLabel: response.data.roundLabel, warnings: response.data.warnings, error: null }
          : { loading: false, roundLabel: null, warnings: [], error: response.message }
      )
    })
    return () => {
      active = false
    }
  }, [isAdmin, createRankingId, createChallengerId, createChallengedId])

  const createWarnings = createCheck?.warnings ?? []
  const createBlocked =
    !createCheck || createCheck.loading || Boolean(createCheck.error) || (createWarnings.length > 0 && !createReason.trim())

  const handleCreateChallenge = async () => {
    if (!createRankingId || !createChallengerId || !createChallengedId) {
      setCreateError("Selecione ranking, desafiante e desafiado.")
      return
    }

    if (createChallengerId === createChallengedId) {
      setCreateError("Selecione jogadores diferentes.")
      return
    }

    const resultType = createResultType
    let resultPayload: Record<string, unknown> | null = null

    if (resultType !== "none") {
      if (resultType === "score") {
        if (!createChallengerGames.trim() || !createChallengedGames.trim()) {
          setCreateError("Informe o placar do resultado.")
          return
        }

        const challengerGames = Number(createChallengerGames)
        const challengedGames = Number(createChallengedGames)

        if (
          !Number.isInteger(challengerGames) ||
          !Number.isInteger(challengedGames) ||
          challengerGames < 0 ||
          challengedGames < 0
        ) {
          setCreateError("Informe o placar do resultado.")
          return
        }

        if (challengerGames === challengedGames) {
          setCreateError("O placar não pode ser empate.")
          return
        }

        const challengerTiebreak = createChallengerTiebreak.trim()
          ? Number(createChallengerTiebreak)
          : null
        const challengedTiebreak = createChallengedTiebreak.trim()
          ? Number(createChallengedTiebreak)
          : null

        if (
          (challengerTiebreak !== null && challengedTiebreak === null) ||
          (challengerTiebreak === null && challengedTiebreak !== null)
        ) {
          setCreateError("Informe o tiebreak para ambos os jogadores.")
          return
        }

        if (
          challengerTiebreak !== null &&
          challengedTiebreak !== null &&
          (!Number.isInteger(challengerTiebreak) ||
            !Number.isInteger(challengedTiebreak) ||
            challengerTiebreak < 0 ||
            challengedTiebreak < 0)
        ) {
          setCreateError("Informe o tiebreak corretamente.")
          return
        }

        resultPayload = {
          winner: challengerGames > challengedGames ? "challenger" : "challenged",
          played_at: createScheduledFor || undefined,
          challenger_games: challengerGames,
          challenged_games: challengedGames,
          challenger_tiebreak: challengerTiebreak,
          challenged_tiebreak: challengedTiebreak,
        }
      } else if (resultType === "wo_challenger") {
        resultPayload = {
          winner: "challenger",
          played_at: createScheduledFor || undefined,
          challenged_walkover: true,
        }
      } else if (resultType === "wo_challenged") {
        resultPayload = {
          winner: "challenged",
          played_at: createScheduledFor || undefined,
          challenger_walkover: true,
        }
      } else if (resultType === "retired_challenger") {
        resultPayload = {
          winner: "challenged",
          played_at: createScheduledFor || undefined,
          challenger_retired: true,
        }
      } else if (resultType === "retired_challenged") {
        resultPayload = {
          winner: "challenger",
          played_at: createScheduledFor || undefined,
          challenged_retired: true,
        }
      } else if (resultType === "double_wo") {
        resultPayload = {
          double_walkover: true,
          played_at: createScheduledFor || undefined,
        }
      }
    }

    setCreateLoading(true)
    setCreateError(null)
    setCreateSuccess(null)

    const response = await apiPost<{ id: number }>("/api/challenges", {
      ranking_id: Number(createRankingId),
      challenger_id: Number(createChallengerId),
      challenged_id: Number(createChallengedId),
      scheduled_for: createScheduledFor || undefined,
      reason: createReason.trim() || undefined,
    })

    if (!response.ok) {
      setCreateError(response.message)
      setCreateLoading(false)
      return
    }

    const challengeId = response.data.id
    markChallengesUpdated()

    if (resultPayload) {
      const resultResponse = await apiPost(
        `/api/challenges/${challengeId}/result`,
        resultPayload
      )

      if (!resultResponse.ok) {
        setCreateError(
          `Desafio criado, mas falhou registrar resultado: ${resultResponse.message}`
        )
        setCreateLoading(false)
        clearChallengesCaches()
        loadChallenges(undefined, { bypassCache: true })
        return
      }

      markChallengesUpdated()
      setCreateSuccess("Desafio criado e resultado registrado.")
    } else {
      setCreateSuccess("Desafio criado com sucesso.")
    }

    setCreateLoading(false)
    // A dupla já jogou nesta rodada: limpa a escolha para o próximo desafio.
    setCreateChallengerId("")
    setCreateChallengedId("")
    clearChallengesCaches()
    loadChallenges(undefined, { bypassCache: true })
    loadMonths()
  }

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Desafios"
        subtitle="Filtre por categoria e acompanhe seus desafios"
        action={
          isAdmin ? (
            <Button variant="outline" onClick={() => setShowCreate(!showCreate)}>
              {showCreate ? "Fechar" : "Novo desafio"}
            </Button>
          ) : undefined
        }
      />

      {isAdmin && showCreate ? (
        <Card>
          <CardContent className="space-y-4 py-6">
            <div>
              <p className="text-sm font-semibold text-foreground">
                Criar desafio manual
              </p>
              <p className="text-xs text-muted-foreground">
                Escolha o ranking, os jogadores e a data do desafio.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="create-ranking">Ranking</Label>
                <Select
                  value={createRankingId}
                  onValueChange={setCreateRankingId}
                >
                  <SelectTrigger id="create-ranking" className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {rankingSelectOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-date">Data do desafio</Label>
                <Input
                  id="create-date"
                  type="datetime-local"
                  value={createScheduledFor}
                  onChange={(event) => setCreateScheduledFor(event.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="create-challenger">Desafiante</Label>
                <Select
                  value={createChallengerId}
                  onValueChange={setCreateChallengerId}
                  disabled={!createRankingId || createPlayersLoading}
                >
                  <SelectTrigger id="create-challenger" className="w-full">
                    <SelectValue
                      placeholder={
                        createPlayersLoading
                          ? "Carregando..."
                          : "Selecione"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {createPlayerSelectOptions.map((option) => (
                      <SelectItem
                        key={`challenger-${option.value}`}
                        value={option.value}
                      >
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-challenged">Desafiado</Label>
                <Select
                  value={createChallengedId}
                  onValueChange={setCreateChallengedId}
                  disabled={!createRankingId || createPlayersLoading}
                >
                  <SelectTrigger id="create-challenged" className="w-full">
                    <SelectValue
                      placeholder={
                        createPlayersLoading
                          ? "Carregando..."
                          : "Selecione"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {createPlayerSelectOptions.map((option) => (
                      <SelectItem
                        key={`challenged-${option.value}`}
                        value={option.value}
                      >
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {createCheck ? (
              <div className="space-y-2" aria-live="polite">
                {createCheck.loading ? (
                  <p className="text-xs text-muted-foreground">Conferindo a rodada e a regra...</p>
                ) : createCheck.error ? (
                  <p className="text-xs text-destructive" role="alert">
                    {createCheck.error}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">Vai para a {createCheck.roundLabel} (aberta).</p>
                )}
                {createWarnings.length ? (
                  <div className="space-y-2 rounded-lg border border-warning/30 bg-warning/15 p-3">
                    <ul className="space-y-1 text-xs text-warning">
                      {createWarnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                    <div className="space-y-1">
                      <Label htmlFor="create-reason">Motivo (obrigatório)</Label>
                      <Input
                        id="create-reason"
                        maxLength={500}
                        value={createReason}
                        onChange={(event) => setCreateReason(event.target.value)}
                        placeholder="Por que este desafio fora da regra?"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Resultado (opcional)
                </p>
                <p className="text-xs text-muted-foreground">
                  Informe o resultado agora ou deixe em branco para registrar depois.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="create-result-type">Tipo de resultado</Label>
                  <Select
                    value={createResultType}
                    onValueChange={setCreateResultType}
                  >
                    <SelectTrigger id="create-result-type" className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem resultado</SelectItem>
                      <SelectItem value="score">Placar</SelectItem>
                      <SelectItem value="wo_challenger">
                        W.O. para o desafiante
                      </SelectItem>
                      <SelectItem value="wo_challenged">
                        W.O. para o desafiado
                      </SelectItem>
                      <SelectItem value="retired_challenger">
                        Desistência para o desafiante
                      </SelectItem>
                      <SelectItem value="retired_challenged">
                        Desistência para o desafiado
                      </SelectItem>
                      <SelectItem value="double_wo">W.O. duplo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {createResultType === "score" ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="create-score-challenger">
                        Games do desafiante
                      </Label>
                      <Input
                        id="create-score-challenger"
                        type="number"
                        min={0}
                        value={createChallengerGames}
                        onChange={(event) =>
                          setCreateChallengerGames(event.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="create-score-challenged">
                        Games do desafiado
                      </Label>
                      <Input
                        id="create-score-challenged"
                        type="number"
                        min={0}
                        value={createChallengedGames}
                        onChange={(event) =>
                          setCreateChallengedGames(event.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="create-tiebreak-challenger">
                        Tiebreak do desafiante (opcional)
                      </Label>
                      <Input
                        id="create-tiebreak-challenger"
                        type="number"
                        min={0}
                        value={createChallengerTiebreak}
                        onChange={(event) =>
                          setCreateChallengerTiebreak(event.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="create-tiebreak-challenged">
                        Tiebreak do desafiado (opcional)
                      </Label>
                      <Input
                        id="create-tiebreak-challenged"
                        type="number"
                        min={0}
                        value={createChallengedTiebreak}
                        onChange={(event) =>
                          setCreateChallengedTiebreak(event.target.value)
                        }
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            {createError ? (
              <p className="text-xs text-destructive" role="alert">
                {createError}
              </p>
            ) : null}
            {createSuccess ? (
              <p className="text-xs text-success" role="status">
                {createSuccess}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleCreateChallenge} disabled={createLoading || createBlocked}>
                {createLoading ? "Salvando..." : createWarnings.length ? "Criar mesmo assim" : "Salvar desafio"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowCreate(false)}
                disabled={createLoading}
              >
                Cancelar
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {noRound ? (
        <div className="rounded-lg border bg-muted/40 px-3 py-2" role="status">
          <p className="text-sm font-semibold text-foreground">{noRound.title}</p>
          <p className="text-xs text-muted-foreground sm:text-sm">{noRound.description}</p>
        </div>
      ) : null}

      <Card className="hidden sm:block">
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-2">
            <Label htmlFor="desktop-ranking-select">Ranking</Label>
            <Select value={rankingFilter} onValueChange={setRankingFilter}>
              <SelectTrigger id="desktop-ranking-select" className="w-full">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {rankingSelectOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="desktop-month-select">Rodada</Label>
            <Select value={monthFilter} onValueChange={handleMonthFilterChange}>
              <SelectTrigger id="desktop-month-select" className="w-full">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {months.map((month) => (
                  <SelectItem key={month.value} value={month.value}>
                    {month.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="desktop-status-select">Status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger id="desktop-status-select" className="w-full">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map((status) => (
                  <SelectItem key={status.value} value={status.value}>
                    {status.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="desktop-order-select">Ordenar por</Label>
            <Select value={sortFilter} onValueChange={setSortFilter}>
              <SelectTrigger id="desktop-order-select" className="w-full">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {sortOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button className="w-full" onClick={applyFilters}>
              <Filter className="size-4" />
              Filtrar
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="sm:hidden">
        <CardContent className="py-4">
          <Button className="w-full" onClick={() => setMobileFiltersOpen(true)}>
            <Filter className="size-4" />
            Filtro
          </Button>
        </CardContent>
      </Card>

      {mobileFiltersOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Filtros de desafios"
        >
          <Card className="w-full max-w-lg">
            <CardContent className="max-h-[80vh] space-y-4 overflow-y-auto py-4">
              <div className="flex items-center justify-between">
                <p className="text-base font-semibold text-foreground">Filtros</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileFiltersOpen(false)}
                  aria-label="Fechar filtros"
                >
                  <X className="size-5" />
                </Button>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mobile-ranking-select">Ranking</Label>
                <Select value={rankingFilter} onValueChange={setRankingFilter}>
                  <SelectTrigger id="mobile-ranking-select" className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    {rankingSelectOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mobile-month-select">Rodada</Label>
                <Select value={monthFilter} onValueChange={handleMonthFilterChange}>
                  <SelectTrigger id="mobile-month-select" className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((month) => (
                      <SelectItem key={month.value} value={month.value}>
                        {month.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mobile-status-select">Status</Label>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger id="mobile-status-select" className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((status) => (
                      <SelectItem key={status.value} value={status.value}>
                        {status.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mobile-order-select">Ordenar por</Label>
                <Select value={sortFilter} onValueChange={setSortFilter}>
                  <SelectTrigger id="mobile-order-select" className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {sortOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMobileFiltersOpen(false)}
                >
                  Fechar
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    applyFilters()
                    setMobileFiltersOpen(false)
                  }}
                >
                  Filtrar
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {view.showSwitch ? (
        <div
          className="grid grid-cols-2 gap-1 rounded-lg border bg-card p-1"
          role="group"
          aria-label="Quais desafios mostrar"
        >
          {[
            { value: true, label: `Só os meus (${mineCount})` },
            { value: false, label: `Todos (${deferredChallenges.length})` },
          ].map((option) => {
            const active = onlyMine === option.value
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={active}
                onClick={() => setOnlyMine(option.value)}
                className={
                  active
                    ? "rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
                    : "rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted"
                }
              >
                {option.label}
              </button>
            )
          })}
        </div>
      ) : null}

      {refreshing ? (
        <p className="text-xs text-muted-foreground">Atualizando desafios...</p>
      ) : null}

      <Card>
        <CardContent
          className={`grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-4 ${
            metricCards.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"
          }`}
        >
          {loading ? (
            Array.from({ length: metricCards.length }).map((_, index) => (
              <Skeleton key={`challenge-metric-${index}`} className="h-24 w-full" />
            ))
          ) : (
            metricCards.map((card) => {
              const Icon = metricIcons[card.key]
              return (
                <div key={card.key} className="rounded-lg border bg-muted/50 p-4">
                  <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{card.label}</span>
                    <Icon className={`size-4 shrink-0 ${metricIconClass[card.key]}`} />
                  </div>
                  <p className="mt-2 text-2xl font-semibold">{card.value}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{card.hint}</p>
                </div>
              )
            })
          )}
        </CardContent>
      </Card>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={`challenge-skeleton-${index}`} className="h-32" />
          ))}
        </div>
      ) : error ? (
        <EmptyState
          title="Não foi possível carregar os desafios"
          description={error}
        />
      ) : listedChallenges.length ? (
        <div className="space-y-4">
          {challengeCards}
        </div>
      ) : onlyMineEmptyApplies({
          onlyMine: view.onlyMine,
          total: deferredChallenges.length,
          statusFilter,
        }) ? (
        <EmptyState
          {...onlyMineEmptyText(
            months.find((month) => month.value === monthFilter)?.label ?? monthFilter
          )}
          icon={<Swords className="size-5" />}
        />
      ) : (
        <EmptyState
          title="Nenhum desafio encontrado"
          description={
            isAdmin
              ? "Use os filtros acima ou crie um novo desafio para começar."
              : "Use os filtros acima para acompanhar seus desafios."
          }
          icon={<Swords className="size-5" />}
          action={
            isAdmin ? (
              <Button
                className="bg-success text-success-foreground hover:bg-success/90"
                onClick={() => setShowCreate(true)}
              >
                Criar desafio
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  )
}
