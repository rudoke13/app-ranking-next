import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Clique duplo no Restaurar e no Fechar mês: uma ação só no histórico
// (spec 2026-12-04-historico-acoes-design.md). A prova com o banco fica no
// teste de corrida; aqui só a forma, para não voltar.

const actions = readFileSync(new URL("./round-actions.ts", import.meta.url), "utf8")
const between = (from: string, to: string) => actions.slice(actions.indexOf(from), actions.indexOf(to))

test("restaurar: trava do Salvar na categoria e registra só se algo mudou", () => {
  const restore = between("export async function restoreMonth", "const rolloverTargetIds")
  assert.match(
    restore,
    /pg_advisory_xact_lock\(CAST\(\$\{MONTH_SAVE_LOCK_NAMESPACE\} AS integer\), CAST\(\$\{rankingId\} AS integer\)\)/
  )
  // A trava vem antes de ler as posições de antes.
  assert.ok(restore.indexOf("pg_advisory_xact_lock") < restore.indexOf("readPositions(tx"))
  assert.match(restore, /if \(positions\.length \|\| removedEnds\.count \|\| autoWalkoversUndone\.length\)/)
})

test("fechar: registra só a categoria cuja rodada este clique fechou", () => {
  const close = between("export async function closeRound", "// Modo edição depois do Salvar")
  // Um update por rodada, para saber qual este clique fechou de fato.
  assert.doesNotMatch(close, /updateMany\(\{\s*where: \{ id: \{ in: roundIds \}/)
  assert.match(close, /closedRoundIds\.add\(/)
  assert.match(close, /if \(!closedRoundIds\.size\) return/)
  assert.match(close, /closedRoundIds\.has\(target\.openRound\.id\)/)
})
