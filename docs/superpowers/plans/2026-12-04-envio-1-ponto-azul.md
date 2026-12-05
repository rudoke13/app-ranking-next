# Envio 1 (ponto azul, pontos pequenos da volta, regulamento) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ponto azul pela regra corrigida (rodada salva conta, marcado no Salvar e no Fechar, registrado na abertura, explicado no histórico), os 5 pontos pequenos da volta da licença, o conserto do "Verificar bloqueio" e os textos 7.1 a 7.7 do regulamento.

**Architecture:** A regra do ponto azul vira funções puras em `blue-point-rule.ts` (sequência, sem adversário, decisão); `blue-point.ts` só lê o banco e chama essas funções para "a rodada seguinte à rodada R". Salvar, Modo edição e Fechar marcam; a abertura grava `blue_point_history`; o histórico do jogador lê esse registro e uma frase pura de `blue-point-text.ts`. Os pontos pequenos são mudanças locais com teste de forma ou teste puro.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 6, Postgres, node:test via tsx.

**Spec:** docs/superpowers/specs/2026-12-04-blocos-6-7-design.md (Parte A, Parte B, Parte D e o conserto do 6.6 "Verificar bloqueio").

## Global Constraints

- Textos ao usuário em português simples, com acento; frases exatas da Parte A3 do spec.
- Sem mudança de estrutura no banco neste envio (`blue_point_history` já existe).
- Banco real: só leitura (`SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`); a gravação de fevereiro (Task 13) só depois do OK do envio, com backup em `RANKING/backups-banco/`.
- Testes que escrevem: só no Docker `ranking-fluxo-teste` (localhost:55432/ranking_teste), restaurando o dump depois.
- Build só com o env falso (nunca o `.env`); não usar nem matar o `next dev` do usuário.
- Scripts no banco real imprimem só ids e posições.
- Regras: "seguidas" = uma depois da outra na lista de rodadas da categoria; registro do ponto azul vale a partir de `2027-02`.

## Review Focus

- Rodada R sem foto de início (ninguém jogou): "sem adversário" usa a lista final e ninguém fica marcado só por isso → teste em Task 2.
- "Fechar todas" com ajuste manual do admin em só uma categoria: só aquela mantém a escolha → teste em Task 3.
- "Abrir agora" e abertura sozinha gravam o mesmo registro → teste de forma em Task 4.
- Jogador novo, sem rodada salva na categoria: histórico mostra "Ponto azul: não." sem erro → teste em Task 5.
- Início com `?categoria=` de categoria em que o jogador não está: volta para a primeira, sem erro nem dado de outra pessoa → teste em Task 8.

---

### Task 1: Regra pura do ponto azul

**Files:**
- Create: `src/lib/domain/blue-point-rule.ts`
- Test: `src/lib/domain/blue-point-rule.test.ts`

**Interfaces:**
- Produces:
  - `export const BLUE_RECORD_FROM = "2027-02"`
  - `export type BlueRound = { month: string; challenged: Set<number>; used: Set<number>; couldNotUse: Set<number>; had: Set<number> | null }` (`had` = registro da abertura; `null` = rodada sem registro, vale a contagem)
  - `export type BlueStreak = { count: number; months: string[]; lastUnused: string | null }`
  - `export function blueStreaks(rounds: BlueRound[], userIds: number[], threshold: number): Map<number, BlueStreak>` (rodadas em ordem cronológica)
  - `export function noReachableOpponent(input: { startPositions: Map<number, number>; busy: Set<number>; accessUsers: Set<number>; accessFrom: number | null; maxUp: number }): Set<number>`
  - `export function blueDecision(input: { finalPosition: number | null; consecutive: boolean; locked: boolean }): { enabled: boolean; reason: "consecutive_challenges" | "no_reachable_opponent" | null }`

- [ ] **Step 1: Write the failing tests**

