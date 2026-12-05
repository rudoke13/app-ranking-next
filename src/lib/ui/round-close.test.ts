import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import {
  closeAllConfirm,
  closeConfirm,
  restoreConfirm,
  roundStage,
  ROUND_STAGES,
  saveConfirm,
} from "./round-close"

// Fechamento da rodada no Ranking (spec 2026-12-04-blocos-6-7, 6.1).
const label = "13ª rodada de 2026 · novembro"

test("etapa da rodada: Aberta → Prévia → Salva → Fechada", () => {
  assert.deepEqual(ROUND_STAGES.map((stage) => stage.label), ["Aberta", "Prévia", "Salva", "Fechada"])
  assert.equal(roundStage({ openRoundSelected: false, hasPreview: false, saved: true }), "fechada")
  assert.equal(roundStage({ openRoundSelected: true, hasPreview: true, saved: true }), "salva")
  assert.equal(roundStage({ openRoundSelected: true, hasPreview: true, saved: false }), "previa")
  assert.equal(roundStage({ openRoundSelected: true, hasPreview: false, saved: false }), "aberta")
})

test("Salvar: categoria, rodada e os jogos que viram W.O. automático", () => {
  const base = { roundLabel: label, categoryName: "Masculino Geral" }
  assert.deepEqual(saveConfirm({ ...base, autoWalkovers: 4 }), {
    title: "Salvar a rodada?",
    description:
      "Salvar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições passam a valer e 4 jogos sem resultado viram W.O. automático.",
  })
  assert.equal(
    saveConfirm({ ...base, autoWalkovers: 1 }).description,
    "Salvar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições passam a valer e 1 jogo sem resultado vira W.O. automático."
  )
  assert.equal(
    saveConfirm({ ...base, autoWalkovers: 0 }).description,
    "Salvar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições passam a valer."
  )
})

test("Fechar rodada: diz de qual rodada é o ponto azul marcado", () => {
  const base = { roundLabel: label, categoryName: "Masculino Geral" }
  assert.deepEqual(closeConfirm({ ...base, nextMonth: "2027-02" }), {
    title: "Fechar a rodada?",
    description:
      "Fechar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições ficam como estão e o ponto azul de fevereiro é marcado.",
  })
  assert.equal(
    closeConfirm({ ...base, nextMonth: null }).description,
    "Fechar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições ficam como estão e o ponto azul da próxima rodada é marcado."
  )
})

test("Restaurar: diz o que desfaz, sem falar em 0 W.O.", () => {
  const base = { categoryName: "Masculino Geral", month: "2026-11" }
  assert.deepEqual(restoreConfirm({ ...base, autoWalkovers: 4 }), {
    title: "Restaurar a rodada?",
    description:
      "Volta o Masculino Geral ao início de novembro: apaga o resultado salvo e desfaz os 4 W.O. automáticos (os jogos voltam a ficar sem resultado).",
  })
  assert.equal(
    restoreConfirm({ ...base, autoWalkovers: 1 }).description,
    "Volta o Masculino Geral ao início de novembro: apaga o resultado salvo e desfaz o W.O. automático (o jogo volta a ficar sem resultado)."
  )
  assert.equal(
    restoreConfirm({ ...base, autoWalkovers: 0 }).description,
    "Volta o Masculino Geral ao início de novembro: apaga o resultado salvo."
  )
})

test("Fechar todas: o mês e as categorias pelo nome", () => {
  assert.deepEqual(closeAllConfirm({ month: "2026-11", names: ["Masculino Geral", "Feminino A", "Master 45+"] }), {
    title: "Fechar todas as categorias?",
    description: "Fechar a rodada de novembro/2026 de 3 categorias: Masculino Geral, Feminino A, Master 45+?",
  })
})

test("tela do Ranking usa as etapas, as confirmações e a caixa Ações de cuidado (forma)", () => {
  const list = readFileSync(new URL("../../components/ranking/RankingList.tsx", import.meta.url), "utf8")
  for (const text of ["ROUND_STAGES", "Ações de cuidado", "restoreConfirm(", "closeAllConfirm(", "saveConfirm(", "closeConfirm(", "closeAllTargets("]) {
    assert.ok(list.includes(text), `falta "${text}"`)
  }
  for (const gone of ["Fechar todas as categorias (usar com cuidado)", "rolloverAll", "Os W.O. automáticos continuam gravados"]) {
    assert.equal(list.includes(gone), false, `ainda tem "${gone}"`)
  }
})
