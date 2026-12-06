"use client"

import {
  memo,
  useDeferredValue,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react"
import Link from "next/link"
import {
  ChevronDown,
  ChevronUp,
  Eye,
  GripVertical,
  Pencil,
  Swords,
  Users,
  X,
} from "lucide-react"

import EmptyState from "@/components/app/EmptyState"
import StatPill, { type StatPillTone } from "@/components/app/StatPill"
import UserAvatar from "@/components/app/UserAvatar"
import PlayerHistory from "@/components/history/PlayerHistory"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { apiGet, apiPatch, apiPost, type ApiResult } from "@/lib/http"
import { prefetchApiGet } from "@/lib/http-prefetch"
import { formatMonthYearPt } from "@/lib/date"
import { accessApplies } from "@/lib/domain/access-rules"
import { pickInitialRankingId } from "@/lib/domain/dashboard-categories"
import { splitPreviewRows } from "@/lib/domain/month-flow"
import {
  monthChangeBadge,
  monthSlashYear,
  pastMonthNotice,
  type MonthChangeBadge,
} from "@/lib/domain/ranking-past-months"
import type { MonthPreview } from "@/lib/domain/round-actions"
import { cn } from "@/lib/utils"
import { playerCardClassName, rankingRowActions, rankingRowTone } from "@/lib/ui/ranking-card-class"
import { playerEditChanges } from "@/lib/ui/player-edit"
import {
  canChallengeNow,
  challengeBlockReason,
  challengeTypeAllowed,
  showChallengeTo,
  type ChallengePhase,
  type ChallengeRules,
  type ChallengeTarget,
  type ChallengeViewer,
} from "@/lib/domain/challenge-eligibility"
import { savedMonthBlockReason } from "@/lib/domain/challenge-month"
import { closeAllTargets, formatRoundMoment } from "@/lib/domain/round-schedule"
import { closeAllConfirm, closeConfirm, restoreConfirm, roundStage, ROUND_STAGES, saveConfirm } from "@/lib/ui/round-close"
import { noRoundText } from "@/lib/ui/no-round-text"
import { adminRoundOptionLabel } from "@/lib/ui/admin-round-option"
import { challengeStatusLine } from "@/lib/ui/challenge-reason"
import { windowOpensLabel } from "@/lib/ui/window-label"
import { useDialog } from "@/components/app/DialogProvider"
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
import {
  nowInAppTimeZone,
  toDateTimeInputInAppTz,
} from "@/lib/timezone-client"

const statusTone = {
  scheduled: "warning",
  accepted: "success",
  declined: "danger",
  completed: "success",
  cancelled: "neutral",
} as const

const resultTone = {
  win: "success",
  loss: "danger",
  pending: "warning",
} as const

const statusLabelMap: Record<PlayerSummary["status"], string> = {
  scheduled: "Pendente",
  accepted: "Aceito",
  declined: "Recusado",
  completed: "Concluído",
  cancelled: "Cancelado",
}

type RankingItem = {
  id: number
  name: string
  slug: string
  description?: string | null
  activePlayers: number
  isUserMember?: boolean
  inCloseAll?: boolean
}

type PlayerSummary = {
  status: "scheduled" | "accepted" | "declined" | "completed" | "cancelled"
  result: "win" | "loss" | "pending"
}

type PlayerItem = {
  membershipId: number
  userId: number
  position: number
  firstName: string
  lastName: string
  nickname: string | null
  avatarUrl: string | null
  isBluePoint: boolean
  isAccessChallenge: boolean
  isSuspended: boolean
  summary: PlayerSummary | null
  // Item 2.3: só nos meses passados (posição de início → fechamento)
  monthChange?: { startPosition: number | null; delta: number | null; isNew: boolean } | null
}

type PlayersResponse = {
  serverNow?: string
  viewerId: number
  viewerChallengeTargetId?: number | null
  canManage?: boolean
  canManageAll?: boolean
  ranking: RankingItem
  month: { value: string; label: string; saved?: boolean; isPast?: boolean; estimated?: boolean; autoWalkovers?: number }
  currentMonth?: string
  // Rodada aberta e próxima programada da categoria; nome de cada mês de rodada.
  roundState?: {
    open: { id: number; referenceMonth: string; label: string } | null
    next: {
      id: number
      referenceMonth: string
      label: string
      opensAt: string
      state: "programada" | "esperando" | "atrasada"
    } | null
  }
  roundLabels?: Record<string, string>
  months?: string[]
  estimatedMonths?: string[]
  accessThreshold: number | null
  maxPositionsUp?: number
  challengeWindow: {
    phase: ChallengePhase
    canChallenge: boolean
    requiresBlue: boolean
    requiresRegular: boolean
    viewerBlueCanChallengeInOpen?: boolean
    message: string
    unlockAt: string | null
    roundStart?: string
    blueStart?: string
    blueEnd?: string | null
    openStart?: string
    openEnd?: string | null
    roundEnd?: string | null
  }
  players: PlayerItem[]
  suspended: PlayerItem[]
}

const formatName = (first: string, last: string, nickname?: string | null) => {
  const full = `${first} ${last}`.trim()
  const nick = (nickname ?? "").trim()
  if (!full && !nick) return "Jogador"
  if (nick && full) return `${full} "${nick}"`
  return nick || full
}

const formatAdminIssues = (issues: unknown) => {
  if (!Array.isArray(issues)) return null
  const lines = issues
    .filter((issue): issue is string => typeof issue === "string")
    .map((issue) => issue.trim())
    .filter(Boolean)
  if (!lines.length) return null
  return lines.join("\n")
}

const isUnauthorizedMessage = (message: string) =>
  /n[aã]o autorizado|unauthorized/i.test(message)

const formatCategoryCardName = (name?: string | null, slug?: string) => {
  const normalizedName = typeof name === "string" ? name.trim() : ""
  const cleaned = normalizedName.replace(/^ranking\s+/i, "").trim()
  if (cleaned) return cleaned
  if (normalizedName) return normalizedName
  if (slug) return slug.replace(/-/g, " ").trim()
  return "Categoria"
}

const getCountdownTickMs = (remainingMs: number) => {
  if (remainingMs > 0) return 1_000
  return 1_000
}

const PLAYERS_CACHE_TTL_MS = 30_000
const RANKINGS_CACHE_TTL_MS = 180_000
const MAX_PLAYERS_CLIENT_CACHE_ENTRIES = 80

type PlayersCacheEntry = {
  data: PlayersResponse
  cachedAt: number
}

type RankingsCacheEntry = {
  data: RankingItem[]
  cachedAt: number
}

let rankingsCache: RankingsCacheEntry | null = null

// Item 1.1: o Dashboard do admin abre o Ranking já na categoria (?categoria=<id>).
const categoryFromLink = () =>
  typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search).get("categoria")
const playersCacheStore = new Map<string, PlayersCacheEntry>()
const playersInFlightStore = new Map<string, Promise<ApiResult<PlayersResponse>>>()

const clearRankingClientCaches = () => {
  rankingsCache = null
  playersCacheStore.clear()
  playersInFlightStore.clear()
}

const writePlayersClientCache = (cacheKey: string, data: PlayersResponse) => {
  if (playersCacheStore.size >= MAX_PLAYERS_CLIENT_CACHE_ENTRIES) {
    const oldestKey = playersCacheStore.keys().next().value
    if (oldestKey) {
      playersCacheStore.delete(oldestKey)
    }
  }
  playersCacheStore.set(cacheKey, {
    data,
    cachedAt: nowInAppTimeZone().getTime(),
  })
}

const primePlayersClientCache = (rankingId: string) => {
  const cacheKey = `${rankingId}:open`
  const now = nowInAppTimeZone().getTime()
  const cached = playersCacheStore.get(cacheKey)
  if (cached && now - cached.cachedAt <= PLAYERS_CACHE_TTL_MS) {
    return
  }
  if (playersInFlightStore.has(cacheKey)) {
    return
  }

  const pending = apiGet<PlayersResponse>(`/api/rankings/${rankingId}/players`)
    .then((response) => {
      if (response.ok) {
        writePlayersClientCache(cacheKey, response.data)
      }
      return response
    })
    .finally(() => {
      if (playersInFlightStore.get(cacheKey) === pending) {
        playersInFlightStore.delete(cacheKey)
      }
    })

  playersInFlightStore.set(cacheKey, pending)
}

const invalidatePlayersCacheForRanking = (rankingId: string) => {
  for (const key of playersCacheStore.keys()) {
    if (key.startsWith(`${rankingId}:`)) {
      playersCacheStore.delete(key)
    }
  }
}

const primeTopRankingsCache = (rankings: RankingItem[]) => {
  if (!rankings.length) return
  rankings
    .slice(0, 3)
    .map((ranking) => String(ranking.id))
    .forEach((rankingId) => {
      primePlayersClientCache(rankingId)
    })
}

const getCategoryGridClassName = (count: number) => {
  if (count <= 1) return "grid grid-cols-1 gap-2 sm:gap-3"
  if (count === 2) return "grid grid-cols-2 gap-2 sm:gap-3"
  if (count === 3) return "grid grid-cols-2 gap-2 md:grid-cols-3 sm:gap-3"
  if (count === 4) return "grid grid-cols-2 gap-2 md:grid-cols-4 sm:gap-3"
  if (count === 5) return "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5 sm:gap-3"
  return "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5 sm:gap-3"
}

const sortRankingsByMembership = (a: RankingItem, b: RankingItem) => {
  const membershipDiff =
    Number(Boolean(b.isUserMember)) - Number(Boolean(a.isUserMember))
  if (membershipDiff !== 0) return membershipDiff
  return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })
}

type RankingCategoryCardProps = {
  category: RankingItem
  isSelected: boolean
  onSelect: (id: string) => void
}

type PlayerStatusBadge = {
  label: string
  tone: StatPillTone
  className?: string
}

type ActivePlayerCardView = {
  player: PlayerItem
  name: string
  positionLabel: string
  canMoveUp: boolean
  canMoveDown: boolean
  statusBadges: PlayerStatusBadge[]
  showChallengeButton: boolean
  challengeDisabled: boolean
  challengeClaimed: boolean
  canChallenge: boolean
  showCountdown: boolean
  showAdminEdit: boolean
  cardClassName: string
  monthChange: MonthChangeBadge | null
  // Item 4.2: por que não dá para desafiar este jogador (null quando dá).
  reasonFor: ((windowLabel: string | null) => string | null) | null
}

