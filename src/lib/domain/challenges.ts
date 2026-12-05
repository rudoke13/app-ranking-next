import { appMonthStart } from "@/lib/app-month"
import { db } from "@/lib/db"

export type ChallengeWindow = {
  roundStart: Date
  roundEnd: Date | null
  blueStart: Date
  blueEnd: Date | null
  openStart: Date
  openEnd: Date | null
}

export type ChallengeWindowState = {
  phase:
    | "before"
    | "waiting_blue"
    | "closed"
    | "blue"
    | "waiting_open"
    | "after_open"
    | "open"
  canChallenge: boolean
  requiresBlue: boolean
  requiresRegular: boolean
  message: string
  unlockAt: Date | null
  roundStart: Date
  blueStart: Date
  blueEnd: Date | null
  openStart: Date
  openEnd: Date | null
  roundEnd: Date | null
}

type OpenRoundRecord = {
  reference_month: Date
  round_opens_at: Date | null
  matches_deadline: Date | null
  blue_point_opens_at: Date | null
  blue_point_closes_at: Date | null
  open_challenges_at: Date | null
  open_challenges_end_at: Date | null
}

type ResolveChallengeWindowOptions = {
  openRankingRound?: OpenRoundRecord | null
  openGlobalRound?: OpenRoundRecord | null
}

type ChallengeRoundCacheEntry = {
  cachedAt: number
  openRankingRound: OpenRoundRecord | null
  openGlobalRound: OpenRoundRecord | null
}

const CHALLENGE_WINDOW_ROUNDS_CACHE_TTL_MS = 5_000
const challengeRoundCache = new Map<number, ChallengeRoundCacheEntry>()

const readCachedRounds = (rankingId: number) => {
  const cached = challengeRoundCache.get(rankingId)
  if (!cached) return null
  if (Date.now() - cached.cachedAt > CHALLENGE_WINDOW_ROUNDS_CACHE_TTL_MS) {
    challengeRoundCache.delete(rankingId)
    return null
  }
  return cached
}

const hasProvidedRounds = (options?: ResolveChallengeWindowOptions) =>
  Boolean(options && ("openRankingRound" in options || "openGlobalRound" in options))

// A rodada aberta da categoria; senão a geral aberta; senão nenhuma.
export function pickOpenRound<T>(rankingRound: T | null, globalRound: T | null): T | null {
  return rankingRound ?? globalRound ?? null
}

// Spec 2026-12-04 (R9): sem rodada aberta ninguém desafia; não há mais a janela
// inventada pelo calendário. `moment` fica na assinatura dos chamadores.
export async function resolveChallengeWindows(
  rankingId: number,
  _moment: Date,
  options?: ResolveChallengeWindowOptions
): Promise<ChallengeWindow | null> {
  let openRankingRound: OpenRoundRecord | null = null
  let openGlobalRound: OpenRoundRecord | null = null

  if (hasProvidedRounds(options)) {
    openRankingRound = options?.openRankingRound ?? null
    openGlobalRound = options?.openGlobalRound ?? null
  } else {
    const cached = readCachedRounds(rankingId)
    if (cached) {
      openRankingRound = cached.openRankingRound
      openGlobalRound = cached.openGlobalRound
    } else {
      ;[openRankingRound, openGlobalRound] = await Promise.all([
        db.rounds.findFirst({
          where: {
            status: "open",
            ranking_id: rankingId,
          },
          select: {
            reference_month: true,
            round_opens_at: true,
            matches_deadline: true,
            blue_point_opens_at: true,
            blue_point_closes_at: true,
            open_challenges_at: true,
            open_challenges_end_at: true,
          },
          orderBy: [{ reference_month: "desc" }, { id: "desc" }],
        }),
        db.rounds.findFirst({
          where: {
            status: "open",
            ranking_id: null,
          },
          select: {
            reference_month: true,
            round_opens_at: true,
            matches_deadline: true,
            blue_point_opens_at: true,
            blue_point_closes_at: true,
            open_challenges_at: true,
            open_challenges_end_at: true,
          },
          orderBy: [{ reference_month: "desc" }, { id: "desc" }],
        }),
      ])

      challengeRoundCache.set(rankingId, {
        cachedAt: Date.now(),
        openRankingRound,
        openGlobalRound,
      })
    }
  }

  const round = pickOpenRound(openRankingRound, openGlobalRound)
  if (!round || !round.blue_point_opens_at || !round.open_challenges_at) return null

  const referenceMonth = `${round.reference_month.getUTCFullYear()}-${String(round.reference_month.getUTCMonth() + 1).padStart(2, "0")}`
  const roundStart = round.round_opens_at ?? appMonthStart(referenceMonth)
  const roundEnd = round.matches_deadline ?? null

  let blueStart = new Date(round.blue_point_opens_at)
  let blueEnd = round.blue_point_closes_at
    ? new Date(round.blue_point_closes_at)
    : null

  let openStart = new Date(round.open_challenges_at)
  let openEnd = round.open_challenges_end_at
    ? new Date(round.open_challenges_end_at)
    : round.matches_deadline
    ? new Date(round.matches_deadline)
    : null

  if (blueStart < roundStart) {
    blueStart = new Date(roundStart)
  }

  if (blueEnd && blueEnd < blueStart) {
    blueEnd = new Date(blueStart)
  }

  if (!blueEnd) {
    blueEnd = new Date(openStart)
  }

  if (openStart < blueStart) {
    openStart = new Date(blueStart)
  }

  if (blueEnd && openStart < blueEnd) {
    openStart = new Date(blueEnd)
  }

  if (openEnd && roundEnd && openEnd > roundEnd) {
    openEnd = new Date(roundEnd)
  }

  return {
    roundStart,
    roundEnd,
    blueStart,
    blueEnd,
    openStart,
    openEnd,
  }
}

