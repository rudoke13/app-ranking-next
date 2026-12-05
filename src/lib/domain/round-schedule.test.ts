import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { appWallTime } from "@/lib/app-month"
import { closeBlockReason } from "@/lib/domain/month-flow"
import { scheduleFormDefaults } from "@/lib/domain/round-defaults"

import {
  cascadeShift,
  closeAllProblem,
  closeAllTargets,
  planSameDatesForOthers,
  manualOpenProblem,
  planEdit,
  planOpenings,
  LATE_GRACE_MS,
  programProblems,
  roundDatesProblem,
  roundLabel,
  roundNumber,
  roundShortLabel,
  shiftMonth,
  shiftRoundDates,
  suggestRoundDates,
  type RoundDates,
  type ScheduleRound,
} from "./round-schedule"

// Spec 2026-12-04-rodadas-independentes-design.md (R4, R5, R7, R11, R12, R13).

const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  appWallTime(year, month, day, hour, minute)

// Rodada de fevereiro/2027 do exemplo do usuário: de 28/01 a 28/02.
const feb: RoundDates = {
  opensAt: at(2027, 1, 28, 7, 0),
  blueOpensAt: at(2027, 2, 1, 7, 0),
  blueClosesAt: at(2027, 2, 1, 23, 59),
  freeOpensAt: at(2027, 2, 2, 7, 0),
  freeClosesAt: at(2027, 2, 27, 23, 59),
  closesAt: at(2027, 2, 28, 23, 59),
}

const round = (
  id: number,
  rankingId: number,
  referenceMonth: string,
  status: ScheduleRound["status"],
  dates: RoundDates = feb
): ScheduleRound => ({ id, rankingId, referenceMonth, status, dates })

test("número da rodada: ordem do mês no ano da categoria", () => {
  const months = ["2026-11", "2027-02", "2027-03", "2027-05"]
  assert.equal(roundNumber(months, "2027-05"), 3)
  assert.equal(roundNumber(months, "2027-02"), 1)
  assert.equal(roundNumber(months, "2026-11"), 1)
  // Mês fora da lista conta pela posição que teria.
  assert.equal(roundNumber(months, "2027-04"), 3)
  // Mês repetido na lista não conta duas vezes.
  assert.equal(roundNumber(["2027-02", "2027-02", "2027-03"], "2027-03"), 2)
})

test("nome da rodada", () => {
  assert.equal(roundLabel(1, "2027-02"), "1ª rodada de 2027 · fevereiro")
  assert.equal(roundLabel(10, "2026-11"), "10ª rodada de 2026 · novembro")
  assert.equal(roundShortLabel(10, "2026-11"), "10ª/2026 · nov")
  assert.equal(roundShortLabel(1, "2027-03"), "1ª/2027 · mar")
})

test("datas: os textos de hoje, na ordem de hoje", () => {
  assert.equal(roundDatesProblem(feb), null)
  assert.equal(
    roundDatesProblem({ ...feb, opensAt: at(2027, 2, 1, 8, 0) }),
    "A rodada deve iniciar antes do ponto azul."
  )
  assert.equal(
    roundDatesProblem({ ...feb, blueClosesAt: feb.blueOpensAt }),
    "Encerramento do ponto azul deve ser posterior."
  )
  assert.equal(
    roundDatesProblem({ ...feb, freeOpensAt: feb.blueClosesAt }),
    "Desafios livres devem iniciar após o ponto azul."
  )
  assert.equal(
    roundDatesProblem({ ...feb, freeClosesAt: feb.freeOpensAt }),
    "Encerramento dos desafios livres deve ser posterior."
  )
  assert.equal(
    roundDatesProblem({ ...feb, closesAt: at(2027, 2, 2, 7, 0), freeClosesAt: at(2027, 2, 2, 8, 0) }),
    "Encerramento da rodada deve ser posterior ao início."
  )
  assert.equal(
    roundDatesProblem({ ...feb, freeClosesAt: at(2027, 3, 1, 0, 0) }),
    "Desafios livres devem encerrar antes do fim da rodada."
  )
  // A ordem é a de hoje: a primeira regra quebrada é a que aparece.
  assert.equal(
    roundDatesProblem({ ...feb, opensAt: at(2027, 2, 1, 8, 0), blueClosesAt: feb.blueOpensAt }),
    "A rodada deve iniciar antes do ponto azul."
  )
})

