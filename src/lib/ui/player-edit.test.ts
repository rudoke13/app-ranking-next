import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { playerEditChanges } from "./player-edit"

// Pedido do usuário (06/12/2026): editar um jogador no Ranking só mexe no ponto
// azul se o admin mudar esse campo. Depois do prazo do ponto azul, o Ranking
// mostra "não" para quem não usou (mas a marcação continua); salvar outra coisa
// mandava "não" e apagava o ponto azul e o registro da rodada.
const shown = { isBluePoint: false, isSuspended: false, isAccessChallenge: false }

test("editar sem mexer no ponto azul não manda o ponto azul", () => {
  const changes = playerEditChanges(shown, { ...shown, isAccessChallenge: true })
  assert.equal("is_blue_point" in changes, false)
  assert.equal(changes.is_access_challenge, true)
  assert.equal(changes.is_suspended, false)
})

test("mudar o ponto azul manda o valor novo", () => {
  assert.equal(playerEditChanges(shown, { ...shown, isBluePoint: true }).is_blue_point, true)
  const blue = { ...shown, isBluePoint: true }
  assert.equal(playerEditChanges(blue, { ...blue, isBluePoint: false }).is_blue_point, false)
})

test("Ranking usa a mudança do formulário contra o que abriu (forma)", () => {
  const list = readFileSync(new URL("../../components/ranking/RankingList.tsx", import.meta.url), "utf8")
  assert.match(list, /\.\.\.playerEditChanges\(\s*\{\s*isBluePoint: Boolean\(editingPlayer\.isBluePoint\),/)
  assert.doesNotMatch(list, /is_blue_point: editForm\.isBluePoint/)
})