const RankingCategoryCard = memo(function RankingCategoryCard({
  category,
  isSelected,
  onSelect,
}: RankingCategoryCardProps) {
  const categoryName =
    formatCategoryCardName(category.name, category.slug) ||
    (category.slug ? category.slug.replace(/-/g, " ").trim() : "") ||
    `Categoria ${category.id}`
  const selectedClass = isSelected
    ? "relative min-h-[74px] cursor-pointer gap-0 p-0 border-primary/70 bg-primary/12 shadow-none ring-1 ring-primary/35 transition-colors"
    : category.isUserMember
    ? "relative min-h-[74px] cursor-pointer gap-0 p-0 border-primary/45 bg-primary/10 shadow-none ring-1 ring-primary/25 transition-colors"
    : "relative min-h-[74px] cursor-pointer gap-0 p-0 shadow-none transition-colors hover:border-primary/25"

  return (
    <Card
      className={selectedClass}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(String(category.id))}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          onSelect(String(category.id))
        }
      }}
    >
      <div className="flex h-full min-w-0 flex-col justify-between gap-1 px-3 py-2">
        <p
          className="overflow-hidden text-ellipsis whitespace-nowrap text-sm font-semibold leading-none text-slate-900 dark:text-slate-100 sm:text-base"
          title={categoryName}
        >
          {categoryName}
        </p>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <Users className="size-3.5 shrink-0" />
            <span className="truncate">{category.activePlayers} ativos</span>
          </div>
          {category.isUserMember ? (
            <StatPill
              label="Inscrito"
              tone="info"
              className="shrink-0 px-1.5 py-0 text-[10px]"
            />
          ) : null}
        </div>
      </div>
    </Card>
  )
})

type RankingPlayerCardProps = {
  row: ActivePlayerCardView
  isSelected: boolean
  // "Ir para minha posição": destaque por 2 segundos
  isHighlighted: boolean
  editing: boolean
  isDragging: boolean
  isActionLoading: boolean
  countdownText: string
  reasonText: string | null
  onToggleReason: (playerId: number) => void
  onOpenHistory: (playerId: number) => void
  onChallenge: (playerId: number) => void
  onOpenEdit: (player: PlayerItem) => void
  onMoveUp: (playerId: number) => void
  onMoveDown: (playerId: number) => void
  onDragStart: (event: DragEvent<HTMLDivElement>, playerId: number) => void
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>, playerId: number) => void
  onDragEnd: () => void
}

const RankingPlayerCard = memo(
  function RankingPlayerCard({
    row,
    isSelected,
    isHighlighted,
    editing,
    isDragging,
    isActionLoading,
    countdownText,
    reasonText,
    onToggleReason,
    onOpenHistory,
    onChallenge,
    onOpenEdit,
    onMoveUp,
    onMoveDown,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
  }: RankingPlayerCardProps) {
    const challengeButtonClassName = row.challengeClaimed
      ? "bg-emerald-500 text-white hover:bg-emerald-500 focus-visible:ring-emerald-200 disabled:bg-emerald-500 disabled:text-white disabled:opacity-100"
      : undefined

    return (
      <Card
        className={playerCardClassName({
          base: `shadow-none ${
            editing ? "cursor-grab border-dashed" : ""
          } py-2 sm:py-6 [content-visibility:auto] [contain-intrinsic-size:120px] ${row.cardClassName}`,
          isSelected,
          isDragging,
          isHighlighted,
        })}
        draggable={editing}
        onDragStart={(event) => onDragStart(event, row.player.userId)}
        onDragOver={onDragOver}
        onDrop={(event) => onDrop(event, row.player.userId)}
        onDragEnd={onDragEnd}
        aria-grabbed={editing && isDragging}
        data-ranking-user={row.player.userId}
        onClick={(event) => {
          // Item 4.2: tocar na linha mostra o motivo; botões e links seguem o seu.
          if (editing || !row.reasonFor) return
          if ((event.target as HTMLElement).closest("button, a, input, select")) return
          onToggleReason(row.player.userId)
        }}
      >
        <CardContent className="flex items-start justify-between gap-2 px-3 sm:items-center sm:gap-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-4">
            {editing ? (
              <div className="flex items-center gap-1">
                <div className="flex size-6 items-center justify-center text-muted-foreground sm:size-8">
                  <GripVertical className="size-3.5 sm:size-5" />
                </div>
                <div className="flex flex-col gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 sm:h-6 sm:w-6"
                    disabled={!row.canMoveUp}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      onMoveUp(row.player.userId)
                    }}
                    aria-label={`Mover ${row.name} para cima`}
                  >
                    <ChevronUp className="size-3 sm:size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 sm:h-6 sm:w-6"
                    disabled={!row.canMoveDown}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      onMoveDown(row.player.userId)
                    }}
                    aria-label={`Mover ${row.name} para baixo`}
                  >
                    <ChevronDown className="size-3 sm:size-3.5" />
                  </Button>
                </div>
              </div>
            ) : null}
            {editing ? (
              <UserAvatar
                name={row.name}
                src={row.player.avatarUrl}
                size="clamp(26px, 8vw, 36px)"
                sizes="36px"
              />
            ) : (
              <button
                type="button"
                onClick={() => onOpenHistory(row.player.userId)}
                className={`group relative rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  isSelected
                    ? "ring-2 ring-primary/40"
                    : "ring-1 ring-primary/20 hover:ring-primary/40"
                }`}
                title="Abrir histórico de confrontos"
                aria-label={`Abrir histórico de confrontos de ${row.name}`}
              >
                <UserAvatar
                  name={row.name}
                  src={row.player.avatarUrl}
                  size="clamp(26px, 8vw, 36px)"
                  sizes="36px"
                />
                <span className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full border border-background bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-105 sm:size-[18px]">
                  <Eye className="size-2.5 sm:size-3" />
                </span>
              </button>
            )}
            <div className="min-w-0 space-y-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground shadow-sm sm:size-9 sm:text-xs">
                  {row.positionLabel}
                </div>
                <p className="truncate text-[12px] font-semibold text-foreground sm:text-sm sm:whitespace-normal">
                  {row.name}
                </p>
                {row.monthChange ? (
                  <span
                    className={cn(
                      "shrink-0 text-[11px] font-semibold sm:text-xs",
                      row.monthChange.tone === "up"
                        ? "text-success"
                        : row.monthChange.tone === "down"
                        ? "text-destructive"
                        : "text-muted-foreground"
                    )}
                    aria-label={row.monthChange.label}
                    title={row.monthChange.label}
                  >
                    {row.monthChange.text}
                  </span>
                ) : null}
              </div>
              {row.statusBadges.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {row.statusBadges.map((status) => (
                    <StatPill
                      key={`${row.player.userId}-${status.label}`}
                      label={status.label}
                      tone={status.tone}
                      className={status.className}
                    />
                  ))}
                </div>
              ) : null}
              {row.showChallengeButton ? (
                <p
                  className={cn(
                    "min-h-[14px] text-[10px] font-semibold sm:min-h-[16px] sm:text-xs",
                    row.showCountdown && countdownText
                      ? "text-destructive"
                      : "invisible"
                  )}
                  aria-hidden={!(row.showCountdown && countdownText)}
                >
                  {row.showCountdown && countdownText ? countdownText : "00:00"}
                </p>
              ) : null}
            </div>
          </div>
          {row.showChallengeButton || row.showAdminEdit ? (
            <div className="flex shrink-0 flex-row flex-wrap items-center gap-1.5 sm:w-auto sm:flex-row sm:items-center">
              {row.showChallengeButton ? (
                <Button
                  className={cn(
                    "h-10 w-10 px-0 text-[11px] sm:h-9 sm:w-auto sm:px-4 sm:text-sm",
                    challengeButtonClassName,
                    row.challengeDisabled && !row.challengeClaimed && row.reasonFor
                      ? "opacity-50"
                      : undefined
                  )}
                  // Apagado com motivo: recebe o toque para mostrar o motivo (item 4.2).
                  disabled={isActionLoading || (row.challengeDisabled && !row.reasonFor)}
                  aria-disabled={row.challengeDisabled || undefined}
                  aria-expanded={row.challengeDisabled && row.reasonFor ? Boolean(reasonText) : undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    if (row.challengeDisabled) {
                      if (row.reasonFor) onToggleReason(row.player.userId)
                      return
                    }
                    onChallenge(row.player.userId)
                  }}
                  aria-label={row.challengeClaimed ? "Jogador já desafiado" : "Desafiar"}
                >
                  <Swords className="size-4 sm:hidden" />
                  <span className="hidden sm:inline">
                    {isActionLoading ? "Enviando..." : "Desafiar"}
                  </span>
                </Button>
              ) : null}
              {row.showAdminEdit ? (
                <Button
                  className="h-8 w-8 px-0 text-[11px] sm:h-9 sm:w-auto sm:px-4 sm:text-sm"
                  size="sm"
                  variant="outline"
                  onClick={(event) => {
                    event.stopPropagation()
                    onOpenEdit(row.player)
                  }}
                  aria-label="Editar"
                >
                  <Pencil className="size-3.5 sm:size-4" />
                  <span className="hidden sm:inline">Editar</span>
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
        {reasonText ? (
          <p
            className="mx-3 -mt-4 rounded-md border bg-muted px-3 py-2 text-xs text-foreground sm:mx-6 sm:-mt-3"
            aria-live="polite"
          >
            <span className="font-semibold">Por que não dá para desafiar:</span> {reasonText}
          </p>
        ) : null}
      </Card>
    )
  },
  (prev, next) =>
    prev.row === next.row &&
    prev.isSelected === next.isSelected &&
    prev.isHighlighted === next.isHighlighted &&
    prev.editing === next.editing &&
    prev.isDragging === next.isDragging &&
    prev.isActionLoading === next.isActionLoading &&
    prev.countdownText === next.countdownText &&
    prev.reasonText === next.reasonText &&
    prev.onToggleReason === next.onToggleReason
)