test("abrir: uma por categoria; espera; atrasada", () => {
  const now = at(2027, 1, 30, 12, 0)
  const due = feb // abre 28/01, ponto azul 01/02: ainda não começou
  const late: RoundDates = { ...feb, opensAt: at(2027, 1, 20, 7, 0), blueOpensAt: at(2027, 1, 25, 7, 0) }
  const future: RoundDates = { ...feb, opensAt: at(2027, 2, 28, 7, 0) }

  const result = planOpenings(
    [
      // categoria 1: aberta + programada vencida → espera
      round(1, 1, "2026-11", "open"),
      round(2, 1, "2027-02", "draft", due),
      // categoria 2: sem aberta, vencida, ponto azul no futuro → abre
      round(3, 2, "2026-11", "closed"),
      round(4, 2, "2027-02", "draft", due),
      // categoria 3: sem aberta, vencida, ponto azul já começou → atrasada
      round(5, 3, "2027-02", "draft", late),
      // categoria 4: abertura no futuro → nada
      round(6, 4, "2027-03", "draft", future),
      // categoria 5: duas vencidas → só a de menor abertura
      round(7, 5, "2027-03", "draft", { ...due, opensAt: at(2027, 1, 29, 7, 0) }),
      round(8, 5, "2027-02", "draft", due),
    ],
    now
  )
  assert.deepEqual(result, { open: [4, 8], waiting: [2], late: [5] })
})

test("abrir: na hora exata da abertura já abre", () => {
  assert.deepEqual(planOpenings([round(1, 1, "2027-02", "draft")], feb.opensAt), {
    open: [1],
    waiting: [],
    late: [],
  })
})

test("abrir: atrasada só com o ponto azul começado há mais de 15 min (o relógio confere a cada minuto)", () => {
  // Sugestão padrão: abre na mesma hora do ponto azul.
  const same = round(1, 1, "2027-02", "draft", { ...feb, opensAt: feb.blueOpensAt })
  const after = (ms: number) => new Date(feb.blueOpensAt.getTime() + ms)
  assert.deepEqual(planOpenings([same], after(30_000)), { open: [1], waiting: [], late: [] })
  assert.deepEqual(planOpenings([same], after(LATE_GRACE_MS)), { open: [1], waiting: [], late: [] })
  assert.deepEqual(planOpenings([same], after(LATE_GRACE_MS + 1)), { open: [], waiting: [], late: [1] })
  assert.equal(LATE_GRACE_MS, 15 * 60_000)
  // "Abrir agora" segue a mesma tolerância.
  assert.equal(manualOpenProblem(same, [same], after(60_000)), null)
  assert.equal(
    manualOpenProblem(same, [same], after(LATE_GRACE_MS + 1)),
    "Ajuste as datas antes de abrir: o ponto azul começava em 01/02 às 07:00."
  )
})

test("abrir agora", () => {
  const now = at(2027, 1, 20, 12, 0)
  const target = round(2, 1, "2027-02", "draft")
  assert.equal(
    manualOpenProblem(target, [round(1, 1, "2026-11", "open"), target], now),
    "Feche a rodada aberta desta categoria antes."
  )
  // Aberta de outra categoria não importa.
  assert.equal(manualOpenProblem(target, [round(9, 2, "2026-11", "open"), target], now), null)
  assert.equal(
    manualOpenProblem(target, [target], at(2027, 2, 3, 12, 0)),
    "Ajuste as datas antes de abrir: o ponto azul começava em 01/02 às 07:00."
  )
  assert.equal(manualOpenProblem(target, [round(1, 1, "2026-11", "closed"), target], now), null)
})

test("abrir agora: não passa na frente de uma programada anterior da categoria", () => {
  const now = at(2027, 1, 20, 12, 0)
  const march = round(3, 1, "2027-03", "draft", { ...feb, opensAt: at(2027, 2, 28, 7, 0), blueOpensAt: at(2027, 3, 1, 7, 0) })
  assert.equal(
    manualOpenProblem(march, [round(2, 1, "2027-02", "draft"), march], now),
    "A rodada não pode abrir antes da anterior."
  )
})

test("empurrar", () => {
  const shifted = shiftRoundDates(feb, 6)
  const sixDays = 6 * 24 * 60 * 60 * 1000
  for (const key of Object.keys(feb) as Array<keyof RoundDates>) {
    assert.equal(shifted[key].getTime() - feb[key].getTime(), sixDays, key)
  }
  // Empurrar para trás também funciona.
  assert.equal(shiftRoundDates(feb, -2).opensAt.getTime(), feb.opensAt.getTime() - 2 * 24 * 60 * 60 * 1000)

  const rounds = [
    round(1, 1, "2026-11", "closed"),
    round(2, 1, "2027-02", "draft"),
    round(3, 1, "2027-03", "draft"),
    round(4, 1, "2027-04", "open"),
    round(5, 1, "2027-05", "draft"),
    round(6, 2, "2027-03", "draft"),
  ]
  const result = cascadeShift(rounds, 2, 6)
  assert.deepEqual(
    result.map((item) => item.id),
    [3, 5]
  )
  assert.equal(result[0].dates.opensAt.getTime(), feb.opensAt.getTime() + sixDays)
  assert.deepEqual(cascadeShift(rounds, 99, 6), [])
})