```ts
// rodadas "2026-10","2026-11"; threshold 2
test("desafiado em 2 rodadas seguidas: conta 2", () => {
  const s = blueStreaks([r("2026-10", { challenged: [7] }), r("2026-11", { challenged: [7] })], [7], 2)
  assert.deepEqual(s.get(7), { count: 2, months: ["2026-10", "2026-11"], lastUnused: null })
})
test("rodada sem desafio zera", () => { /* out sim, nov não → count 0, months [] */ })
test("sem registro: tinha pela contagem e não usou → recomeça e o desafio da rodada não conta", () => {
  // set+out desafiado, nov desafiado mas sem usar → { count: 0, months: [], lastUnused: "2026-11" }
})
test("com registro: tinha por qualquer motivo e não usou → recomeça", () => {
  // rodada 2027-02 com had = {7}, challenged {7}, used {} → lastUnused "2027-02", count 0
})
test("com registro: de licença ou com jogo de volta não conta como não usou", () => {
  // had {7}, couldNotUse {7}, challenged {} → lastUnused null, count 0
})
test("usou: segue contando", () => { /* had {7}, used {7}, challenged {7}, count antes 2 → 3 */ })
test("sem adversário: todos ao alcance ocupados", () => {
  // start 1..5; busy {1,2,3,4}; 5 → locked; maxUp 10
  assert.deepEqual([...noReachableOpponent({ startPositions: pos([1,2,3,4,5]), busy: new Set([1,2,3,4]), accessUsers: new Set(), accessFrom: null, maxUp: 10 })], [5])
})
test("sem adversário: o 1º e quem jogou nunca", () => { /* 1 sem jogo e ninguém acima → fora; ocupado → fora */ })
test("sem adversário: alcance de 10", () => { /* 12º com 1º e 2º livres e 3º..11º ocupados → locked */ })
test("sem adversário: acesso olha da posição limite para baixo", () => { /* accessFrom 30, alvo livre em 30 → não locked */ })
test("decisão: 1º da lista final não ganha, nem por sem adversário", () => {
  assert.deepEqual(blueDecision({ finalPosition: 1, consecutive: true, locked: true }), { enabled: false, reason: null })
  assert.deepEqual(blueDecision({ finalPosition: 5, consecutive: false, locked: true }), { enabled: true, reason: "no_reachable_opponent" })
  assert.deepEqual(blueDecision({ finalPosition: 5, consecutive: true, locked: false }), { enabled: true, reason: "consecutive_challenges" })
})
```

- [ ] **Step 2: Run and see it fail**

Run: `npx tsx --test src/lib/domain/blue-point-rule.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement the three functions**

`blueStreaks`: per round, per user: `had = round.had ? round.had.has(u) : state.count >= threshold`; if `had && !used.has(u) && !couldNotUse.has(u)` → `{count:0, months:[], lastUnused: month}` and skip the round; else challenged → `count+1`, push month; else `count 0, months []`. `noReachableOpponent`: as `blue-point.ts:492-514` today, without the "ponto azul × ponto azul" skip. `blueDecision`: `enabled = finalPosition !== null && finalPosition > 1 && (consecutive || locked)`; reason locked first.

- [ ] **Step 4: Run and see it pass** — same command, Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "Ponto azul: regra pura (sequência, sem adversário, decisão)"`

---

### Task 2: Avaliação "depois da rodada R" no banco; Salvar e Modo edição usam

**Files:**
- Modify: `src/lib/domain/blue-point.ts` (evaluation; `getBluePointEvaluation` vira atalho)
- Modify: `src/lib/domain/round-actions.ts:99-111` (`evaluateBluePoints`)
- Test: `src/lib/domain/blue-point.test.ts` (forma) + script `$S/azul-a4-confere.mts` (banco real, só leitura)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `export async function evaluateBluePointAfterRound(input: { rankingId: number; roundMonth: Date; endPositions: Record<number, number> }): Promise<BluePointEvaluationResult>` — itens no mesmo formato `BluePointEvaluationItem`; os campos "InMonth" passam a ser da rodada R.
  - `getBluePointEvaluation({ rankingId, monthStart, positionsByUser? })` = `evaluateBluePointAfterRound` com R = última rodada da categoria antes de `monthStart` (mesmo conjunto de meses de `resolveRecentReferenceMonthKeys`), `endPositions` = `positionsByUser` ou foto de fim de R.
  - `export async function loadBlueRounds(rankingId: number, upTo: Date, limit: number): Promise<BlueRound[]>` (usado também pela Task 5).

