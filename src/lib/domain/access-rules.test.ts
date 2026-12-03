import assert from "node:assert/strict"
import { test } from "node:test"

import { accessApplies, accessBlockReason, accessChangeBlockReason, grantsAccessOnJoin } from "./access-rules"

const now = new Date("2027-02-10T12:00:00Z")

// R10 (02/12/2026): quem sai do ranking e volta só tem acesso de novo depois
// de 6 meses sem jogar, contados do último jogo naquele ranking.
test("acesso: quem nunca jogou no ranking pode ter acesso", () => {
  assert.equal(accessBlockReason({ lastGameAt: null, now }), null)
})

test("acesso: jogou há menos de 6 meses, recusa e diz a partir de quando", () => {
  const reason = accessBlockReason({ lastGameAt: new Date("2026-09-15T12:00:00Z"), now })
  assert.match(reason ?? "", /15\/09\/2026/)
  assert.match(reason ?? "", /15\/03\/2027/)
})

test("acesso: com 6 meses completos sem jogar, libera", () => {
  assert.equal(accessBlockReason({ lastGameAt: new Date("2026-08-10T12:00:00Z"), now }), null)
})

test("acesso automático ao entrar: só em categoria com regra de acesso e sem jogo nos 6 meses", () => {
  assert.equal(grantsAccessOnJoin({ accessThreshold: 30, lastGameAt: null, now }), true)
  assert.equal(grantsAccessOnJoin({ accessThreshold: null, lastGameAt: null, now }), false)
  assert.equal(
    grantsAccessOnJoin({ accessThreshold: 30, lastGameAt: new Date("2026-12-01T12:00:00Z"), now }),
    false
  )
})

test("acesso: a trava dos 6 meses só vale quando o acesso é ligado agora", () => {
  const lastGameAt = new Date("2027-01-20T12:00:00Z")
  // Já estava ligado (ex.: W.O. automático no Salvar): salvar o jogador não recusa.
  assert.equal(accessChangeBlockReason({ current: true, requested: true, lastGameAt, now }), null)
  // Desligar ou não mexer nunca recusa.
  assert.equal(accessChangeBlockReason({ current: true, requested: false, lastGameAt, now }), null)
  assert.equal(accessChangeBlockReason({ current: false, requested: undefined, lastGameAt, now }), null)
  // Ligar agora, com jogo nos últimos 6 meses: recusa.
  assert.match(
    accessChangeBlockReason({ current: false, requested: true, lastGameAt, now }) ?? "",
    /últimos 6 meses/
  )
})

test("acesso marcado em categoria sem regra de acesso (Feminino B) não vale: joga como os outros", () => {
  assert.equal(accessApplies({ isAccessChallenge: true, accessThreshold: 30 }), true)
  assert.equal(accessApplies({ isAccessChallenge: true, accessThreshold: null }), false)
  assert.equal(accessApplies({ isAccessChallenge: false, accessThreshold: 30 }), false)
})
