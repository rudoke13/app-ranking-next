import assert from "node:assert/strict"
import { test } from "node:test"

import { appWallTime } from "@/lib/app-month"
import type { AdminRoundItem } from "@/lib/domain/admin-rounds-list"
import type { RoundDates } from "@/lib/domain/round-schedule"

import {
  buildProgramRows,
  datesToInputs,
  editPreview,
  fromDateInput,
  lateHint,
  lateSuggestion,
  periodText,
  roundSummary,
  takenMonths,
  toDateInput,
} from "./admin-rounds-view"

// Spec 2026-12-04-rodadas-independentes-design.md, tela Admin → Rodadas:
// "Programar rodadas" (R13) e "Editar datas" com "Empurrar também" (R6, R12).
// Datas no horário de Brasília.

const at = (year: number, month: number, day: number, hour: number, minute: number) =>
  appWallTime(year, month, day, hour, minute)

const iso = (dates: RoundDates) => ({
  opensAt: dates.opensAt.toISOString(),
  blueOpensAt: dates.blueOpensAt.toISOString(),
  blueClosesAt: dates.blueClosesAt.toISOString(),
  freeOpensAt: dates.freeOpensAt.toISOString(),
  freeClosesAt: dates.freeClosesAt.toISOString(),
  closesAt: dates.closesAt.toISOString(),
})

// Rodada "do dia 28 ao dia 28": abre 28 do mês anterior, azul no dia 1, livres
// do dia 2 ao 27, encerra no dia 28.
const monthDates = (year: number, month: number): RoundDates => ({
  opensAt: at(year, month - 1, 28, 7, 0),
  blueOpensAt: at(year, month, 1, 7, 0),
  blueClosesAt: at(year, month, 1, 23, 59),
  freeOpensAt: at(year, month, 2, 7, 0),
  freeClosesAt: at(year, month, 27, 23, 59),
  closesAt: at(year, month, 28, 23, 59),
})

const item = (
  id: number,
  rankingId: number,
  referenceMonth: string,
  status: "draft" | "open" | "closed",
  number: number,
  dates: RoundDates
): AdminRoundItem => ({
  id,
  title: `Rodada ${referenceMonth}`,
  status,
  referenceMonth,
  referenceLabel: referenceMonth,
  ranking: { id: rankingId, name: `Categoria ${rankingId}` },
  openChallengesAt: dates.freeOpensAt.toISOString(),
  matchesDeadline: dates.closesAt.toISOString(),
  number,
  label: `${number}ª`,
  shortLabel: `${number}ª`,
  state: status === "draft" ? "programada" : status === "open" ? "aberta" : "fechada",
  waiting: false,
  late: false,
  dates: iso(dates),
  closedAt: null,
})

test("campo de data: ida e volta no horário de Brasília", () => {
  assert.equal(fromDateInput("2027-01-28T07:00")?.getTime(), at(2027, 1, 28, 7, 0).getTime())
  assert.equal(toDateInput(at(2027, 1, 28, 7, 0)), "2027-01-28T07:00")
  assert.equal(toDateInput(at(2027, 2, 28, 23, 59)), "2027-02-28T23:59")
  assert.equal(fromDateInput(""), null)
  assert.equal(fromDateInput("28/01/2027"), null)
})

test("resumo da rodada numa linha", () => {
  assert.equal(
    roundSummary(monthDates(2027, 2)),
    "abre 28/01 07:00 · azul 01/02 07:00–23:59 · livres 02/02 07:00–27/02 23:59 · encerra 28/02 23:59"
  )
  // Ponto azul em dois dias mostra as duas datas.
  assert.equal(
    roundSummary({ ...monthDates(2027, 2), blueClosesAt: at(2027, 2, 2, 6, 0), freeOpensAt: at(2027, 2, 2, 7, 0) }),
    "abre 28/01 07:00 · azul 01/02 07:00–02/02 06:00 · livres 02/02 07:00–27/02 23:59 · encerra 28/02 23:59"
  )
})