Leitura em `evaluateBluePointAfterRound`: meses = rodadas não rascunho da categoria + meses de foto, `<= R`, últimos 8; `challenged`/`used` como hoje (`challengeRoundMonthValue`, janelas de `resolveMonthRoundWindows`); `had` = linhas de `blue_point_history` do mês quando `mês >= BLUE_RECORD_FROM`, senão `null`; `couldNotUse` = quem não está na foto de início do mês + desafiantes de jogo com evento `created` e `payload.license_return = true`; `startPositions` = foto `start` de R (sem foto: `endPositions`); `busy` = jogadores dos jogos de R (status completed/scheduled/accepted); `accessUsers` = inscrições com `is_access_challenge`; `accessFrom` = `getAccessThreshold(slug)`; `maxUp` = `rankingConfig.maxPositionsUp`.

- [ ] **Step 1: Failing shape test** — `evaluateBluePoints` em `round-actions.ts` chama `evaluateBluePointAfterRound(` com `roundMonth`; `blue-point.ts` não tem mais `member.is_blue_point && target.is_blue_point`; tem `BLUE_RECORD_FROM`.
- [ ] **Step 2: Run** `npx tsx --test src/lib/domain/blue-point.test.ts` → FAIL
- [ ] **Step 3: Implement** as above; `evaluateBluePoints(rankingId, monthStart, positions)` passa `roundMonth: monthStart`.
- [ ] **Step 4: Run** → PASS; `npm test` → all pass.
- [ ] **Step 5: Production read-only check.** Write `$S/azul-a4-confere.mts` (pattern of `azul-sem-adversario.mts`): for categories 1–4, `evaluateBluePointAfterRound({ roundMonth: Nov/2026, endPositions: foto de fim })` vs `is_blue_point` gravado. Expected exactly: cat 1 ganha #287 e #97, perde #197; cat 2 ganha #37; cat 3 ganha #212 e #190; cat 4 ganha #182; nada mais.
- [ ] **Step 6: Commit** — `"Ponto azul: a rodada salva conta para os 2 seguidos"`

---

### Task 3: Fechar rodada marca o ponto azul (mantendo o ajuste manual)

**Files:**
- Modify: `src/lib/domain/round-actions.ts` (`closeRound`, ~606-750)
- Modify: `src/lib/domain/blue-point-rule.ts` (+ helper puro)
- Test: `src/lib/domain/blue-point-rule.test.ts`, `src/lib/domain/round-actions.test.ts` (forma)

**Interfaces:**
- Produces: `export function withoutManualChanges<T extends { userId: number }>(items: T[], manualAfterSave: Set<number>): T[]`

- [ ] **Step 1: Failing tests** — `withoutManualChanges([{userId:1},{userId:2}], new Set([2]))` → `[{userId:1}]`; forma: em `closeRound`, `evaluateBluePointAfterRound(` aparece antes de `await db.$transaction(`, e `persistBluePointEvaluation(` aparece depois dela e antes de `return openDueRounds(`; consulta `admin_actions` com `action: "blue_point_set"` e `created_at: { gt:` (hora do Salvar = `firstEndRow.created_at`).
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** — antes da transação, para cada categoria que vai fechar: posições = foto de fim de R; avaliação. Depois da transação, só para as rodadas de fato fechadas: tira quem tem `blue_point_set` da categoria depois do Salvar e grava.
- [ ] **Step 4: Run** → PASS; `npm test`.
- [ ] **Step 5: Commit** — `"Fechar rodada: marca o ponto azul com as posições finais"`

---

### Task 4: Registro na abertura, ajuste manual e Restaurar

**Files:**
- Create: `src/lib/domain/blue-point-record.ts`
- Modify: `src/lib/domain/round-lifecycle.ts` (`openDueRounds`, `openRoundNow`: chamar depois de `afterLicenseReturns`)
- Modify: `src/app/api/admin/users/[id]/route.ts` (troca de `is_blue_point`)
- Modify: `src/lib/domain/round-actions.ts` (`restoreMonth`)
- Test: `src/lib/domain/blue-point-record.test.ts`