test("sugestão de datas", () => {
  const march = suggestRoundDates({ referenceMonth: "2027-02", dates: feb }, "2027-03")
  assert.equal(march.opensAt.getTime(), at(2027, 2, 28, 7, 0).getTime())
  assert.equal(march.blueOpensAt.getTime(), at(2027, 3, 1, 7, 0).getTime())
  assert.equal(march.closesAt.getTime(), at(2027, 3, 28, 23, 59).getTime())
  // Dois meses depois da anterior.
  const april = suggestRoundDates({ referenceMonth: "2027-02", dates: feb }, "2027-04")
  assert.equal(april.opensAt.getTime(), at(2027, 3, 28, 7, 0).getTime())

  const defaults = scheduleFormDefaults("2027-03")
  assert.deepEqual(suggestRoundDates(null, "2027-03"), {
    opensAt: defaults.roundOpen,
    blueOpensAt: defaults.blueOpen,
    blueClosesAt: defaults.blueClose,
    freeOpensAt: defaults.openStart,
    freeClosesAt: defaults.openEnd,
    closesAt: defaults.roundClose,
  })
})

test("um mês depois: conta no relógio de Brasília, com qualquer fuso do servidor", () => {
  // 28/02 23:59 em Brasília é 01/03 02:59 UTC: somar um mês no relógio UTC
  // daria 31/03 23:59. O certo é 28/03 23:59.
  assert.equal(shiftMonth(at(2027, 2, 28, 23, 59), 1)?.getTime(), at(2027, 3, 28, 23, 59).getTime())
  assert.equal(shiftMonth(at(2026, 12, 15, 7, 0), 1)?.getTime(), at(2027, 1, 15, 7, 0).getTime())
  assert.equal(shiftMonth(null, 1), null)
})

test("um mês depois: dia que não existe no mês de destino vira o último dia dele", () => {
  assert.equal(shiftMonth(at(2027, 1, 31, 23, 59), 1)?.getTime(), at(2027, 2, 28, 23, 59).getTime())
  assert.equal(shiftMonth(at(2027, 1, 31, 23, 59), 2)?.getTime(), at(2027, 3, 31, 23, 59).getTime())
  assert.equal(shiftMonth(at(2027, 3, 31, 7, 0), 1)?.getTime(), at(2027, 4, 30, 7, 0).getTime())
  assert.equal(shiftMonth(at(2027, 12, 31, 7, 0), 2)?.getTime(), at(2028, 2, 29, 7, 0).getTime())
})

test("fechar todas", () => {
  const ok = [
    { name: "Masculino Geral", openMonth: "2027-02", saved: true },
    { name: "Feminino A", openMonth: "2027-02", saved: true },
  ]
  assert.equal(closeAllProblem(ok), null)
  assert.equal(
    closeAllProblem([ok[0], { name: "Feminino A", openMonth: "2027-03", saved: true }]),
    "As categorias estão em rodadas de meses diferentes: Masculino Geral (fevereiro de 2027), Feminino A (março de 2027). Feche uma de cada vez."
  )
  assert.equal(
    closeAllProblem([ok[0], { name: "Feminino A", openMonth: null, saved: false }]),
    "Feminino A: não há rodada aberta nesta categoria."
  )
  assert.equal(
    closeAllProblem([ok[0], { name: "Master 45+", openMonth: "2027-02", saved: false }]),
    closeBlockReason({ rankingName: "Master 45+", saved: false, changedAfterSave: [] })
  )
})

// R13 e validações da tela (spec, "Programar rodadas"): mês único por categoria,
// as datas de hoje e uma rodada não abre antes da anterior.
const march: RoundDates = shiftRoundDates(feb, 28)

