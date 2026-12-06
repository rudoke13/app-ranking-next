import { db } from "@/lib/db"
import { reminderText, reminderWindowStart, REMINDER_DAYS } from "@/lib/domain/deadline-reminders-rule"
import { createNotification } from "@/lib/domain/notifications"
import { playerFullName } from "@/lib/ui/position-change-text"

// Lembrete do prazo (spec 2026-12-04-blocos-6-7, 6.9). Roda no mesmo relógio
// que abre as rodadas (round-auto-open.ts). Cada jogo é avisado uma vez só: o
// jogo é reservado (deadline_reminder_sent_at) antes de criar os avisos, então
// dois relógios ao mesmo tempo não avisam em dobro.
// Jogo criado já dentro da janela (menos de 3 dias antes do prazo) não recebe
// lembrete: o jogador acabou de marcar o jogo.

const DAY_MS = 86_400_000
const userSelect = { first_name: true, last_name: true, nickname: true } as const

export async function sendDeadlineReminders(now: Date = new Date()): Promise<number> {
  const rounds = await db.rounds.findMany({
    where: {
      status: "open",
      matches_deadline: { gt: now, lte: new Date(now.getTime() + REMINDER_DAYS * DAY_MS) },
    },
    select: { id: true, ranking_id: true, matches_deadline: true },
  })

  let sent = 0
  for (const round of rounds) {
    const deadline = round.matches_deadline
    const challenges = await db.challenges.findMany({
      where: {
        round_id: round.id,
        status: { in: ["scheduled", "accepted"] },
        deadline_reminder_sent_at: null,
        created_at: { lte: reminderWindowStart(deadline) },
      },
      select: {
        id: true,
        challenger_id: true,
        challenged_id: true,
        users_challenges_challenger_idTousers: { select: userSelect },
        users_challenges_challenged_idTousers: { select: userSelect },
      },
    })

    for (const challenge of challenges) {
      const claim = await db.challenges.updateMany({
        where: { id: challenge.id, deadline_reminder_sent_at: null },
        data: { deadline_reminder_sent_at: now },
      })
      if (claim.count === 0) continue

      const challengerName = playerFullName(challenge.users_challenges_challenger_idTousers, challenge.challenger_id)
      const challengedName = playerFullName(challenge.users_challenges_challenged_idTousers, challenge.challenged_id)
      const data = { challengeId: challenge.id, rankingId: round.ranking_id, deadline: deadline.toISOString() }
      const notify = (userId: number, opponentName: string) =>
        createNotification({
          userId,
          type: "match_deadline_reminder",
          title: "Prazo do jogo",
          body: reminderText(opponentName, deadline),
          data,
        })
      await notify(challenge.challenger_id, challengedName)
      await notify(challenge.challenged_id, challengerName)
      sent += 1
    }
  }
  return sent
}