**Interfaces:**
- Produces:
  - `export function blueRecordReason(item: { enabled: boolean; locked: boolean } | undefined): "consecutive_challenges" | "no_reachable_opponent" | "manual"` (sem item ou não habilitado → `manual`)
  - `export async function recordRoundBluePoints(input: { rankingId: number; roundMonth: Date }): Promise<number>` — quem tem `is_blue_point` e não está de licença; motivo pela avaliação depois da rodada anterior (Task 2); `createMany` com `skipDuplicates`, `month_key = roundMonth`. Falha só registra no log, não derruba a abertura.
  - `export async function restoreRoundBluePoints(tx: Prisma.TransactionClient, rankingId: number, roundMonth: Date): Promise<void>` — só se o mês `>= BLUE_RECORD_FROM`: `is_blue_point = true` para quem tem linha no mês, `false` para os outros da categoria.

- [ ] **Step 1: Failing tests** — `blueRecordReason(undefined) === "manual"`, `({enabled:true,locked:true}) → "no_reachable_opponent"`, `({enabled:true,locked:false}) → "consecutive_challenges"`, `({enabled:false,locked:false}) → "manual"`; forma: `recordRoundBluePoints(` nas duas aberturas de `round-lifecycle.ts`; `restoreRoundBluePoints(tx` dentro da transação de `restoreMonth`; na rota de usuários, troca de `is_blue_point` com rodada aberta **ainda não salva** grava `manual` ou apaga as linhas do mês aberto (`blue_point_history.deleteMany`).
- [ ] **Step 2: Run** `npx tsx --test src/lib/domain/blue-point-record.test.ts` → FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Ponto azul: registro na abertura, ajuste manual e Restaurar"`

---

### Task 5: Ponto azul explicado no histórico do jogador

**Files:**
- Create: `src/lib/ui/blue-point-text.ts`, `src/lib/domain/blue-point-situation.ts`
- Modify: `src/lib/domain/player-history-loader.ts` (`HistorySituation`, `HistoryMonthView`, `monthView`), `src/components/history/PlayerHistory.tsx` (linha 111 e `SituationLine`)
- Test: `src/lib/ui/blue-point-text.test.ts`

**Interfaces:**
- Consumes: `evaluateBluePointAfterRound`, `loadBlueRounds` (Task 2).
- Produces:
  - `export type BlueSituation = { hasBlue: boolean; position: number | null; scope: "this_round" | "next_round"; reason: "consecutive_challenges" | "no_reachable_opponent" | "manual" | null; consecutiveMonths: string[]; streakCount: number; lastUnusedMonth: string | null; decidingMonth: string | null; nextMonth: string | null; blueWindow: { start: string; end: string } | null }`
  - `export function bluePointSituationText(s: BlueSituation, now: Date): string`
  - `export function bluePointRoundLine(input: { reason: "consecutive_challenges" | "no_reachable_opponent" | "manual"; previousMonths: string[]; used: boolean }): string`
  - `export async function loadBlueSituation(rankingId: number, userId: number, now: Date): Promise<BlueSituation | null>` — R = rodada aberta se já salva, senão a última fechada; `scope = "this_round"` com rodada aberta não salva.
  - `HistorySituation.blueText: string`; `HistoryMonthView.blueLine: string | null`

- [ ] **Step 1: Failing tests** (frases exatas do spec A3):

