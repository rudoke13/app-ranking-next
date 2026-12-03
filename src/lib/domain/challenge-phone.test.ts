import assert from "node:assert/strict"
import { test } from "node:test"

import { canSeeParticipantPhone } from "./challenge-phone"

const challenge = { challengerId: 1, challengedId: 2 }

test("staff vê os dois telefones", () => {
  for (const participantId of [1, 2]) {
    assert.equal(
      canSeeParticipantPhone({ viewerId: 99, isStaff: true, participantId, ...challenge }),
      true
    )
  }
})

test("desafiante vê o do desafiado e não o próprio", () => {
  assert.equal(
    canSeeParticipantPhone({ viewerId: 1, isStaff: false, participantId: 2, ...challenge }),
    true
  )
  assert.equal(
    canSeeParticipantPhone({ viewerId: 1, isStaff: false, participantId: 1, ...challenge }),
    false
  )
})

test("desafiado vê o do desafiante", () => {
  assert.equal(
    canSeeParticipantPhone({ viewerId: 2, isStaff: false, participantId: 1, ...challenge }),
    true
  )
})

test("terceiro não vê nenhum", () => {
  for (const participantId of [1, 2]) {
    assert.equal(
      canSeeParticipantPhone({ viewerId: 3, isStaff: false, participantId, ...challenge }),
      false
    )
  }
})
