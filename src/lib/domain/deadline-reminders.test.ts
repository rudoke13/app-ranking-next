import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { REMINDER_DAYS, reminderText, reminderWindowOpen } from "./deadline-reminders-rule"

// Lembrete do prazo (spec 2026-12-04-blocos-6-7, 6.9): 3 dias antes do prazo dos
// jogos, os dois jogadores de cada jogo sem resultado recebem um aviso, uma vez
// por jogo.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
// 01/03/2027 23:59 em Brasília = 02/03 02:59 UTC.
const deadline = new Date(Date.UTC(2027, 2, 2, 2, 59))
const minus = (ms: number) => new Date(deadline.getTime() - ms)
const DAY = 86_400_000

test("janela: dos 3 dias antes até o prazo", () => {
  assert.equal(REMINDER_DAYS, 3)
  assert.equal(reminderWindowOpen(deadline, minus(3 * DAY)), true)
  assert.equal(reminderWindowOpen(deadline, minus(DAY)), true)
  assert.equal(reminderWindowOpen(deadline, minus(3 * DAY + 60_000)), false)
  assert.equal(reminderWindowOpen(deadline, deadline), false)
  assert.equal(reminderWindowOpen(deadline, new Date(deadline.getTime() + 60_000)), false)
})

test("texto com o adversário e o prazo no horário de Brasília", () => {
  assert.equal(
    reminderText("Fulano", deadline),
    "Seu jogo contra Fulano ainda está sem resultado. O prazo da rodada termina em 01/03 às 23:59."
  )
})

test("envio: só rodada aberta, jogo sem resultado criado antes da janela, reservado antes de avisar (forma)", () => {
  const code = read("./deadline-reminders.ts")
  assert.match(code, /status: "open"/)
  assert.match(code, /status: \{ in: \["scheduled", "accepted"\] \}/)
  assert.match(code, /created_at: \{ lte: /)
  assert.match(code, /deadline_reminder_sent_at: null/)
  const claim = code.indexOf("updateMany(")
  const notify = code.indexOf("createNotification(")
  assert.ok(claim > 0 && notify > claim, "reserva o jogo (updateMany) antes de criar os avisos")
  assert.match(code, /type: "match_deadline_reminder"/)
})

test("relógio: o lembrete roda junto com a abertura das rodadas (forma)", () => {
  const clock = read("./round-auto-open.ts")
  assert.match(clock, /sendDeadlineReminders\(now\)/)
  const types = read("./notifications.ts")
  assert.match(types, /\| "match_deadline_reminder"/)
  const bell = read("../../components/app/NotificationBell.tsx")
  assert.match(bell, /item\.type === "match_deadline_reminder"/)
})