test("programar: copia a rodada anterior mês a mês, numerando no ano", () => {
  const novembro = item(1, 7, "2026-11", "closed", 10, monthDates(2026, 11))
  const rows = buildProgramRows([novembro], [7], ["2027-03", "2027-02"])
  assert.deepEqual(
    rows.map((row) => row.title),
    ["1ª · fevereiro", "2ª · março"]
  )
  assert.deepEqual(rows[0].inputs, datesToInputs(monthDates(2027, 2)))
  assert.deepEqual(rows[1].inputs, datesToInputs(monthDates(2027, 3)))
  assert.equal(rows[0].referenceMonth, "2027-02")
})

test("programar: rodada já existente no meio vira a anterior da seguinte", () => {
  const marco = item(2, 7, "2027-03", "draft", 1, {
    ...monthDates(2027, 3),
    opensAt: at(2027, 3, 1, 7, 0),
  })
  const rows = buildProgramRows([marco], [7], ["2027-04"])
  assert.equal(rows[0].title, "2ª · abril")
  assert.equal(rows[0].inputs.opensAt, "2027-04-01T07:00")
})

test("programar: encerramento no dia 31 não passa para o mês seguinte nem encolhe mês a mês", () => {
  const janeiro = item(1, 7, "2027-01", "closed", 1, {
    opensAt: at(2027, 1, 1, 7, 0),
    blueOpensAt: at(2027, 1, 4, 7, 0),
    blueClosesAt: at(2027, 1, 4, 23, 59),
    freeOpensAt: at(2027, 1, 5, 7, 0),
    freeClosesAt: at(2027, 1, 30, 23, 59),
    closesAt: at(2027, 1, 31, 23, 59),
  })
  const rows = buildProgramRows([janeiro], [7], ["2027-02", "2027-03", "2027-04"])
  assert.deepEqual(
    rows.map((row) => row.inputs.closesAt),
    ["2027-02-28T23:59", "2027-03-31T23:59", "2027-04-30T23:59"]
  )
  assert.deepEqual(
    rows.map((row) => row.inputs.freeClosesAt),
    ["2027-02-28T23:59", "2027-03-30T23:59", "2027-04-30T23:59"]
  )
})

test("programar: sem rodada anterior usa a sugestão padrão", () => {
  const rows = buildProgramRows([], [7], ["2027-02"])
  assert.equal(rows[0].title, "1ª · fevereiro")
  // 01/02/2027 é segunda: azul no 1º dia útil, livres no 2º.
  assert.equal(rows[0].inputs.blueOpensAt, "2027-02-01T07:00")
  assert.equal(rows[0].inputs.freeOpensAt, "2027-02-02T07:00")
})

test("programar: meses que a categoria já tem ficam de fora", () => {
  const items = [
    item(1, 7, "2027-02", "draft", 1, monthDates(2027, 2)),
    item(2, 8, "2027-03", "draft", 1, monthDates(2027, 3)),
    item(3, 7, "2026-02", "closed", 1, monthDates(2026, 2)),
  ]
  assert.deepEqual([...takenMonths(items, [7], "2027")], ["2027-02"])
  assert.deepEqual([...takenMonths(items, [7, 8], "2027")].sort(), ["2027-02", "2027-03"])
})

test("editar datas: estender e empurrar as seguintes", () => {
  const items = [
    item(1, 7, "2027-02", "open", 1, monthDates(2027, 2)),
    item(2, 7, "2027-03", "draft", 2, monthDates(2027, 3)),
    item(3, 7, "2027-04", "draft", 3, monthDates(2027, 4)),
    item(9, 8, "2027-03", "draft", 2, monthDates(2027, 3)),
  ]
  const inputs = datesToInputs({ ...monthDates(2027, 2), closesAt: at(2027, 3, 6, 23, 59) })
  const preview = editPreview(items, 1, inputs, true)
  assert.equal(preview.problem, null)
  assert.equal(preview.days, 6)
  assert.equal(preview.cascadeLabel, "Empurrar também a 2ª até a 3ª em +6 dias")
  assert.deepEqual(preview.followers, [
    "2ª · março: abre 06/03 às 07:00 → encerra 03/04",
    "3ª · abril: abre 03/04 às 07:00 → encerra 04/05",
  ])
})

