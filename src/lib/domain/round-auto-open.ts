import { sendDeadlineReminders } from "@/lib/domain/deadline-reminders"
import { openDueRounds } from "@/lib/domain/round-lifecycle"

// Spec 2026-12-04-rodadas-independentes-design.md (R5): a rodada programada abre
// sozinha na data. Um relógio no servidor confere a cada minuto, e as telas que
// leem a rodada conferem antes (no máximo uma vez a cada 30 s por processo).
// A abertura em si tem trava por categoria (round-lifecycle.ts).

const CHECK_INTERVAL_MS = 30_000
const TIMER_INTERVAL_MS = 60_000

let lastRunAt: number | null = null
let running: Promise<void> | null = null
let timer: ReturnType<typeof setInterval> | null = null

export function shouldRunAutoOpen(lastRun: number | null, now: number, intervalMs: number): boolean {
  return lastRun === null || now - lastRun >= intervalMs
}

export async function ensureRoundsOpened(now: Date = new Date()): Promise<void> {
  if (running) return running
  if (!shouldRunAutoOpen(lastRunAt, now.getTime(), CHECK_INTERVAL_MS)) return
  lastRunAt = now.getTime()
  running = openDueRounds(now)
    .then(() => undefined)
    .catch((error) => {
      // Falha ao abrir não derruba a tela: tenta de novo na próxima conferência.
      console.error("[rodadas] abrir rodadas na data falhou", error)
    })
    // Lembrete do prazo (6.9): 3 dias antes do prazo dos jogos.
    .then(() => sendDeadlineReminders(now))
    .then(() => undefined)
    .catch((error) => {
      console.error("[rodadas] lembrete do prazo falhou", error)
    })
    .finally(() => {
      running = null
    })
  return running
}

export function startRoundAutoOpen(): void {
  // No "next build" o servidor não está no ar: nada de relógio.
  if (process.env.NEXT_PHASE === "phase-production-build") return
  if (timer) return
  timer = setInterval(() => {
    void ensureRoundsOpened()
  }, TIMER_INTERVAL_MS)
  timer.unref?.()
  void ensureRoundsOpened()
}
