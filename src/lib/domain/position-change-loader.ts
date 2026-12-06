import { db } from "@/lib/db"
import { monthKeyFromValue, shiftMonthValue } from "@/lib/date"
import { challengesInPeriod } from "@/lib/domain/challenge-month"
import { accessFromCreatedEvent, buildMonthEvents, licenseReturnFromCreatedEvent } from "@/lib/domain/month-flow"
import { explainPositionChange, type MonthGame, type PositionChange } from "@/lib/domain/position-change"
import { monthPeriodLines } from "@/lib/domain/position-log"
import { loadPositionLog } from "@/lib/domain/position-log-loader"
import { CATEGORY_RULES_SELECT, categoryChallengeRange } from "@/lib/domain/category-rules"
import { resolveChallengeMonthValue } from "@/lib/domain/walkover-penalty"
import type { WalkoverPenaltyReason } from "@/lib/domain/walkover-rules"
import {
  describePositionChange,
  playerFullName,
  type PositionChangeText,
} from "@/lib/ui/position-change-text"

// Explicação da mudança de posição de um jogador em alguns meses (item 4).
// Só lê o que já está gravado: as posições de início e de fim de cada mês e os
// desafios concluídos do mês (mês do agendamento, regulamento 2.2). Quem venceu
// é lido como no cálculo do mês (buildMonthEvents), e o desafio de acesso pela
// marca gravada ao criar o desafio (challenge_events). Quatro consultas no total.

export type MonthPositionChange = {
  // true = o admin já salvou o ranking do mês (existe a posição de fim)
  monthSaved: boolean
  positionChange: PositionChangeText | null
}