export default function RankingList() {
  const [rankings, setRankings] = useState<RankingItem[]>([])
  const [selectedId, setSelectedId] = useState<string>("")
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null)
  // Item 4.2: linha com o motivo de não poder desafiar aberto.
  const [reasonUserId, setReasonUserId] = useState<number | null>(null)
  const handleToggleReason = useCallback((playerId: number) => {
    setReasonUserId((current) => (current === playerId ? null : playerId))
  }, [])
  const [playersData, setPlayersData] = useState<PlayersResponse | null>(null)
  const [historyModalOpen, setHistoryModalOpen] = useState(false)
  const [loadingRankings, setLoadingRankings] = useState(true)
  const [loadingPlayers, setLoadingPlayers] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState<number | null>(null)
  const [optimisticChallengeTargetId, setOptimisticChallengeTargetId] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [draftPlayers, setDraftPlayers] = useState<PlayerItem[]>([])
  const [reorderError, setReorderError] = useState<string | null>(null)
  const [reorderLoading, setReorderLoading] = useState(false)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const [adminMonth, setAdminMonth] = useState("")
  const [highlightedUserId, setHighlightedUserId] = useState<number | null>(null)
  const [adminActionError, setAdminActionError] = useState<string | null>(null)
  const [adminActionSuccess, setAdminActionSuccess] = useState<string | null>(null)
  const [adminActionLoading, setAdminActionLoading] = useState<
    "recalculate" | "save" | "rollover" | "restore" | "open" | null
  >(null)
  const [monthPreview, setMonthPreview] = useState<{
    rankingId: number
    data: MonthPreview
  } | null>(null)
  const [phaseNow, setPhaseNow] = useState(() => Date.now())
  const [serverOffsetMs, setServerOffsetMs] = useState(0)
  const [countdownText, setCountdownText] = useState("")
  const [editingPlayer, setEditingPlayer] = useState<PlayerItem | null>(null)
  const [editForm, setEditForm] = useState({
    isBluePoint: false,
    isSuspended: false,
    isAccessChallenge: false,
  })
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [visibilityRefreshToken, setVisibilityRefreshToken] = useState(0)
  const dialog = useDialog()
  const playersDataRef = useRef<PlayersResponse | null>(null)
  const lastVisibilityMarkerRef = useRef<string | null>(null)
  const lastChallengeMarkerRef = useRef<string | null>(null)
  const canManage = Boolean(playersData?.canManage)
  const canManageAll = Boolean(playersData?.canManageAll)

  const resetSelectionState = useCallback(() => {
    setEditing(false)
    setDraftPlayers([])
    setReorderError(null)
    setDraggingId(null)
    setAdminActionError(null)
    setAdminActionSuccess(null)
    setAdminActionLoading(null)
    setAdminMonth("")
    setSelectedPlayerId(null)
    setHistoryModalOpen(false)
    setEditingPlayer(null)
    setEditSaving(false)
    setEditError(null)
    setOptimisticChallengeTargetId(null)
  }, [])

  const redirectToLogin = useCallback(() => {
    if (typeof window !== "undefined") {
      window.location.href = "/login"
    }
  }, [])

  useEffect(() => {
    playersDataRef.current = playersData
  }, [playersData])

  useEffect(() => {
    if (typeof window === "undefined") return
    const pendingMarker = consumeRankingVisibilityRefreshMarker()
    lastVisibilityMarkerRef.current =
      pendingMarker ?? readRankingVisibilityRefreshMarker()
    if (pendingMarker) {
      clearRankingClientCaches()
      setVisibilityRefreshToken((current) => current + 1)
    }

    const pendingChallengeMarker = consumeChallengesRefreshMarker()
    lastChallengeMarkerRef.current =
      pendingChallengeMarker ?? readChallengesRefreshMarker()
    if (pendingChallengeMarker) {
      clearRankingClientCaches()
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
      clearRankingClientCaches()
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
      clearRankingClientCaches()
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

  useEffect(() => {
    if (loadError && isUnauthorizedMessage(loadError)) {
      redirectToLogin()
    }
  }, [loadError, redirectToLogin])

  const handleSelectRanking = useCallback((nextId: string) => {
    if (nextId === selectedId) return
    setSelectedId(nextId)
    resetSelectionState()
  }, [resetSelectionState, selectedId])

  const handleSelectPlayer = useCallback((playerId: number) => {
    if (editing) return
    setSelectedPlayerId(playerId)
    setHistoryModalOpen(true)
  }, [editing])

  const closeHistoryModal = useCallback(() => {
    setHistoryModalOpen(false)
  }, [])

  useEffect(() => {
    let mounted = true

    const loadRankings = async () => {
      const now = nowInAppTimeZone().getTime()
      if (rankingsCache && now - rankingsCache.cachedAt <= RANKINGS_CACHE_TTL_MS) {
        const ordered = rankingsCache.data
        primeTopRankingsCache(ordered)
        setRankings(ordered)
        setSelectedId((current) =>
          pickInitialRankingId({
            current,
            fromLink: categoryFromLink(),
            available: ordered.map((ranking) => String(ranking.id)),
          })
        )
        setLoadingRankings(false)
        return
      }

      setLoadingRankings(true)
      setLoadError(null)
      const response = await apiGet<RankingItem[]>("/api/rankings")
      if (!mounted) return

      if (!response.ok) {
        if (isUnauthorizedMessage(response.message)) {
          redirectToLogin()
          return
        }
        setLoadError(response.message)
        setLoadingRankings(false)
        return
      }

      const ordered = [...response.data].sort(sortRankingsByMembership)
      primeTopRankingsCache(ordered)
      rankingsCache = {
        data: ordered,
        cachedAt: Date.now(),
      }
      setRankings(ordered)
      setSelectedId((current) =>
        pickInitialRankingId({
          current,
          fromLink: categoryFromLink(),
          available: ordered.map((ranking) => String(ranking.id)),
        })
      )
      setLoadingRankings(false)
    }

    loadRankings()

    return () => {
      mounted = false
    }
  }, [redirectToLogin, visibilityRefreshToken])

  useEffect(() => {
    let mounted = true

    const loadPlayers = async () => {
      if (!selectedId) return
      const params = new URLSearchParams()
      if (adminMonth) {
        params.set("month", adminMonth)
      }
      const url = params.toString()
        ? `/api/rankings/${selectedId}/players?${params.toString()}`
        : `/api/rankings/${selectedId}/players`

      const cacheKey = `${selectedId}:${adminMonth || "open"}`
      const cached = playersCacheStore.get(cacheKey)
      const now = nowInAppTimeZone().getTime()
      if (cached && now - cached.cachedAt <= PLAYERS_CACHE_TTL_MS) {
        setPlayersData(cached.data)
        setLoadingPlayers(false)
        return
      }
      const pendingCached = playersInFlightStore.get(cacheKey)
      if (pendingCached) {
        const pendingResult = await pendingCached
        if (!mounted) return
        if (!pendingResult.ok) {
          if (isUnauthorizedMessage(pendingResult.message)) {
            redirectToLogin()
            return
          }
          setLoadError(pendingResult.message)
          setLoadingPlayers(false)
          return
        }
        writePlayersClientCache(cacheKey, pendingResult.data)
        setPlayersData(pendingResult.data)
        setLoadingPlayers(false)
        return
      }

      const preserveUi = Boolean(playersDataRef.current)
      if (!preserveUi) {
        setLoadingPlayers(true)
      }
      setLoadError(null)
      const pending = apiGet<PlayersResponse>(url).finally(() => {
        if (playersInFlightStore.get(cacheKey) === pending) {
          playersInFlightStore.delete(cacheKey)
        }
      })
      playersInFlightStore.set(cacheKey, pending)
      const response = await pending
      if (!mounted) return

      if (!response.ok) {
        if (isUnauthorizedMessage(response.message)) {
          redirectToLogin()
          return
        }
        setLoadError(response.message)
        setLoadingPlayers(false)
        return
      }

      const serverNowMs = response.data.serverNow
        ? new Date(response.data.serverNow).getTime()
        : Number.NaN
      if (!Number.isNaN(serverNowMs)) {
        const offset = serverNowMs - now
        setServerOffsetMs(offset)
        setPhaseNow(now + offset)
      }

      writePlayersClientCache(cacheKey, response.data)
      setPlayersData(response.data)
      setLoadingPlayers(false)
    }

    loadPlayers()

    return () => {
      mounted = false
    }
  }, [selectedId, adminMonth, redirectToLogin, visibilityRefreshToken])

  useEffect(() => {
    if (!playersData) return
    const monthValue = playersData.month?.value
    if (monthValue) {
      prefetchApiGet(`/api/challenges?month=${monthValue}&sort=recent`, {
        minIntervalMs: 25_000,
      })
    }
    prefetchApiGet("/api/challenges/months", { minIntervalMs: 25_000 })
  }, [playersData])

  useEffect(() => {
    if (!playersData) {
      setSelectedPlayerId(null)
      return
    }

    const players = [...playersData.players, ...playersData.suspended]
    if (!players.length) {
      setSelectedPlayerId(null)
      return
    }

    setSelectedPlayerId((current) => {
      if (current && players.some((player) => player.userId === current)) {
        return current
      }
      const viewer = players.find((player) => player.userId === playersData.viewerId)
      return (viewer ?? players[0]).userId
    })
  }, [playersData])

  const openMonthValue = playersData?.currentMonth ?? ""
  const requestedMonthValue = playersData?.month?.value ?? ""
  const selectedAdminMonth = adminMonth || requestedMonthValue
  const isOpenMonthSelected = !openMonthValue || selectedAdminMonth === openMonthValue
  // Item 2.3: mês passado é só consulta (sem Desafiar e sem contagem).
  const isPastMonth = Boolean(playersData?.month?.isPast)
  const canRestore = Boolean(selectedAdminMonth) && isOpenMonthSelected
  // Fechar rodada: só a rodada aberta da categoria (não abre a próxima).
  const openRoundMonth = playersData?.roundState?.open?.referenceMonth ?? null
  const canCloseMonth = Boolean(openRoundMonth) && selectedAdminMonth === openRoundMonth
  const nextRound = playersData?.roundState?.next ?? null
  // Sem rodada aberta na categoria: posições de hoje, sem Desafiar (R9).
  const hasOpenRound = Boolean(playersData?.roundState?.open)
  const noRound =
    playersData?.roundState && !hasOpenRound && !isPastMonth ? noRoundText(nextRound) : null
  // Fluxo do mês: Atualizar (prévia) → Salvar → ajustes manuais → Fechar mes.
  const monthSaved = Boolean(playersData?.month?.saved)
  // Mesma trava do servidor: com o mês salvo, só o admin ainda cria desafio.
  const viewerMonthLocked = Boolean(
    savedMonthBlockReason({ isAdmin: canManageAll, monthSaved })
  )
  const visiblePreview =
    monthPreview &&
    playersData &&
    monthPreview.rankingId === playersData.ranking.id &&
    monthPreview.data.month === selectedAdminMonth
      ? monthPreview.data
      : null
  // Etapa da rodada escolhida (spec 2026-12-04-blocos-6-7, 6.1): só o botão da
  // próxima ação fica ligado.
  const stage = roundStage({
    openRoundSelected: canCloseMonth,
    hasPreview: visiblePreview !== null,
    saved: monthSaved,
  })
  const previewSplit = useMemo(
    () => (visiblePreview ? splitPreviewRows(visiblePreview.rows) : null),
    [visiblePreview]
  )
  const allowedMaxBase = openMonthValue || requestedMonthValue
  const allowedMax =
    adminMonth && adminMonth > allowedMaxBase ? adminMonth : allowedMaxBase

  const activePlayers = useMemo(
    () => (editing ? draftPlayers : playersData?.players ?? []),
    [draftPlayers, editing, playersData?.players]
  )
  const deferredActivePlayers = useDeferredValue(activePlayers)
  const viewerEntry = useMemo(() => {
    if (!playersData) return null
    return (
      playersData.players.find((player) => player.userId === playersData.viewerId) ??
      playersData.suspended.find((player) => player.userId === playersData.viewerId) ??
      null
    )
  }, [playersData])
  const viewerPosition = viewerEntry?.position ?? 0
  const viewerIsBlue = Boolean(viewerEntry?.isBluePoint)
  const viewerBlueCanChallengeInOpen = Boolean(
    playersData?.challengeWindow.viewerBlueCanChallengeInOpen
  )
  // Acesso marcado em categoria sem regra de acesso (Feminino B) não vale.
  const viewerIsAccess = accessApplies({
    isAccessChallenge: Boolean(viewerEntry?.isAccessChallenge),
    accessThreshold: playersData?.accessThreshold ?? null,
  })
  const viewerIsSuspended = Boolean(viewerEntry?.isSuspended)
  const viewerHasChallenge = Boolean(viewerEntry?.summary)
  // Item 4.2: o motivo de não poder desafiar só aparece para quem está na
  // categoria (na lista ou em licença).
  const viewerListed = Boolean(viewerEntry)
  const viewerChallengeTargetId =
    optimisticChallengeTargetId ?? playersData?.viewerChallengeTargetId ?? null
  const maxUp = playersData?.maxPositionsUp ?? 10

  const parseTime = (value?: string | null) => {
    if (!value) return null
    const parsed = new Date(value).getTime()
    return Number.isNaN(parsed) ? null : parsed
  }

  const blueStartAt = parseTime(playersData?.challengeWindow.blueStart)
  const blueEndAt = parseTime(playersData?.challengeWindow.blueEnd)
  const openStartAt = parseTime(playersData?.challengeWindow.openStart)

  // Conta regressiva resiliente: derivada dos horarios absolutos da janela +
  // relogio do cliente (phaseNow), e nao da fase calculada no servidor — que
  // fica estagnada ate um novo fetch. O alvo do cronometro e o proximo momento
  // em que ESTE jogador podera desafiar (varia se ele tem ou nao ponto azul).
  const countdownInfo = useMemo((): {
    deadline: number | null
    label: "Ponto azul" | "Desafios livres" | ""
  } => {
    if (!playersData) return { deadline: null, label: "" }
    const now = phaseNow
    if (viewerIsBlue) {
      // Antes da janela de ponto azul: conta para a abertura do ponto azul.
      if (blueStartAt && now < blueStartAt) {
        return { deadline: blueStartAt, label: "Ponto azul" }
      }
      // Dentro da janela de ponto azul: ja pode desafiar, sem cronometro.
      const blueEnd = blueEndAt ?? openStartAt
      if (blueEnd && now < blueEnd) {
        return { deadline: null, label: "" }
      }
      // Intervalo entre o fim do azul e a abertura dos desafios livres.
      if (openStartAt && now < openStartAt) {
        return { deadline: openStartAt, label: "Desafios livres" }
      }
      return { deadline: null, label: "" }
    }
    // Sem ponto azul: so desafia a partir da abertura dos desafios livres.
    if (openStartAt && now < openStartAt) {
      return { deadline: openStartAt, label: "Desafios livres" }
    }
    return { deadline: null, label: "" }
  }, [playersData, phaseNow, viewerIsBlue, blueStartAt, blueEndAt, openStartAt])

  const shouldTrackCountdown =
    Boolean(countdownInfo.deadline) &&
    !viewerIsSuspended &&
    !viewerHasChallenge &&
    activePlayers.length > 0

  useEffect(() => {
    const deadline = countdownInfo.deadline
    const label = countdownInfo.label
    if (!deadline || !label || !shouldTrackCountdown) {
      setCountdownText("")
      return
    }

    let timeout: ReturnType<typeof setTimeout> | null = null

    const tick = () => {
      const now = Date.now() + serverOffsetMs
      // Mais de 24 h: data e hora; nas últimas 24 h, a contagem.
      const nextLabel = windowOpensLabel(label, deadline, now)
      if (!nextLabel) {
        setCountdownText((previous) => (previous ? "" : previous))
        return
      }
      setCountdownText((previous) =>
        previous === nextLabel ? previous : nextLabel
      )
      timeout = setTimeout(tick, getCountdownTickMs(deadline - now))
    }

    tick()

    return () => {
      if (timeout) clearTimeout(timeout)
    }
  }, [
    countdownInfo.deadline,
    countdownInfo.label,
    serverOffsetMs,
    shouldTrackCountdown,
  ])

  const parseRequiredTime = (value?: string | null) => {
    if (!value) return null
    const parsed = new Date(value).getTime()
    return Number.isNaN(parsed) ? null : parsed
  }

  const windowTimes = useMemo(() => {
    return {
      roundStart: parseRequiredTime(playersData?.challengeWindow.roundStart),
      roundEnd: parseRequiredTime(playersData?.challengeWindow.roundEnd),
      blueStart: parseRequiredTime(playersData?.challengeWindow.blueStart),
      blueEnd: parseRequiredTime(playersData?.challengeWindow.blueEnd),
      openStart: parseRequiredTime(playersData?.challengeWindow.openStart),
      openEnd: parseRequiredTime(playersData?.challengeWindow.openEnd),
    }
  }, [playersData])

  useEffect(() => {
    if (!playersData) return
    const nowMs = Date.now() + serverOffsetMs
    setPhaseNow(nowMs)
    const nextBoundary = [
      windowTimes.roundStart,
      windowTimes.blueStart,
      windowTimes.blueEnd,
      windowTimes.openStart,
      windowTimes.openEnd,
      windowTimes.roundEnd,
    ]
      .filter((time): time is number => time !== null && time > nowMs)
      .sort((a, b) => a - b)[0]

    if (!nextBoundary) return

    const timeout = setTimeout(() => {
      setPhaseNow(Date.now() + serverOffsetMs)
    }, Math.max(500, nextBoundary - nowMs + 200))

    return () => clearTimeout(timeout)
  }, [
    playersData,
    serverOffsetMs,
    windowTimes.blueEnd,
    windowTimes.blueStart,
    windowTimes.openEnd,
    windowTimes.openStart,
    windowTimes.roundEnd,
    windowTimes.roundStart,
  ])

  const clientPhase = useMemo(() => {
    if (!playersData) return null
    const current = phaseNow
    const roundStart = windowTimes.roundStart
    const roundEnd = windowTimes.roundEnd
    const blueStart = windowTimes.blueStart
    const openStart = windowTimes.openStart

    if (!roundStart || !blueStart || !openStart) {
      return playersData.challengeWindow.phase
    }

    if (current < roundStart) return "before"
    if (roundEnd && current > roundEnd) return "closed"
    if (current < blueStart) return "waiting_blue"

    const blueEnd = windowTimes.blueEnd ?? openStart
    if (current < blueEnd) return "blue"
    if (current < openStart) return "waiting_open"
    if (windowTimes.openEnd && current >= windowTimes.openEnd) return "after_open"
    return "open"
  }, [phaseNow, playersData, windowTimes])

  const effectivePhase = clientPhase ?? playersData?.challengeWindow.phase ?? "open"
  const clientCanChallenge = effectivePhase === "blue" || effectivePhase === "open"
  const canSaveOrder =
    editing && !!playersData && draftPlayers.length === playersData.players.length
  const monthOptions = useMemo(() => {
    if (!playersData) return []
    const values = new Set<string>()
    if (playersData.months?.length) {
      playersData.months.forEach((value) => values.add(value))
    }
    if (playersData.month?.value) {
      values.add(playersData.month.value)
    }
    if (adminMonth) {
      values.add(adminMonth)
    }
    let options = Array.from(values)
      .sort((a, b) => b.localeCompare(a))
      .map((value) => ({ value, label: formatMonthYearPt(value) }))
    if (allowedMax) {
      options = options.filter((option) => option.value <= allowedMax)
    }
    return options
  }, [playersData, adminMonth, allowedMax])

  const refreshPlayers = useCallback(async (
    rankingId?: number,
    monthOverride?: string,
    options?: { bypassCache?: boolean }
  ): Promise<PlayersResponse | undefined> => {
    const targetId = rankingId ? String(rankingId) : selectedId
    if (!targetId) return
    const params = new URLSearchParams()
    const monthValue = monthOverride ?? adminMonth
    if (monthValue) {
      params.set("month", monthValue)
    }
    if (options?.bypassCache) {
      params.set("fresh", "1")
    }
    const cacheKey = `${targetId}:${monthValue || "open"}`
    if (!options?.bypassCache) {
      const cached = playersCacheStore.get(cacheKey)
      const now = nowInAppTimeZone().getTime()
      if (cached && now - cached.cachedAt <= PLAYERS_CACHE_TTL_MS) {
        setPlayersData(cached.data)
        return cached.data
      }
      const pendingCached = playersInFlightStore.get(cacheKey)
      if (pendingCached) {
        const pendingResult = await pendingCached
        if (!pendingResult.ok) {
          if (isUnauthorizedMessage(pendingResult.message)) {
            redirectToLogin()
            return
          }
          setLoadError(pendingResult.message)
          setLoadingPlayers(false)
          return
        }
        writePlayersClientCache(cacheKey, pendingResult.data)
        setPlayersData(pendingResult.data)
        return pendingResult.data
      }
    } else {
      invalidatePlayersCacheForRanking(targetId)
    }
    const url = params.toString()
      ? `/api/rankings/${targetId}/players?${params.toString()}`
      : `/api/rankings/${targetId}/players`
    if (!playersDataRef.current) {
      setLoadingPlayers(true)
    }
    setLoadError(null)

    const pending = apiGet<PlayersResponse>(url, {
      fresh: Boolean(options?.bypassCache),
    })
    playersInFlightStore.set(cacheKey, pending)
    const response = await pending.finally(() => {
      if (playersInFlightStore.get(cacheKey) === pending) {
        playersInFlightStore.delete(cacheKey)
      }
    })

    if (!response.ok) {
      if (isUnauthorizedMessage(response.message)) {
        redirectToLogin()
        return
      }
      setLoadError(response.message)
      setLoadingPlayers(false)
      return
    }

    writePlayersClientCache(cacheKey, response.data)
    setPlayersData(response.data)
    setLoadingPlayers(false)
    return response.data
  }, [adminMonth, redirectToLogin, selectedId])

  // Reconcilia com o servidor uma unica vez quando a fase da janela vira (ex.:
  // o cronometro zera e os desafios abrem). Substitui o polling agressivo
  // anterior, que causava "salto" de tela ao zerar o cronometro: aqui ha no
  // maximo um refetch por troca de fase, e nenhum enquanto a fase nao muda.
  const lastSyncedPhaseRef = useRef<string | null>(null)
  useEffect(() => {
    const data = playersDataRef.current
    if (!data) return
    const nextKey = `${data.ranking.id}:${effectivePhase}`
    const previousKey = lastSyncedPhaseRef.current
    lastSyncedPhaseRef.current = nextKey

    if (previousKey === null) return
    const [previousRanking, previousPhase] = previousKey.split(":")
    // Troca de categoria apenas re-sincroniza a referencia, sem refetch.
    if (previousRanking !== String(data.ranking.id)) return
    if (previousPhase === effectivePhase) return

    const monthToRefresh = adminMonth || data.month?.value || undefined
    refreshPlayers(data.ranking.id, monthToRefresh, {
      bypassCache: true,
    }).catch(() => undefined)
  }, [effectivePhase, adminMonth, refreshPlayers])

  const openEditModal = useCallback((player: PlayerItem) => {
    if (!canManage) return
    setEditingPlayer(player)
    setEditForm({
      isBluePoint: Boolean(player.isBluePoint),
      isSuspended: Boolean(player.isSuspended),
      isAccessChallenge: Boolean(player.isAccessChallenge),
    })
    setEditError(null)
  }, [canManage])

  const closeEditModal = useCallback(() => {
    setEditingPlayer(null)
    setEditSaving(false)
    setEditError(null)
  }, [])

  const handleSavePlayer = useCallback(async () => {
    if (!editingPlayer || !playersData) return
    if (!editingPlayer.membershipId) {
      setEditError("Vínculo do jogador não encontrado.")
      return
    }
    setEditSaving(true)
    setEditError(null)

    const response = await apiPatch<{ membership?: unknown }>(
      `/api/admin/users/${editingPlayer.userId}`,
      {
        membership: {
          id: editingPlayer.membershipId,
          ranking_id: playersData.ranking.id,
          // O ponto azul só vai se o admin mudou o campo (o mostrado pode não
          // ser o gravado depois do prazo do ponto azul).
          ...playerEditChanges(
            {
              isBluePoint: Boolean(editingPlayer.isBluePoint),
              isSuspended: Boolean(editingPlayer.isSuspended),
              isAccessChallenge: Boolean(editingPlayer.isAccessChallenge),
            },
            {
              isBluePoint: editForm.isBluePoint,
              isSuspended: editForm.isSuspended,
              isAccessChallenge: editForm.isAccessChallenge,
            }
          ),
        },
      }
    )

    if (!response.ok) {
      setEditError(response.message)
      setEditSaving(false)
      return
    }

    await refreshPlayers(playersData.ranking.id, adminMonth, { bypassCache: true })
    setEditSaving(false)
    setEditingPlayer(null)
  }, [adminMonth, editForm.isAccessChallenge, editForm.isBluePoint, editForm.isSuspended, editingPlayer, playersData, refreshPlayers])

  const handleChallenge = useCallback(async (playerId: number) => {
    if (!playersData) return
    setActionLoading(playerId)
    setActionError(null)

    const scheduledFor = toDateTimeInputInAppTz(nowInAppTimeZone())

    const response = await apiPost<{ id: number }>("/api/challenges", {
      ranking_id: playersData.ranking.id,
      challenged_id: playerId,
      scheduled_for: scheduledFor,
    })

    if (!response.ok) {
      setActionError(response.message)
      await refreshPlayers(playersData.ranking.id, adminMonth, { bypassCache: true })
      setActionLoading(null)
      return
    }

    setOptimisticChallengeTargetId(playerId)
    markChallengesUpdated()
    await refreshPlayers(playersData.ranking.id, adminMonth, { bypassCache: true })
    setActionLoading(null)
  }, [adminMonth, playersData, refreshPlayers])

  const handleEditToggle = useCallback(() => {
    if (!playersData || !canManage) return
    if (!isOpenMonthSelected) {
      setReorderError("A ordenação manual só pode ser feita no mês atual.")
      return
    }
    if (!editing) {
      setDraftPlayers(playersData.players)
      setEditing(true)
      setReorderError(null)
      return
    }
    setEditing(false)
    setDraftPlayers([])
    setReorderError(null)
  }, [canManage, editing, isOpenMonthSelected, playersData])

  const handleDragStart = useCallback((
    event: DragEvent<HTMLDivElement>,
    playerId: number
  ) => {
    if (!editing) return
    setDraggingId(playerId)
    event.dataTransfer.effectAllowed = "move"
    event.dataTransfer.setData("text/plain", String(playerId))
  }, [editing])

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!editing) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
  }, [editing])

  const handleDrop = useCallback((
    event: DragEvent<HTMLDivElement>,
    overId: number
  ) => {
    if (!editing) return
    event.preventDefault()
    const payload = event.dataTransfer.getData("text/plain")
    const draggedFromPayload = Number(payload)
    const draggedId = Number.isFinite(draggedFromPayload) && draggedFromPayload > 0
      ? draggedFromPayload
      : draggingId
    if (draggedId === null || draggedId === overId) {
      setDraggingId(null)
      return
    }
    setDraftPlayers((current) => {
      const oldIndex = current.findIndex((player) => player.userId === draggedId)
      const newIndex = current.findIndex((player) => player.userId === overId)
      if (oldIndex === -1 || newIndex === -1) return current
      const next = [...current]
      const [moved] = next.splice(oldIndex, 1)
      next.splice(newIndex, 0, moved)
      return next
    })
    setDraggingId(null)
  }, [draggingId, editing])

  const handleDragEnd = useCallback(() => {
    setDraggingId(null)
  }, [])

  const handleMovePlayer = useCallback((playerId: number, direction: -1 | 1) => {
    if (!editing) return
    setDraftPlayers((current) => {
      const currentIndex = current.findIndex((player) => player.userId === playerId)
      if (currentIndex === -1) return current
      const targetIndex = currentIndex + direction
      if (targetIndex < 0 || targetIndex >= current.length) return current
      const next = [...current]
      const [moved] = next.splice(currentIndex, 1)
      next.splice(targetIndex, 0, moved)
      return next
    })
  }, [editing])

  const handleMoveUp = useCallback((playerId: number) => {
    handleMovePlayer(playerId, -1)
  }, [handleMovePlayer])

  const handleMoveDown = useCallback((playerId: number) => {
    handleMovePlayer(playerId, 1)
  }, [handleMovePlayer])

  const handleSaveOrder = useCallback(async () => {
    if (!playersData || !editing) return
    if (!isOpenMonthSelected) {
      setReorderError("A ordenação manual só pode ser feita no mês atual.")
      return
    }
    // R5 (spec 2026-12-04-historico-acoes): o motivo é obrigatório e o
    // jogador lê "ajuste da administração: <motivo>".
    const reason = await dialog.prompt({
      title: "Motivo do ajuste",
      description: "O jogador vai ver este motivo.",
      placeholder: "Ex.: troca combinada entre os jogadores",
      confirmLabel: "Salvar ordem",
      validate: (value) =>
        value.trim().length >= 5 && value.trim().length <= 200
          ? null
          : "Escreva o motivo (de 5 a 200 caracteres).",
    })
    if (reason === null) return
    setReorderLoading(true)
    setReorderError(null)

    const orderedUserIds = draftPlayers.map((player) => player.userId)
    const response = await apiPost<{ message: string }>(
      `/api/admin/rankings/${playersData.ranking.id}/reorder`,
      {
        orderedUserIds,
        referenceMonth: selectedAdminMonth || playersData.month.value,
        reason: reason.trim(),
      }
    )

    if (!response.ok) {
      setReorderError(response.message)
      setReorderLoading(false)
      return
    }

    await refreshPlayers(playersData.ranking.id, adminMonth, { bypassCache: true })

    setEditing(false)
    setDraftPlayers([])
    setDraggingId(null)
    setReorderLoading(false)
  }, [adminMonth, dialog, draftPlayers, editing, isOpenMonthSelected, playersData, refreshPlayers, selectedAdminMonth])

  const handleCancelOrder = useCallback(() => {
    setEditing(false)
    setDraftPlayers([])
    setReorderError(null)
    setDraggingId(null)
  }, [])

  const runAdminAction = useCallback(async (
    action: "recalculate" | "rollover" | "restore",
    options: { includeAll?: boolean } = {}
  ) => {
    if (!playersData) return
    const month = selectedAdminMonth
    if (!month) {
      setAdminActionError("Escolha a rodada.")
      return
    }
    if (action === "restore" && (!canRestore || !monthSaved)) {
      setAdminActionError(
        "Restaurar só está disponível com a rodada aberta já salva."
      )
      return
    }

    const includeAll = canManageAll && Boolean(options.includeAll)
    const categoryName = playersData.ranking.name

    if (action === "rollover") {
      const text = includeAll
        ? closeAllConfirm({
            month,
            names: closeAllTargets(
              rankings.map((item) => ({ ...item, in_close_all: Boolean(item.inCloseAll) })),
              playersData.ranking.id
            ).map((item) => item.name),
          })
        : closeConfirm({
            roundLabel: playersData.roundLabels?.[month] ?? formatMonthYearPt(month),
            categoryName,
            nextMonth: nextRound?.referenceMonth ?? null,
          })
      const confirmed = await dialog.confirm({
        ...text,
        confirmLabel: includeAll ? "Fechar todas" : "Fechar rodada",
        destructive: includeAll,
      })
      if (!confirmed) return
    }

    if (action === "restore") {
      const confirmed = await dialog.confirm({
        ...restoreConfirm({ categoryName, month, autoWalkovers: playersData.month.autoWalkovers ?? 0 }),
        confirmLabel: "Restaurar",
        destructive: true,
      })
      if (!confirmed) return
    }

    setAdminActionLoading(action)
    setAdminActionError(null)
    setAdminActionSuccess(null)

    const payload: { referenceMonth: string; includeAll?: boolean } = {
      referenceMonth: month,
    }
    if (action === "rollover") {
      payload.includeAll = includeAll
    }

    const response = await apiPost<{ message: string; preview?: MonthPreview }>(
      `/api/admin/rankings/${playersData.ranking.id}/${action}`,
      payload
    )

    if (!response.ok) {
      const details = formatAdminIssues(response.issues)
      setAdminActionError(
        details ? `${response.message}\n${details}` : response.message
      )
      setAdminActionLoading(null)
      return
    }

    setAdminActionSuccess(response.data.message)
    if (action === "recalculate") {
      // Atualizar so calcula a previa; nada e gravado ate o Salvar.
      setMonthPreview(
        response.data.preview
          ? { rankingId: playersData.ranking.id, data: response.data.preview }
          : null
      )
      setAdminActionLoading(null)
      return
    }
    setMonthPreview(null)
    if (action === "rollover") {
      // Mostra a rodada que abriu; se nenhuma abriu, continua na que fechou.
      setAdminMonth("")
      const fresh = await refreshPlayers(playersData.ranking.id, "", { bypassCache: true })
      if (!fresh?.roundState?.open) {
        setAdminMonth(month)
        await refreshPlayers(playersData.ranking.id, month, { bypassCache: true })
      }
    } else {
      await refreshPlayers(playersData.ranking.id, month, { bypassCache: true })
    }
    setAdminActionLoading(null)
  }, [canManageAll, canRestore, dialog, monthSaved, nextRound, playersData, rankings, refreshPlayers, selectedAdminMonth])

  const handleSaveMonth = useCallback(async () => {
    if (!playersData || !visiblePreview) return
    const confirmed = await dialog.confirm({
      ...saveConfirm({
        roundLabel: playersData.roundLabels?.[visiblePreview.month] ?? formatMonthYearPt(visiblePreview.month),
        categoryName: playersData.ranking.name,
        autoWalkovers: visiblePreview.autoWalkovers.length,
      }),
      confirmLabel: "Salvar",
    })
    if (!confirmed) return
    setAdminActionLoading("save")
    setAdminActionError(null)
    setAdminActionSuccess(null)

    const response = await apiPost<{ message: string }>(
      `/api/admin/rankings/${playersData.ranking.id}/save`,
      {
        referenceMonth: visiblePreview.month,
        expectedOrder: visiblePreview.order,
      }
    )

    if (!response.ok) {
      setAdminActionError(response.message)
      setAdminActionLoading(null)
      return
    }

    setMonthPreview(null)
    setAdminActionSuccess(response.data.message)
    const fresh = await refreshPlayers(playersData.ranking.id, visiblePreview.month, {
      bypassCache: true,
    })
    // Depois de salvar, abre o modo edicao para os ajustes manuais.
    if (fresh) {
      setDraftPlayers(fresh.players)
      setEditing(true)
      setReorderError(null)
    }
    setAdminActionLoading(null)
  }, [dialog, playersData, refreshPlayers, visiblePreview])

  // "Abrir agora" da próxima rodada programada (pedido do usuário, 06/12/2026):
  // mesma ação de Admin → Rodadas; as datas programadas não mudam.
  const handleOpenRoundNow = useCallback(async () => {
    if (!playersData || !nextRound) return
    const confirmed = await dialog.confirm({
      title: `Abrir a ${nextRound.label} agora?`,
      description: `${playersData.ranking.name}: a rodada abre já. As datas não mudam: os desafios começam nas datas do ponto azul e dos desafios livres. Para começar antes, mude as datas em Programar rodadas.`,
      confirmLabel: "Abrir agora",
    })
    if (!confirmed) return
    setAdminActionLoading("open")
    setAdminActionError(null)
    setAdminActionSuccess(null)
    const response = await apiPost<{ message: string }>(`/api/admin/rounds/${nextRound.id}/open`)
    if (!response.ok) {
      setAdminActionError(response.message)
      setAdminActionLoading(null)
      return
    }
    setAdminActionSuccess(response.data.message)
    // Como no Fechar: solta o mês que ficou preso e mostra a rodada aberta.
    setAdminMonth("")
    await refreshPlayers(playersData.ranking.id, "", { bypassCache: true })
    setAdminActionLoading(null)
  }, [dialog, nextRound, playersData, refreshPlayers])

  const categoryCards = useMemo(
    () =>
      rankings.map((category) => (
        <RankingCategoryCard
          key={category.id}
          category={category}
          isSelected={selectedId === String(category.id)}
          onSelect={handleSelectRanking}
        />
      )),
    [handleSelectRanking, rankings, selectedId]
  )
  const categoryGridClassName = useMemo(
    () => getCategoryGridClassName(rankings.length),
    [rankings.length]
  )

  const activePlayerViews = useMemo(() => {
    return deferredActivePlayers.map((player, index) => {
      const badgeClassName =
        "px-1.5 py-0.5 text-[10px] leading-none sm:px-2 sm:py-1 sm:text-xs"
      const name = formatName(player.firstName, player.lastName, player.nickname)
      const positionLabel = editing
        ? `#${index + 1}`
        : player.position > 0
        ? `#${player.position}`
        : "-"
      const canMoveUp = editing && index > 0
      const canMoveDown = editing && index < deferredActivePlayers.length - 1
      const statusBadges: PlayerStatusBadge[] = []

      if (player.isBluePoint) {
        statusBadges.push({
          label: "Ponto azul",
          tone: "info",
          className:
            `${badgeClassName} border-sky-400 bg-sky-500/90 text-white shadow-sm dark:border-sky-300 dark:bg-sky-400/90 dark:text-slate-900`,
        })
      }

      if (player.isAccessChallenge) {
        statusBadges.push({ label: "Acesso", tone: "neutral" })
      }

      if (player.summary) {
        if (player.summary.result !== "pending") {
          statusBadges.push({
            label: player.summary.result === "win" ? "Vitória" : "Derrota",
            tone: resultTone[player.summary.result],
            className: badgeClassName,
          })
        } else if (player.summary.status) {
          statusBadges.push({
            label: statusLabelMap[player.summary.status],
            tone: statusTone[player.summary.status],
            className: badgeClassName,
          })
        }
      }

      const rowActions = rankingRowActions({ canManage, editing, isPastMonth, hasOpenRound })
      const showChallenge = rowActions.challenge
      // Regra compartilhada com as sugestões do Dashboard (challenge-eligibility.ts).
      const viewer: ChallengeViewer = {
        userId: playersData?.viewerId ?? 0,
        position: viewerPosition,
        isBlue: viewerIsBlue,
        blueCanChallengeInOpen: viewerBlueCanChallengeInOpen,
        isAccess: viewerIsAccess,
        isSuspended: viewerIsSuspended,
        hasChallenge: viewerHasChallenge,
        monthLocked: viewerMonthLocked,
      }
      const target: ChallengeTarget = {
        userId: player.userId,
        position: player.position,
        isBluePoint: player.isBluePoint,
        isSuspended: player.isSuspended,
        hasChallenge: Boolean(player.summary),
      }
      const rules: ChallengeRules = {
        phase: effectivePhase,
        maxUp,
        accessThreshold: playersData?.accessThreshold ?? null,
      }
      const targetHasChallenge = target.hasChallenge
      const challengeClaimed = viewerChallengeTargetId === player.userId
      const showChallengeButton = showChallenge && showChallengeTo(viewer, target, rules)
      // Se ESTE jogador ja pode desafiar agora (fase liberada + tipo permitido
      // para o perfil dele). Durante a janela exclusiva de ponto azul, quem nao
      // tem ponto azul ainda nao pode — e por isso deve ver o cronometro.
      const viewerCanChallengeNow = clientCanChallenge && challengeTypeAllowed(viewer, effectivePhase)
      const canChallenge = showChallenge && canChallengeNow(viewer, target, rules)
      const challengeDisabled = showChallengeButton && !canChallenge
      const showCountdown =
        !viewerIsSuspended &&
        showChallengeButton &&
        !viewerHasChallenge &&
        !targetHasChallenge &&
        !viewerCanChallengeNow
      const rowTone = rankingRowTone({ index, isBluePoint: player.isBluePoint })
      // Item 4.2: só para quem está na lista desta categoria, no mês aberto.
      const reasonFor =
        showChallenge && viewerListed && !canChallenge && player.userId !== viewer.userId
          ? (windowLabel: string | null) =>
              challengeBlockReason(viewer, { ...target, name: player.firstName }, rules, windowLabel)
          : null

      return {
        player,
        name,
        positionLabel,
        canMoveUp,
        canMoveDown,
        statusBadges,
        showChallengeButton,
        challengeDisabled,
        challengeClaimed,
        canChallenge,
        showCountdown,
        showAdminEdit: rowActions.adminEdit,
        cardClassName: rowTone,
        monthChange: isPastMonth ? monthChangeBadge(player.monthChange) : null,
        reasonFor,
      } satisfies ActivePlayerCardView
    })
  }, [
    deferredActivePlayers,
    canManage,
    isPastMonth,
    hasOpenRound,
    clientCanChallenge,
    editing,
    effectivePhase,
    maxUp,
    playersData?.accessThreshold,
    playersData?.viewerId,
    viewerHasChallenge,
    viewerIsAccess,
    viewerIsBlue,
    viewerListed,
    viewerBlueCanChallengeInOpen,
    viewerIsSuspended,
    viewerChallengeTargetId,
    viewerMonthLocked,
    viewerPosition,
  ])

  const activePlayerCards = useMemo(
    () =>
      activePlayerViews.map((row) => (
        <RankingPlayerCard
          key={row.player.userId}
          row={row}
          isSelected={selectedPlayerId === row.player.userId}
          isHighlighted={highlightedUserId === row.player.userId}
          editing={editing}
          isDragging={draggingId === row.player.userId}
          isActionLoading={actionLoading === row.player.userId}
          countdownText={row.showCountdown ? countdownText : ""}
          reasonText={
            reasonUserId === row.player.userId && row.reasonFor
              ? row.reasonFor(countdownText || null)
              : null
          }
          onToggleReason={handleToggleReason}
          onOpenHistory={handleSelectPlayer}
          onChallenge={handleChallenge}
          onOpenEdit={openEditModal}
          onMoveUp={handleMoveUp}
          onMoveDown={handleMoveDown}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onDragEnd={handleDragEnd}
        />
      )),
    [
      actionLoading,
      activePlayerViews,
      reasonUserId,
      handleToggleReason,
      countdownText,
      draggingId,
      editing,
      handleSelectPlayer,
      handleChallenge,
      handleMoveDown,
      handleMoveUp,
      handleDragEnd,
      handleDrop,
      handleDragOver,
      handleDragStart,
      openEditModal,
      selectedPlayerId,
      highlightedUserId,
    ]
  )

  // Linha no topo da lista: por que o jogador não vê "Desafiar" (ou até onde
  // pode desafiar). Só no mês aberto e fora do modo edição.
  const viewerInActiveList = Boolean(
    playersData?.players.some((player) => player.userId === playersData.viewerId)
  )
  const challengeStatus =
    playersData && !editing && isOpenMonthSelected
      ? challengeStatusLine({
          inCategory: viewerInActiveList,
          suspended: viewerIsSuspended,
          hasChallenge: viewerHasChallenge,
          monthSaved: viewerMonthLocked,
          phase: effectivePhase,
          isBlue: viewerIsBlue,
          blueCanChallengeInOpen: viewerBlueCanChallengeInOpen,
          isAccess: viewerIsAccess,
          accessThreshold: playersData.accessThreshold,
          position: viewerPosition,
          maxUp,
          windowLabel: countdownText || null,
          hasOpenRound,
        })
      : null
  const viewerId = playersData?.viewerId ?? null
  const scrollToViewer = useCallback(() => {
    if (!viewerId) return
    document
      .querySelector(`[data-ranking-user="${viewerId}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" })
    // Destaca a linha por 2 segundos (item 2.3).
    setHighlightedUserId(viewerId)
  }, [viewerId])
  useEffect(() => {
    if (highlightedUserId === null) return
    const timer = window.setTimeout(() => setHighlightedUserId(null), 2000)
    return () => window.clearTimeout(timer)
  }, [highlightedUserId])

  // Item 2.3: o jogador escolhe a rodada atual ou uma anterior, pelo nome
  // ("1ª rodada de 2027 · fevereiro"); sem rodada aberta, "Agora" são as
  // posições de hoje.
  const playerMonthOptions = useMemo(() => {
    const estimated = new Set(playersData?.estimatedMonths ?? [])
    const labels = playersData?.roundLabels ?? {}
    return monthOptions.map((option) => {
      const name = labels[option.value] ?? monthSlashYear(option.value)
      return {
        value: option.value,
        label:
          option.value === openMonthValue
            ? hasOpenRound
              ? `${name} (atual)`
              : "Agora (sem rodada aberta)"
            : `${name}${estimated.has(option.value) ? " (estimado)" : ""}`,
      }
    })
  }, [hasOpenRound, monthOptions, openMonthValue, playersData?.estimatedMonths, playersData?.roundLabels])

  if (loadingRankings) {
    return (
      <div className="space-y-6">
        <div
          className={getCategoryGridClassName(3)}
        >
          {Array.from({ length: 3 }).map((_, index) => (
            <Card
              key={`ranking-skeleton-${index}`}
              className="gap-0 p-0 shadow-none"
            >
              <div className="flex h-full items-center justify-between gap-2 px-3 py-2">
                <Skeleton className="h-3.5 w-28 sm:w-32" />
                <Skeleton className="h-4 w-10 rounded-full" />
              </div>
            </Card>
          ))}
        </div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (loadError) {
    return (
      <EmptyState
        title="Não foi possível carregar o ranking"
        description={loadError}
      />
    )
  }

  if (!rankings.length) {
    return (
      <EmptyState
        title="Nenhum ranking encontrado"
        description="Cadastre categorias para acompanhar os jogadores."
      />
    )
  }

  return (
    <div className="space-y-8">
      <div className={categoryGridClassName}>
        {categoryCards}
      </div>

      {loadingPlayers || !playersData ? (
        <Card>
          <CardContent className="space-y-3 py-6">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-4">
            {actionError ? (
              <p className="text-sm text-destructive" role="alert">
                {actionError}
              </p>
            ) : null}

            {canManage ? (
              <div className="rounded-lg border bg-muted/40 p-4 text-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Ordenação manual
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Arraste os jogadores ativos para ajustar a posição.
                    </p>
                  </div>
                  {editing ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        onClick={handleSaveOrder}
                      disabled={reorderLoading || !canSaveOrder}
                    >
                      {reorderLoading ? "Salvando..." : "Salvar ordem"}
                    </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleCancelOrder}
                        disabled={reorderLoading}
                      >
                        Cancelar
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleEditToggle}
                      disabled={
                        playersData.players.length === 0 || !isOpenMonthSelected
                      }
                    >
                      Modo edição
                    </Button>
                  )}
                </div>
                  {reorderError ? (
                    <p className="mt-2 text-xs text-destructive" role="alert">
                      {reorderError}
                    </p>
                  ) : null}
                </div>
            ) : null}

            {canManage ? (
              <div className="rounded-lg border bg-muted/40 p-4 text-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Administração da rodada
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Programe as rodadas e mantenha o ranking atualizado.
                    </p>
                  </div>
                  {canManageAll ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href="/admin/rodadas">Programar rodadas</Link>
                    </Button>
                  ) : null}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(220px,_2fr)_auto] sm:items-end">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="admin-month">Rodada</Label>
                      <Select
                        value={selectedAdminMonth}
                        onValueChange={setAdminMonth}
                      >
                        <SelectTrigger id="admin-month">
                          <SelectValue placeholder="Selecione" />
                        </SelectTrigger>
                        <SelectContent>
                          {monthOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {adminRoundOptionLabel({
                                value: option.value,
                                liveMonth: openMonthValue,
                                openRoundMonth,
                                roundLabel: playersData.roundLabels?.[option.value],
                                fallback: option.label,
                              })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="text-xs text-muted-foreground sm:self-end sm:pb-2">
                      {nextRound ? (
                        <p>
                          Próxima: {nextRound.label}
                          {nextRound.state === "programada"
                            ? `, abre em ${formatRoundMoment(new Date(nextRound.opensAt))}`
                            : nextRound.state === "esperando"
                              ? `, abre quando esta fechar (era ${formatRoundMoment(new Date(nextRound.opensAt))})`
                              : " está atrasada: o ponto azul já passou."}
                          {nextRound.state === "programada" && canManageAll && !hasOpenRound ? (
                            <>
                              {" "}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="ml-1 h-7 px-2 text-xs"
                                onClick={handleOpenRoundNow}
                                disabled={adminActionLoading !== null}
                              >
                                {adminActionLoading === "open" ? "Abrindo..." : "Abrir agora"}
                              </Button>
                            </>
                          ) : null}
                          {nextRound.state === "atrasada" && canManageAll ? (
                            <>
                              {" "}
                              <Link href="/admin/rodadas" className="font-medium text-primary underline">
                                Ajustar datas
                              </Link>
                            </>
                          ) : null}
                        </p>
                      ) : (
                        <p>
                          Nenhuma rodada programada
                          {canManageAll ? (
                            <>
                              {" · "}
                              <Link href="/admin/rodadas" className="font-medium text-primary underline">
                                Programar
                              </Link>
                            </>
                          ) : null}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div
                      className="grid grid-cols-4 overflow-hidden rounded-md border text-center text-xs"
                      aria-label="Etapa da rodada"
                    >
                      {ROUND_STAGES.map((item) => (
                        <span
                          key={item.key}
                          aria-current={item.key === stage ? "step" : undefined}
                          className={cn(
                            "px-2 py-1.5",
                            item.key === stage
                              ? "bg-primary font-semibold text-primary-foreground"
                              : "bg-background text-muted-foreground"
                          )}
                        >
                          {item.label}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={() => runAdminAction("recalculate")}
                      disabled={
                        !hasOpenRound ||
                        stage !== "aberta" ||
                        adminActionLoading !== null
                      }
                    >
                      {adminActionLoading === "recalculate"
                        ? "Atualizando..."
                        : "Atualizar ranking"}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => runAdminAction("rollover")}
                      disabled={
                        adminActionLoading !== null || stage !== "salva" || !canCloseMonth
                      }
                    >
                      {adminActionLoading === "rollover"
                        ? "Fechando..."
                        : "Fechar rodada"}
                    </Button>
                    </div>
                  </div>
                </div>
                <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                  <p className="text-xs font-semibold text-destructive">Ações de cuidado</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => runAdminAction("restore")}
                      disabled={adminActionLoading !== null || stage !== "salva" || !canRestore}
                    >
                      {adminActionLoading === "restore"
                        ? "Restaurando..."
                        : "Restaurar"}
                    </Button>
                    {canManageAll ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => runAdminAction("rollover", { includeAll: true })}
                        disabled={adminActionLoading !== null || stage !== "salva"}
                      >
                        Fechar todas as categorias
                      </Button>
                    ) : null}
                  </div>
                </div>
                {adminActionError ? (
                  <p
                    className="mt-2 whitespace-pre-line text-xs text-destructive"
                    role="alert"
                  >
                    {adminActionError}
                  </p>
                ) : null}
                {adminActionSuccess ? (
                  <p className="mt-2 text-xs text-success" role="status">
                    {adminActionSuccess}
                  </p>
                ) : null}
                {isOpenMonthSelected && !visiblePreview ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {monthSaved
                      ? "Ranking da rodada salvo. Ajuste a ordem no Modo edição se precisar e depois feche a rodada."
                      : "Use Atualizar ranking para ver a prévia e depois Salvar. Fechar rodada libera depois do Salvar."}
                  </p>
                ) : null}
                {visiblePreview && previewSplit ? (
                  <div className="mt-4 space-y-3 rounded-md border bg-background p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {playersData.roundLabels?.[visiblePreview.month]
                            ? `Prévia da ${playersData.roundLabels[visiblePreview.month]}`
                            : `Prévia de ${formatMonthYearPt(visiblePreview.month)}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Nada foi gravado ainda. Confira e clique em Salvar.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={handleSaveMonth}
                          disabled={
                            adminActionLoading !== null ||
                            visiblePreview.violations.length > 0
                          }
                        >
                          {adminActionLoading === "save" ? "Salvando..." : "Salvar"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setMonthPreview(null)}
                          disabled={adminActionLoading !== null}
                        >
                          Cancelar
                        </Button>
                      </div>
                    </div>

                    {visiblePreview.violations.length ? (
                      <div
                        className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive"
                        role="alert"
                      >
                        <p className="font-semibold">
                          Desafios fora da regra. Corrija ou cancele antes de salvar:
                        </p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {visiblePreview.violations.map((violation) => (
                            <li key={violation}>{violation}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {visiblePreview.autoWalkovers.length ? (
                      <div className="text-xs">
                        <p className="font-semibold text-foreground">
                          Viram W.O. duplo ao salvar (sem resultado lançado):
                        </p>
                        <ul className="mt-1 space-y-0.5 text-muted-foreground">
                          {visiblePreview.autoWalkovers.map((item) => (
                            <li key={item.challengeId}>
                              #{item.challengeId} {item.challengerName} x{" "}
                              {item.challengedName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {visiblePreview.penalties.length ? (
                      <div className="text-xs">
                        <p className="font-semibold text-foreground">
                          Penalidade de W.O. (perde 10 posições):
                        </p>
                        <ul className="mt-1 space-y-0.5 text-muted-foreground">
                          {visiblePreview.penalties.map((penalty) => (
                            <li key={penalty.userId}>
                              {penalty.name}: {penalty.reason}
                              {penalty.newPosition
                                ? ` (fica em ${penalty.newPosition}º)`
                                : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div className="text-xs">
                      <p className="font-semibold text-foreground">
                        Mudanças de posição ({previewSplit.changed.length})
                      </p>
                      {previewSplit.changed.length ? (
                        <table className="mt-1 w-full">
                          <thead>
                            <tr className="text-left text-muted-foreground">
                              <th className="py-1 pr-2 font-medium">Antes</th>
                              <th className="py-1 pr-2 font-medium">Agora</th>
                              <th className="py-1 pr-2 font-medium">Jogador</th>
                              <th className="py-1 text-right font-medium">Mudança</th>
                            </tr>
                          </thead>
                          <tbody>
                            {previewSplit.changed.map((row) => (
                              <tr key={row.userId} className="border-t">
                                <td className="py-1 pr-2 tabular-nums">
                                  {row.startPosition ?? "-"}
                                </td>
                                <td className="py-1 pr-2 font-semibold tabular-nums">
                                  {row.newPosition}
                                </td>
                                <td className="py-1 pr-2">{row.name}</td>
                                <td
                                  className={cn(
                                    "py-1 text-right",
                                    row.delta !== null && row.delta > 0 && "text-success",
                                    row.delta !== null && row.delta < 0 && "text-destructive"
                                  )}
                                >
                                  {row.delta === null
                                    ? "entrou"
                                    : row.delta > 0
                                    ? `subiu ${row.delta}`
                                    : `caiu ${-row.delta}`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <p className="mt-1 text-muted-foreground">
                          Ninguem muda de posição.
                        </p>
                      )}
                    </div>

                    {previewSplit.unchanged.length ? (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground">
                          Sem mudança ({previewSplit.unchanged.length})
                        </summary>
                        <ul className="mt-1 space-y-0.5 text-muted-foreground">
                          {previewSplit.unchanged.map((row) => (
                            <li key={row.userId}>
                              {row.newPosition}. {row.name}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}

                    {visiblePreview.log.length ? (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground">
                          Como foi calculado ({visiblePreview.log.length})
                        </summary>
                        <ul className="mt-1 space-y-0.5 text-muted-foreground">
                          {visiblePreview.log.map((line, index) => (
                            <li key={`${index}-${line}`}>{line}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}

                    {visiblePreview.suspended.length ? (
                      <p className="text-xs text-muted-foreground">
                        Suspensos (vão para o fim da lista):{" "}
                        {visiblePreview.suspended.map((item) => item.name).join(", ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {!canManage && playerMonthOptions.length > 1 ? (
              <div className="flex items-center gap-2">
                <Label htmlFor="player-month" className="shrink-0 text-sm">
                  Rodada
                </Label>
                <Select value={selectedAdminMonth} onValueChange={setAdminMonth}>
                  <SelectTrigger id="player-month" className="w-full sm:w-80">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {playerMonthOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {noRound ? (
              <div className="rounded-lg border bg-muted/40 px-3 py-2" role="status">
                <p className="text-sm font-semibold text-foreground">{noRound.title}</p>
                <p className="text-xs text-muted-foreground sm:text-sm">{noRound.description}</p>
              </div>
            ) : null}

            {isPastMonth && playersData.month ? (
              <p
                className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-medium text-foreground sm:text-sm"
                role="status"
              >
                {pastMonthNotice(
                  playersData.month.value,
                  Boolean(playersData.month.estimated),
                  playersData.roundLabels?.[playersData.month.value]
                )}
              </p>
            ) : null}

            {challengeStatus || (viewerInActiveList && !editing) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                {challengeStatus ? (
                  <p className="min-w-0 flex-1 text-xs text-muted-foreground sm:text-sm">
                    {challengeStatus}
                  </p>
                ) : null}
                {viewerInActiveList && !editing ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    onClick={scrollToViewer}
                  >
                    Ir para minha posição
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5 sm:space-y-3">
              {activePlayers.length ? (
                activePlayerCards
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nenhum jogador ativo encontrado neste ranking.
                </p>
              )}
            </div>

          </div>
          {historyModalOpen ? (
            <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
              <div
                className="absolute inset-0 bg-black/50"
                onClick={closeHistoryModal}
              />
              <Card className="relative z-10 w-full max-w-3xl shadow-lg">
                <CardHeader className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg">Histórico</CardTitle>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={closeHistoryModal}
                    aria-label="Fechar"
                  >
                    <X className="size-4" />
                  </Button>
                </CardHeader>
                <CardContent className="max-h-[75vh] overflow-y-auto">
                  {/* Item 2.2: a mesma tela do "Meu histórico", com o confronto direto. */}
                  {playersData && selectedPlayerId ? (
                    <PlayerHistory
                      key={`${playersData.ranking.id}-${selectedPlayerId}`}
                      userId={selectedPlayerId}
                      rankingId={playersData.ranking.id}
                      isSelf={selectedPlayerId === playersData.viewerId}
                    />
                  ) : null}
                </CardContent>
              </Card>
            </div>
          ) : null}
          {editingPlayer ? (
            <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
              <div
                className="absolute inset-0 bg-black/50"
                onClick={closeEditModal}
              />
              <Card className="relative z-10 w-full max-w-lg shadow-lg">
                <CardHeader className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">Editar jogador</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Ajuste o status do jogador no ranking.
                    </p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={closeEditModal}
                    aria-label="Fechar"
                  >
                    <X className="size-4" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-lg border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Jogador</p>
                    <p className="text-sm font-semibold text-foreground">
                      {formatName(
                        editingPlayer.firstName,
                        editingPlayer.lastName,
                        editingPlayer.nickname
                      )}
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="edit-blue">Ponto azul</Label>
                      <Select
                        value={editForm.isBluePoint ? "yes" : "no"}
                        onValueChange={(value) =>
                          setEditForm((current) => ({
                            ...current,
                            isBluePoint: value === "yes",
                          }))
                        }
                      >
                        <SelectTrigger id="edit-blue">
                          <SelectValue placeholder="Selecione" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="yes">Sim</SelectItem>
                          <SelectItem value="no">Não</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-license">Em licença</Label>
                      <Select
                        value={editForm.isSuspended ? "yes" : "no"}
                        onValueChange={(value) =>
                          setEditForm((current) => ({
                            ...current,
                            isSuspended: value === "yes",
                          }))
                        }
                      >
                        <SelectTrigger id="edit-license">
                          <SelectValue placeholder="Selecione" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="yes">Sim</SelectItem>
                          <SelectItem value="no">Não</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-access">Desafio de acesso</Label>
                      <Select
                        value={editForm.isAccessChallenge ? "yes" : "no"}
                        onValueChange={(value) =>
                          setEditForm((current) => ({
                            ...current,
                            isAccessChallenge: value === "yes",
                          }))
                        }
                      >
                        <SelectTrigger id="edit-access">
                          <SelectValue placeholder="Selecione" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="yes">Sim</SelectItem>
                          <SelectItem value="no">Não</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {editError ? (
                    <p className="text-xs text-destructive" role="alert">
                      {editError}
                    </p>
                  ) : null}
                  <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                    <Button
                      variant="ghost"
                      onClick={closeEditModal}
                      disabled={editSaving}
                    >
                      Cancelar
                    </Button>
                    <Button onClick={handleSavePlayer} disabled={editSaving}>
                      {editSaving ? "Salvando..." : "Salvar"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