```ts
assert.equal(bluePointSituationText({ ...base, hasBlue: true, scope: "next_round", reason: "consecutive_challenges", consecutiveMonths: ["2026-10", "2026-11"] }, now),
  "Ponto azul na próxima rodada: sim. Você foi desafiado em outubro e novembro (2 rodadas seguidas).")
assert.equal(bluePointSituationText({ ...base, hasBlue: true, scope: "next_round", reason: "no_reachable_opponent", decidingMonth: "2026-11" }, now),
  "Ponto azul na próxima rodada: sim. Na rodada de novembro você não tinha nenhum adversário possível.")
assert.equal(bluePointSituationText({ ...base, hasBlue: true, scope: "next_round", reason: "manual" }, now),
  "Ponto azul na próxima rodada: sim, dado pela administração.")
assert.equal(bluePointSituationText({ ...base, hasBlue: true, scope: "this_round", blueWindow: { start: "2027-02-03T10:00:00Z", end: "2027-02-04T02:59:00Z" } }, new Date("2027-02-01T12:00:00Z")),
  "Ponto azul nesta rodada: sim. Use na janela do ponto azul: 03/02, das 07:00 às 23:59.")
assert.equal(bluePointSituationText({ ...base, position: 1 }, now), "Ponto azul: não. O 1º colocado não ganha ponto azul.")
assert.equal(bluePointSituationText({ ...base, lastUnusedMonth: "2026-11", decidingMonth: "2026-11" }, now),
  "Ponto azul: não. Você tinha o ponto azul em novembro e não usou, então a contagem recomeçou.")
assert.equal(bluePointSituationText({ ...base, streakCount: 1, consecutiveMonths: ["2026-11"], nextMonth: "2027-02" }, now),
  "Ponto azul: não. Você foi desafiado em novembro (1 de 2). Se for desafiado de novo em fevereiro, ganha o ponto azul na rodada seguinte.")
assert.equal(bluePointSituationText(base, now), "Ponto azul: não.")
assert.equal(bluePointRoundLine({ reason: "consecutive_challenges", previousMonths: ["2026-10", "2026-11"], used: true }),
  "Tinha o ponto azul: desafiado em outubro e novembro · usou")
assert.equal(bluePointRoundLine({ reason: "no_reachable_opponent", previousMonths: ["2026-11"], used: false }),
  "Tinha o ponto azul: sem adversário possível em novembro · não usou")
assert.equal(bluePointRoundLine({ reason: "manual", previousMonths: [], used: false }),
  "Tinha o ponto azul: dado pela administração · não usou")
```
(`base` = `{ hasBlue:false, position: 16, scope:"next_round", reason:null, consecutiveMonths:[], streakCount:0, lastUnusedMonth:null, decidingMonth:null, nextMonth:null, blueWindow:null }`; horas no fuso do app.)

- [ ] **Step 2: Run** `npx tsx --test src/lib/ui/blue-point-text.test.ts` → FAIL
- [ ] **Step 3: Implement** texts, `loadBlueSituation`, loader (pílula e `blueLine` só pelo registro; tira o atalho `item.month === openMonth && membership.is_blue_point`; "usou" = desafiou na janela azul daquela rodada), tela (a frase substitui "Ponto azul: sim/não" na linha de situação; `blueLine` embaixo da pílula). Jogador sem rodada salva: `loadBlueSituation` devolve a situação com `decidingMonth: null` e a frase "Ponto azul: não." (teste de forma).
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Histórico: o jogador vê por que tem ou não tem o ponto azul"`

---

### Task 6: Trava da categoria na edição de usuário (B1)

**Files:**
- Modify: `src/app/api/admin/users/[id]/route.ts` (início da transação ~line 604; `suspendMembership`), `src/app/api/rankings/[id]/license-return/route.ts`
- Modify: `src/lib/domain/user-patch-actions.ts` (+ helper puro)
- Test: `src/lib/domain/user-patch-actions.test.ts`, `src/lib/domain/license-return.test.ts` (forma)

**Interfaces:**
- Produces: `export function categoriesToLock(input: { current: number[]; moveTo?: number | null; membershipRanking?: number | null; playerRankings?: number[] | null }): number[]` (sem repetição, crescente)

- [ ] **Step 1: Failing tests** — `categoriesToLock({ current: [3, 1], moveTo: 2, membershipRanking: 1, playerRankings: [4] })` → `[1, 2, 3, 4]`; forma: na rota de usuários, `for (const rankingId of categoriesToLock(` + `lockCategory(tx, rankingId)` vêm antes de `readUserState(tx` da transação grande; `suspendMembership` grava `return_mode: null, return_requested_at: null`; a rota do jogador usa `updateMany` com `is_suspended: true` no `where`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** (`current` = `existing.ranking_memberships`)
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Usuários: trava da categoria antes de mexer na inscrição"`