const monthValueOf = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`

const idsIn = (change: PositionChange) => [
  change.userId,
  ...change.ownGames.map((game) => game.opponentId),
  ...[...change.passedAhead, ...change.fellBehind].flatMap((player) => [
    player.userId,
    ...("opponentId" in player.reason ? [player.reason.opponentId] : []),
  ]),
]

export async function loadPositionChanges(input: {
  rankingId: number
  userId: number
  months: string[]
  penaltyReasonsByMonth: Map<string, WalkoverPenaltyReason[]>
  // Mudanças registradas do período de cada mês (spec 2026-12-04-historico-acoes,
  // R4). Os textos falam com "você": só quando o próprio jogador olha.
  withLog?: boolean
}): Promise<Map<string, MonthPositionChange>> {
  const result = new Map<string, MonthPositionChange>()
  const months = [...new Set(input.months)].sort()
  if (!months.length) return result

  const [snapshots, challenges] = await Promise.all([
    db.ranking_snapshots.findMany({
      where: {
        ranking_id: input.rankingId,
        round_month: { in: months.map((month) => monthKeyFromValue(month)) },
      },
      select: { round_month: true, snapshot_type: true, user_id: true, position: true },
    }),
    db.challenges.findMany({
      where: {
        ranking_id: input.rankingId,
        status: "completed",
        // Pelo mês da rodada do jogo (spec 2026-12-04, R2).
        ...challengesInPeriod(
          monthKeyFromValue(months[0]),
          monthKeyFromValue(shiftMonthValue(months[months.length - 1], 1))
        ),
      },
      orderBy: [{ played_at: "asc" }, { scheduled_for: "asc" }, { id: "asc" }],
      select: {
        id: true,
        status: true,
        winner: true,
        challenger_id: true,
        challenged_id: true,
        challenger_games: true,
        challenged_games: true,
        challenger_walkover: true,
        challenged_walkover: true,
        challenger_retired: true,
        challenged_retired: true,
        challenger_position_at_challenge: true,
        challenged_position_at_challenge: true,
        played_at: true,
        scheduled_for: true,
        rounds: { select: { reference_month: true } },
      },
    }),
  ])

  // Desafio de acesso: o que o desafio gravou ao ser criado (como no cálculo).
  const createdEvents = challenges.length
    ? await db.challenge_events.findMany({
        where: { challenge_id: { in: challenges.map((challenge) => challenge.id) }, event_type: "created" },
        select: { challenge_id: true, payload: true },
      })
    : []
  const accessByChallenge = new Map<number, boolean>()
  // Jogo de volta da licença: a mesma marca do evento de criação.
  const licenseReturnIds = new Set<number>()
  for (const event of createdEvents) {
    const access = accessFromCreatedEvent(event.payload)
    if (access !== null) accessByChallenge.set(event.challenge_id, access)
    if (licenseReturnFromCreatedEvent(event.payload)) licenseReturnIds.add(event.challenge_id)
  }

  const changes = new Map<string, PositionChange | null>()
  // Último lugar de cada mês: maior posição de fim (desafio de acesso perdido).
  const lastPositionByMonth = new Map<string, number>()
  const savedMonths = new Set<string>()
  const startedMonths = new Set<string>()
  for (const month of months) {
    const start = new Map<number, number>()
    const end = new Map<number, number>()
    for (const row of snapshots) {
      if (monthValueOf(row.round_month) !== month) continue
      ;(row.snapshot_type === "end" ? end : start).set(row.user_id, row.position)
    }
    if (end.size) savedMonths.add(month)
    lastPositionByMonth.set(month, Math.max(0, ...end.values()))
    if (start.size) startedMonths.add(month)

    const rows = challenges.filter((challenge) => resolveChallengeMonthValue(challenge) === month)
    const rowById = new Map(rows.map((row) => [row.id, row]))
    const { events } = buildMonthEvents(rows, {
      accessByUser: new Map(),
      accessLimit: null,
      adminCreatedIds: new Set(),
      licenseReturnIds,
    })
    const games: MonthGame[] = events.map((event) => {
      const row = rowById.get(event.challengeId ?? -1)
      return {
        challengerId: event.challengerId,
        challengedId: event.challengedId,
        result: event.result,
        challengerWalkover: Boolean(row?.challenger_walkover),
        challengedWalkover: Boolean(row?.challenged_walkover),
        challengerRetired: Boolean(row?.challenger_retired),
        challengedRetired: Boolean(row?.challenged_retired),
        access: accessByChallenge.get(event.challengeId ?? -1) ?? null,
        licenseReturn: Boolean(event.isLicenseReturn),
      }
    })
    changes.set(month, explainPositionChange({ userId: input.userId, start, end, games }))
  }

  const ids = [...new Set([...changes.values()].flatMap((change) => (change ? idsIn(change) : [])))]
  const users = ids.length
    ? await db.users.findMany({
        where: { id: { in: ids } },
        select: { id: true, first_name: true, last_name: true, nickname: true },
      })
    : []
  const userById = new Map(users.map((user) => [user.id, user]))
  const nameOf = (userId: number) => playerFullName(userById.get(userId), userId)
  const log = input.withLog ? await loadPositionLog(input.rankingId, input.userId) : null
  // Alcance da categoria (6.3): o texto "desafiou mais de N acima" usa o de hoje.
  const range = categoryChallengeRange(
    await db.rankings.findUnique({ where: { id: input.rankingId }, select: CATEGORY_RULES_SELECT })
  )

  for (const month of months) {
    // Mês sem ranking gravado (recesso, sem rodada): nada aparece (spec).
    if (!savedMonths.has(month) && !startedMonths.has(month)) continue
    const change = changes.get(month) ?? null
    result.set(month, {
      monthSaved: savedMonths.has(month),
      positionChange:
        change && savedMonths.has(month)
          ? describePositionChange(change, {
              nameOf,
              penaltyReasons: input.penaltyReasonsByMonth.get(month) ?? [],
              month,
              lastPosition: lastPositionByMonth.get(month) ?? 0,
              maxPositionsUp: range,
              ...(log
                ? {
                    logged: monthPeriodLines({
                      month,
                      startPhotoAt: log.startPhotos.get(month) ?? null,
                      changes: log.changes,
                      saves: log.saves,
                    }),
                  }
                : {}),
            })
          : null,
    })
  }
  return result
}