test("programar: mês repetido, datas e ordem", () => {
  const existing = [round(1, 1, "2027-02", "draft")]
  assert.deepEqual(
    programProblems(existing, [{ rankingId: 1, referenceMonth: "2027-02", dates: feb }]),
    ["Já existe a 1ª rodada de 2027 · fevereiro nesta categoria."]
  )
  assert.deepEqual(
    programProblems(existing, [
      { rankingId: 1, referenceMonth: "2027-03", dates: { ...march, opensAt: shiftRoundDates(march, 5).blueOpensAt } },
    ]),
    ["2ª rodada de 2027 · março: A rodada deve iniciar antes do ponto azul."]
  )
  assert.deepEqual(
    programProblems(existing, [{ rankingId: 1, referenceMonth: "2027-03", dates: shiftRoundDates(feb, -10) }]),
    ["2ª rodada de 2027 · março: A rodada não pode abrir antes da anterior."]
  )
  // Duas iguais no mesmo envio também.
  assert.deepEqual(
    programProblems([], [
      { rankingId: 2, referenceMonth: "2027-03", dates: march },
      { rankingId: 2, referenceMonth: "2027-03", dates: march },
    ]),
    ["Já existe a 1ª rodada de 2027 · março nesta categoria."]
  )
  // Outra categoria não conta.
  assert.deepEqual(programProblems(existing, [{ rankingId: 2, referenceMonth: "2027-02", dates: feb }]), [])
  assert.deepEqual(programProblems(existing, [{ rankingId: 1, referenceMonth: "2027-03", dates: march }]), [])
})

test("editar datas: estender e empurrar as seguintes", () => {
  const rounds = [
    round(1, 1, "2026-11", "closed", shiftRoundDates(feb, -90)),
    round(2, 1, "2027-02", "open"),
    round(3, 1, "2027-03", "draft", march),
    round(4, 1, "2027-04", "draft", shiftRoundDates(march, 31)),
  ]
  const longer = { ...feb, closesAt: shiftRoundDates(feb, 6).closesAt }
  const pushed = planEdit(rounds, 2, longer, true)
  assert.equal(pushed.problem, null)
  assert.equal(pushed.days, 6)
  assert.deepEqual(
    pushed.updates.map((item) => item.id),
    [2, 3, 4]
  )
  assert.equal(pushed.updates[1].dates.opensAt.getTime(), shiftRoundDates(march, 6).opensAt.getTime())

  const alone = planEdit(rounds, 2, longer, false)
  assert.deepEqual(
    alone.updates.map((item) => item.id),
    [2]
  )
  assert.equal(planEdit(rounds, 1, feb, false).problem, "Rodada fechada não muda.")
  assert.equal(
    planEdit(rounds, 3, { ...march, opensAt: shiftRoundDates(feb, -1).opensAt }, false).problem,
    "A rodada não pode abrir antes da anterior."
  )
  assert.equal(
    planEdit(rounds, 2, { ...feb, opensAt: feb.blueClosesAt }, false).problem,
    "A rodada deve iniciar antes do ponto azul."
  )
})

test("Fechar todas: a categoria atual e as 3 marcadas, sem repetir; Feminino B fica de fora", () => {
  const rankings = [
    { id: 1, slug: "ranking-masculino", name: "Masculino Geral" },
    { id: 2, slug: "ranking-feminino", name: "Feminino A" },
    { id: 3, slug: "ranking-master-45", name: "Master 45+" },
    { id: 4, slug: "ranking-feminino-geral-b", name: "Feminino B" },
  ]
  assert.deepEqual(closeAllTargets(rankings, 2).map((item) => item.name), ["Feminino A", "Masculino Geral", "Master 45+"])
  assert.deepEqual(closeAllTargets(rankings, 4).map((item) => item.name), ["Feminino B", "Masculino Geral", "Feminino A", "Master 45+"])
  const actions = readFileSync(new URL("./round-actions.ts", import.meta.url), "utf8")
  assert.match(actions, /closeAllTargets\(rankings, rankingId\)/)
})

test("aplicar as mesmas datas: só as programadas do mesmo mês nas outras categorias", () => {
  const categories = [
    { id: 1, name: "Masculino Geral" },
    { id: 2, name: "Feminino A" },
    { id: 3, name: "Master 45+" },
    { id: 4, name: "Feminino B" },
    { id: 5, name: "Teste" },
  ]
  const rounds = [
    { id: 61, rankingId: 1, rankingName: "Masculino Geral", month: "2027-02", status: "draft" as const },
    { id: 62, rankingId: 2, rankingName: "Feminino A", month: "2027-02", status: "draft" as const },
    { id: 63, rankingId: 3, rankingName: "Master 45+", month: "2027-02", status: "open" as const },
    { id: 64, rankingId: 4, rankingName: "Feminino B", month: "2027-02", status: "closed" as const },
    { id: 70, rankingId: 2, rankingName: "Feminino A", month: "2027-03", status: "draft" as const },
  ]
  assert.deepEqual(planSameDatesForOthers({ month: "2027-02", editedRankingId: 1, rounds, categories }), {
    targets: [{ roundId: 62, rankingId: 2 }],
    skipped: [
      { rankingName: "Master 45+", reason: "fevereiro/2027 já está aberta" },
      { rankingName: "Feminino B", reason: "fevereiro/2027 já está fechada" },
      { rankingName: "Teste", reason: "não tem a rodada de fevereiro/2027" },
    ],
  })
})