---

### Task 7: Foto de início só com jogo de volta (B2) e "lostGame" (B4)

**Files:**
- Modify: `src/lib/domain/license-return.ts:232-261`, `src/lib/domain/position-change.ts:67-70`
- Test: `src/lib/domain/license-return.test.ts` (forma), `src/lib/domain/position-change.test.ts`

- [ ] **Step 1: Failing tests** — forma: em `afterLicenseReturns`, `ensureBaselineSnapshot` vem depois de `if (!games.length) return`. Puro: quem voltou e perdeu o jogo de volta (`licenseReturn: true`, `challenger_loss`) não entra em `fellBehind` de quem ele passou com motivo de derrota; W.O. duplo de volta também não.
- [ ] **Step 2: Run** `npx tsx --test src/lib/domain/position-change.test.ts src/lib/domain/license-return.test.ts` → FAIL
- [ ] **Step 3: Implement** — `lostGame`: `double_wo` e `challenger_loss` só contam quando `!game.licenseReturn` (igual a `losersOf` em `month-ranking.ts`).
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Volta da licença: foto de início só com jogo; derrota de volta fora da explicação"`

---

### Task 8: Início com mais de uma categoria (B3)

**Files:**
- Modify: `src/app/api/dashboard/route.ts` (~382-500), `src/components/dashboard/DashboardCards.tsx` (~255-290 e topo do jogador)
- Create: `src/lib/domain/dashboard-category.ts`
- Test: `src/lib/domain/dashboard-category.test.ts`

**Interfaces:**
- Produces: `export function pickDashboardCategory(memberships: Array<{ rankingId: number }>, requested: number | null): number | null` (pedido válido → ele; senão a menor id; sem inscrição → `null`); payload ganha `myCategories: Array<{ id: number; name: string }>` (só com 2 ou mais).

- [ ] **Step 1: Failing tests** — `pickDashboardCategory([{rankingId:3},{rankingId:1}], 3) === 3`; `(..., 9) === 1`; `(..., null) === 1`; `([], 2) === null`; forma: chave do cache do servidor e do cliente inclui a categoria; a rota lê `searchParams.get("categoria")`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** — botões "Masculino Geral | Master 45+" no topo, que trocam para `/dashboard?categoria=<id>` (`router.replace`).
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Início: escolher a categoria quando o jogador está em mais de uma"`

---

### Task 9: Hora de lançar o resultado (B5)

**Files:**
- Modify: `src/lib/domain/dashboard-player.ts` (`RoundGame.resultOpensAt: string`), `src/lib/domain/dashboard-player-loader.ts` (`toRoundGame`, `created_at` + 5 min), `src/lib/ui/dashboard-player-text.ts`, `src/components/dashboard/PlayerDashboard.tsx` (`GameActions`), `src/components/challenges/ChallengeCard.tsx:177-183`
- Test: `src/lib/ui/dashboard-player-text.test.ts`, `src/lib/domain/license-return.test.ts` (forma)

**Interfaces:**
- Produces: `export function resultOpensText(resultOpensAt: string, now: Date): string | null` → `"Resultado liberado às 07:05"` antes da hora; `null` depois.

- [ ] **Step 1: Failing tests** — `resultOpensText("2027-02-03T10:05:00Z", new Date("2027-02-03T10:02:00Z")) === "Resultado liberado às 07:05"`; `(..., new Date("2027-02-03T10:05:00Z")) === null`; forma: no `ChallengeCard`, o selo usa `!challenge.licenseReturn &&` antes da janela de cancelar.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** — em `GameActions`, com texto não nulo, mostra o texto no lugar do botão "Lançar resultado".
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Início: mostra quando o resultado libera; jogo de volta já válido"`

---

### Task 10: "Verificar bloqueio" olha a rodada certa

**Files:**
- Modify: `src/app/(app)/admin/usuarios/page.tsx:764-900` (sem perguntar mês), `src/app/api/admin/users/[id]/challenge-lock/route.ts:45-63`
- Test: `src/lib/domain/license-return.test.ts` ou novo `src/app/api/admin/users/challenge-lock.test.ts` (forma)

