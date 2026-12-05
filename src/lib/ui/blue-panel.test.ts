import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { bluePanelReason, bluePanelTotals, bluePanelVisible } from "./blue-panel"

// Painel de ponto azul (spec 2026-12-04-blocos-6-7, 6.7): só quem tem ou vai ter,
// a razão na regra do regulamento e o total de ativos sem contar duas vezes.
const base = {
  position: 4,
  month: "2026-11",
  shouldBeBluePoint: false,
  currentBluePoint: false,
  currentByRule: false,
  locked: false,
  recentChallengeMonths: [] as string[],
  recentChallengeCount: 0,
  lastUnusedBluePointMonth: null as string | null,
}

test("vai ter pela regra: desafiado nas rodadas seguidas", () => {
  assert.equal(
    bluePanelReason({ ...base, shouldBeBluePoint: true, recentChallengeMonths: ["2026-11", "2026-10"], recentChallengeCount: 2 }, 2),
    "desafiado em out e nov"
  )
})

test("vai ter pela regra: sem adversário na rodada", () => {
  assert.equal(bluePanelReason({ ...base, shouldBeBluePoint: true, locked: true }, 2), "sem adversário em nov")
})

test("tem agora sem a regra dar: dado pela administração", () => {
  assert.equal(bluePanelReason({ ...base, currentBluePoint: true, currentByRule: false }, 2), "dado pela administração")
})

test("tem agora pela regra e não fica na próxima", () => {
  assert.equal(
    bluePanelReason({ ...base, currentBluePoint: true, currentByRule: true, lastUnusedBluePointMonth: "2027-02" }, 2),
    "tinha em fev e não usou: a contagem recomeça"
  )
  assert.equal(bluePanelReason({ ...base, currentBluePoint: true, currentByRule: true }, 2), "tem nesta rodada; não fica na próxima")
})

test("sem ponto azul: quanto falta, ou a contagem recomeçada", () => {
  assert.equal(
    bluePanelReason({ ...base, recentChallengeMonths: ["2026-11"], recentChallengeCount: 1 }, 2),
    "desafiado em nov (1 de 2)"
  )
  assert.equal(
    bluePanelReason({ ...base, lastUnusedBluePointMonth: "2027-02" }, 2),
    "tinha em fev e não usou: a contagem recomeça"
  )
  assert.equal(bluePanelReason(base, 2), "sem desafio recebido")
  assert.equal(
    bluePanelReason({ ...base, position: 1, recentChallengeMonths: ["2026-10", "2026-11"], recentChallengeCount: 2 }, 2),
    "o 1º não tem ponto azul"
  )
})

test("totais: quem está em 2 categorias conta 1; licença fica fora dos ativos", () => {
  assert.deepEqual(
    bluePanelTotals([
      { players: [{ userId: 1, isSuspended: false }, { userId: 2, isSuspended: false }, { userId: 3, isSuspended: true }] },
      { players: [{ userId: 1, isSuspended: false }, { userId: 4, isSuspended: true }, { userId: 2, isSuspended: true }] },
    ]),
    { active: 2, suspended: 2 }
  )
})

test("visíveis: só quem tem ou vai ter; Mostrar todos traz todos", () => {
  const players = [
    { id: 1, shouldBeBluePoint: true, currentBluePoint: false },
    { id: 2, shouldBeBluePoint: false, currentBluePoint: true },
    { id: 3, shouldBeBluePoint: false, currentBluePoint: false },
  ]
  assert.deepEqual(bluePanelVisible(players, false).map((item) => item.id), [1, 2])
  assert.deepEqual(bluePanelVisible(players, true).map((item) => item.id), [1, 2, 3])
})

test("rota só com categorias ativas e a regra da rodada atual; tela enxuta (forma)", () => {
  const route = readFileSync(new URL("../../app/api/admin/blue-point-history/route.ts", import.meta.url), "utf8")
  assert.match(route, /is_active: true/)
  assert.match(route, /currentByRule/)
  const page = readFileSync(new URL("../../components/admin/BluePointHistoryPage.tsx", import.meta.url), "utf8")
  for (const text of ["Mostrando: com ponto azul (", "Mostrar todos", "de licença fora da conta", "bluePanelReason(", "pageOf("]) {
    assert.ok(page.includes(text), `falta "${text}"`)
  }
  for (const gone of ["nao", "Beneficio", "Mes de referencia", "adversario", "Vao ", "Lider", "Conferencia"]) {
    assert.equal(page.includes(gone), false, `ainda tem "${gone}"`)
  }
})