test("editar datas: sem empurrar, a ordem quebrada aparece antes de salvar", () => {
  const items = [
    item(1, 7, "2027-02", "draft", 1, monthDates(2027, 2)),
    item(2, 7, "2027-03", "draft", 2, monthDates(2027, 3)),
  ]
  const plus = (value: Date, days: number) => new Date(value.getTime() + days * 86_400_000)
  const feb = monthDates(2027, 2)
  const moved = datesToInputs({
    opensAt: plus(feb.opensAt, 40),
    blueOpensAt: plus(feb.blueOpensAt, 40),
    blueClosesAt: plus(feb.blueClosesAt, 40),
    freeOpensAt: plus(feb.freeOpensAt, 40),
    freeClosesAt: plus(feb.freeClosesAt, 40),
    closesAt: plus(feb.closesAt, 40),
  })
  assert.equal(editPreview(items, 1, moved, false).problem, "A rodada não pode abrir antes da anterior.")
  const pushed = editPreview(items, 1, moved, true)
  assert.equal(pushed.problem, null)
  assert.equal(pushed.cascadeLabel, "Empurrar também a 2ª em +40 dias")
  // Trazer para antes fala em antecipar.
  const back = datesToInputs({ ...feb, freeClosesAt: at(2027, 2, 20, 23, 59), closesAt: at(2027, 2, 21, 23, 59) })
  assert.equal(editPreview(items, 1, back, true).cascadeLabel, "Antecipar também a 2ª em 7 dias")
  // Campo vazio.
  assert.equal(editPreview(items, 1, { ...moved, closesAt: "" }, false).problem, "Preencha todas as datas.")
})

test("período de cada rodada nas listas", () => {
  const nov = { ...monthDates(2026, 11), opensAt: at(2026, 11, 2, 7, 0), closesAt: at(2026, 11, 30, 23, 59) }
  assert.equal(periodText(item(1, 7, "2026-11", "open", 10, nov)), "02/11 → 30/11")
  assert.equal(periodText(item(2, 7, "2027-02", "draft", 1, monthDates(2027, 2))), "abre 28/01 07:00 → 28/02")
  const fechada = { ...item(3, 7, "2026-10", "closed", 9, monthDates(2026, 10)), closedAt: at(2026, 11, 1, 10, 0).toISOString() }
  assert.equal(periodText(fechada), "fechada em 01/11")
  assert.equal(periodText(item(4, 7, "2026-09", "closed", 8, monthDates(2026, 9))), "fechada (encerrava 28/09)")
})

test("atrasada: sugere empurrar as datas pelo atraso (R5)", () => {
  const feb = item(1, 7, "2027-02", "draft", 1, monthDates(2027, 2))
  // Ponto azul era 01/02 07:00; agora é 03/02 12:00: empurra 3 dias.
  const suggestion = lateSuggestion(feb, at(2027, 2, 3, 12, 0))
  assert.equal(suggestion.days, 3)
  assert.equal(suggestion.inputs.blueOpensAt, "2027-02-04T07:00")
  assert.equal(suggestion.inputs.opensAt, "2027-01-31T07:00")
  assert.equal(suggestion.inputs.closesAt, "2027-03-03T23:59")
  // Sem atraso, nada muda.
  assert.equal(lateSuggestion(feb, at(2027, 1, 20, 12, 0)).days, 0)
})

test("aviso da rodada atrasada no formulário: 1 dia / N dias", () => {
  assert.equal(
    lateHint(1),
    "O ponto azul já passou: as datas abaixo vêm empurradas 1 dia. Confira e salve; a rodada abre se a data de abrir já tiver chegado."
  )
  assert.equal(
    lateHint(3),
    "O ponto azul já passou: as datas abaixo vêm empurradas 3 dias. Confira e salve; a rodada abre se a data de abrir já tiver chegado."
  )
})
