import { formatRoundMoment } from "@/lib/domain/round-schedule"

// Lembrete do prazo (spec 2026-12-04-blocos-6-7, 6.9): 3 dias antes do prazo
// dos jogos da rodada, os dois jogadores de cada jogo sem resultado recebem um
// aviso no sino. Regras puras (sem banco), usadas por deadline-reminders.ts.

export const REMINDER_DAYS = 3
const DAY_MS = 86_400_000

export const reminderWindowStart = (deadline: Date) => new Date(deadline.getTime() - REMINDER_DAYS * DAY_MS)

// Do início da janela (3 dias antes) até o prazo, sem incluir o próprio prazo.
export function reminderWindowOpen(deadline: Date, now: Date): boolean {
  return reminderWindowStart(deadline).getTime() <= now.getTime() && now.getTime() < deadline.getTime()
}

export function reminderText(opponentName: string, deadline: Date): string {
  return `Seu jogo contra ${opponentName} ainda está sem resultado. O prazo da rodada termina em ${formatRoundMoment(deadline)}.`
}
