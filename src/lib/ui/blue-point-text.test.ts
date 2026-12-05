import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { previousBlueMonths } from "../domain/blue-point-situation"
import { bluePointRoundLine, bluePointSituationText, blueUseState, type BlueSituation } from "./blue-point-text"

const base: BlueSituation = {
  hasBlue: false,
  position: 16,
  scope: "next_round",
  reason: null,
  consecutiveMonths: [],
  streakCount: 0,
  lastUnusedMonth: null,
  decidingMonth: null,
  nextMonth: null,
  blueWindow: null,
}
const now = new Date("2026-12-05T12:00:00Z")

test("frase do ponto azul: tem na próxima rodada", () => {
  assert.equal(
    bluePointSituationText(
      { ...base, hasBlue: true, scope: "next_round", reason: "consecutive_challenges", consecutiveMonths: ["2026-10", "2026-11"] },
      now
    ),
    "Ponto azul na próxima rodada: sim. Você foi desafiado em outubro e novembro (2 rodadas seguidas)."
  )
  assert.equal(
    bluePointSituationText({ ...base, hasBlue: true, scope: "next_round", reason: "no_reachable_opponent", decidingMonth: "2026-11" }, now),
    "Ponto azul na próxima rodada: sim. Na rodada de novembro você não tinha nenhum adversário possível."
  )
  assert.equal(
    bluePointSituationText({ ...base, hasBlue: true, scope: "next_round", reason: "manual" }, now),
    "Ponto azul na próxima rodada: sim, dado pela administração."
  )
})

test("frase do ponto azul: tem nesta rodada, com a janela no horário do app", () => {
  assert.equal(
    bluePointSituationText(
      { ...base, hasBlue: true, scope: "this_round", blueWindow: { start: "2027-02-03T10:00:00Z", end: "2027-02-04T02:59:00Z" } },
      new Date("2027-02-01T12:00:00Z")
    ),
    "Ponto azul nesta rodada: sim. Use na janela do ponto azul: 03/02, das 07:00 às 23:59."
  )
})

test("frase do ponto azul: não tem", () => {
  assert.equal(bluePointSituationText({ ...base, position: 1 }, now), "Ponto azul: não. O 1º colocado não ganha ponto azul.")
  assert.equal(
    bluePointSituationText({ ...base, lastUnusedMonth: "2026-11", decidingMonth: "2026-11" }, now),
    "Ponto azul: não. Você tinha o ponto azul em novembro e não usou, então a contagem recomeçou."
  )
  assert.equal(
    bluePointSituationText({ ...base, streakCount: 1, consecutiveMonths: ["2026-11"], nextMonth: "2027-02" }, now),
    "Ponto azul: não. Você foi desafiado em novembro (1 de 2). Se for desafiado de novo em fevereiro, ganha o ponto azul na rodada seguinte."
  )
  assert.equal(bluePointSituationText(base, now), "Ponto azul: não.")
})

test("linha da rodada: por que tinha o ponto azul e se usou", () => {
  assert.equal(
    bluePointRoundLine({ reason: "consecutive_challenges", previousMonths: ["2026-10", "2026-11"], used: true }),
    "Tinha o ponto azul: desafiado em outubro e novembro · usou"
  )
  assert.equal(
    bluePointRoundLine({ reason: "no_reachable_opponent", previousMonths: ["2026-11"], used: false }),
    "Tinha o ponto azul: sem adversário possível em novembro · não usou"
  )
  assert.equal(
    bluePointRoundLine({ reason: "manual", previousMonths: [], used: false }),
    "Tinha o ponto azul: dado pela administração · não usou"
  )
})

test("rodada em andamento: não diz 'não usou' antes de a janela terminar", () => {
  const end = new Date("2027-02-03T23:59:00-03:00")
  assert.equal(blueUseState(false, end, new Date("2027-02-03T10:00:00-03:00")), null)
  assert.equal(blueUseState(false, end, new Date("2027-02-04T00:00:00-03:00")), false)
  assert.equal(blueUseState(true, end, new Date("2027-02-03T10:00:00-03:00")), true)
  assert.equal(blueUseState(false, null, new Date("2027-02-03T10:00:00-03:00")), false)
  assert.equal(
    bluePointRoundLine({ reason: "no_reachable_opponent", previousMonths: ["2026-11"], used: null }),
    "Tinha o ponto azul: sem adversário possível em novembro"
  )
  assert.equal(bluePointRoundLine({ reason: "manual", previousMonths: [], used: null }), "Tinha o ponto azul: dado pela administração")
  const loader = readFileSync(path.join(process.cwd(), "src/lib/domain/player-history-loader.ts"), "utf8")
  assert.match(loader, /used: blueUseState\(usedBlue\(month\), blueWindows\.get\(month\)\?\.blueEnd \?\? null, input\.now\)/)
})

test("rodadas que deram o ponto azul de uma rodada", () => {
  const roundMonths = ["2026-09", "2026-10", "2026-11", "2027-02", "2027-03"]
  const challengedMonths = new Set(["2026-10", "2026-11"])
  assert.deepEqual(
    previousBlueMonths({ reason: "consecutive_challenges", month: "2027-02", roundMonths, challengedMonths, threshold: 2 }),
    ["2026-10", "2026-11"]
  )
  assert.deepEqual(
    previousBlueMonths({ reason: "no_reachable_opponent", month: "2027-02", roundMonths, challengedMonths, threshold: 2 }),
    ["2026-11"]
  )
  assert.deepEqual(
    previousBlueMonths({ reason: "manual", month: "2027-02", roundMonths, challengedMonths, threshold: 2 }),
    []
  )
})

test("histórico usa o registro e a frase (forma)", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8")
  const loader = read("src/lib/domain/player-history-loader.ts")
  assert.match(loader, /blueText: /)
  assert.match(loader, /blueLine/)
  assert.match(loader, /loadBlueSituation\(/)
  assert.doesNotMatch(loader, /item\.month === openMonth && membership\.is_blue_point/)
  const situation = read("src/lib/domain/blue-point-situation.ts")
  assert.match(situation, /decidingMonth: null/)
  const screen = read("src/components/history/PlayerHistory.tsx")
  assert.match(screen, /blueText/)
  assert.match(screen, /blueLine/)
  assert.doesNotMatch(screen, /Ponto azul: \$\{/)
})