// Estado mandado às telas quando a categoria não tem rodada aberta (R9).
export function noRoundWindowState() {
  return {
    phase: "closed" as const,
    canChallenge: false,
    requiresBlue: false,
    requiresRegular: false,
    message: "Sem rodada aberta",
    unlockAt: null,
  }
}

export function toWindowState(
  window: ChallengeWindow,
  now: Date = new Date()
): ChallengeWindowState {
  const formatMessageDate = (date: Date) =>
    date.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })

  if (now < window.roundStart) {
    return {
      phase: "before",
      canChallenge: false,
      requiresBlue: false,
      requiresRegular: false,
      message: `Rodada abre em ${formatMessageDate(window.roundStart)}.`,
      unlockAt: window.roundStart,
      ...window,
    }
  }

  if (window.roundEnd && now > window.roundEnd) {
    return {
      phase: "closed",
      canChallenge: false,
      requiresBlue: false,
      requiresRegular: false,
      message: "Período da rodada encerrado.",
      unlockAt: null,
      ...window,
    }
  }

  if (now < window.blueStart) {
    return {
      phase: "waiting_blue",
      canChallenge: false,
      requiresBlue: false,
      requiresRegular: false,
      message: `Os desafios ainda não estão liberados. A janela de ponto azul inicia em ${formatMessageDate(
        window.blueStart
      )}.`,
      unlockAt: window.blueStart,
      ...window,
    }
  }

  const blueEnd = window.blueEnd ?? window.openStart
  if (now < blueEnd) {
    return {
      phase: "blue",
      canChallenge: true,
      requiresBlue: true,
      requiresRegular: false,
      message: "Período exclusivo para ponto azul.",
      unlockAt: window.openStart,
      ...window,
    }
  }

  if (now < window.openStart) {
    return {
      phase: "waiting_open",
      canChallenge: false,
      requiresBlue: false,
      requiresRegular: false,
      message: `Os desafios livres serão liberados em ${formatMessageDate(
        window.openStart
      )}.`,
      unlockAt: window.openStart,
      ...window,
    }
  }

  if (window.openEnd && now >= window.openEnd) {
    return {
      phase: "after_open",
      canChallenge: false,
      requiresBlue: false,
      requiresRegular: false,
      message: "Janela de desafios livres encerrada.",
      unlockAt: null,
      ...window,
    }
  }

  return {
    phase: "open",
    canChallenge: true,
    requiresBlue: false,
    requiresRegular: false,
    message: "Desafios livres ativos.",
    unlockAt: null,
    ...window,
  }
}