- [ ] **Step 1: Failing test** — a página não chama `promptMonthKey` em `inspectChallengeLocks` nem em `unlockPendingChallenges` e não manda `month`; a rota, sem `month`, usa `findOpenRound` e, sem rodada aberta, a última rodada não rascunho da categoria (não `new Date()`); a resposta traz o rótulo da rodada.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Usuários: Verificar bloqueio usa a rodada aberta"`

---

### Task 11: Regulamento 7.1 a 7.7

**Files:**
- Modify: `docs/REGULAMENTO-RANKING.md`, `src/lib/regulamento/parse.ts:22` (`ADMIN_ONLY_SECTIONS = [8]`)
- Test: `src/lib/regulamento/parse.test.ts`

Textos (do spec, Parte D): 2.3 "no máximo 1 jogo por rodada … Vale também para o desafio criado pelo admin e para o desafio de volta da licença."; 2 novo item "Rodadas seguidas …"; 4.1 "2 rodadas seguidas"; 4.5 "… e a contagem recomeça: ser desafiado na rodada em que não usou não conta." mais "Quem estava de licença ou teve o jogo de volta da licença na rodada não perde por não usar."; 4.1 "sem adversário" medido na lista do início da rodada; seção 7 intro: distância pelas posições no momento em que o desafio foi criado, queda na lista do momento, posição disputada só para desempate; 7.4 "logo atrás" e exemplo 12º→19º, 13º→20º; 7.5 1º exemplo com 16º→16º, 27º→17º, 17º→18º; 7.6 nova exceção (o 2º perde para o 1º, o 5º vence o 3º: 1º, 2º, 5º, 3º); 7.8 "Se houver menos de 10 jogadores abaixo, ele vai para o último lugar.", A (2 seguidos não zeram a conta do ano) e B (W.O. justificado não conta; marcação no Envio 3); seção 8: Fechar todas só as categorias marcadas para isso (Feminino B fica de fora); seção 10 some.

- [ ] **Step 1: Failing tests** — 9 seções; `ADMIN_ONLY_SECTIONS` = `[8]`; o texto contém "no máximo 1 jogo por rodada", "Novembro e fevereiro são seguidas", "2 rodadas seguidas", "a contagem recomeça", "o 12º termina em 19º", "Se houver menos de 10 jogadores abaixo"; não contém "Pontos a confirmar" nem "1 posição abaixo do seu limite". Um teste roda `calcularRankingDoMes` nos 3 exemplos e confere os números escritos.
- [ ] **Step 2: Run** `npx tsx --test src/lib/regulamento/parse.test.ts` → FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Regulamento: 7.1 a 7.7 (rodadas seguidas, 1 jogo por rodada, exemplos pelo cálculo)"`

---

### Task 12: Verificação completa

- [ ] `npm test` (todos passam), `npx tsc --noEmit -p .` (sem erro fora de `.next`), `npx eslint src` (sem erro).
- [ ] Build com env falso; cópia em `$S/app-envio1` sem `.env`.
- [ ] Docker `ranking-fluxo-teste` (dump antes): Salvar novembro → ponto azul com novembro; Modo edição; ajuste manual depois do Salvar; Fechar → manual mantido; abrir fevereiro → `blue_point_history` com motivos; Restaurar fevereiro devolve marcação; histórico do jogador mostra as frases (fotos claro/escuro, celular); Início com 2 categorias; "Resultado liberado às"; Verificar bloqueio. Restaurar o dump.
- [ ] Revisão final por agente novo (modelo mais capaz), correções com teste que falha antes.

### Task 13: Acerto de fevereiro no banco real (só depois do OK do envio)

- [ ] Script `$S/azul-fev-gravar.mts` (`--prod`, sem `--apply` = simulação só leitura; com `--apply --backup <arq>`): backup das inscrições (ids e flags) em `RANKING/backups-banco/2026-12-04-azul-fev-antes.json`; recalcula pela Task 2 e grava só onde muda. Expected na simulação: exatamente as 8 mudanças da Task 2 Step 5. Depois: conferir que gravado = cálculo.
