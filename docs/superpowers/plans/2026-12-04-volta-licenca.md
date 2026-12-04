# Volta da licença pelo próprio jogador — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o jogador de licença marca a volta ("abaixo" ou "desafio") e o app aplica na abertura da próxima rodada, com o jogo de volta criado sozinho e a derrota sem queda no cálculo do mês.

**Architecture:** dois campos novos em `ranking_memberships` guardam a volta marcada. A abertura da rodada (`openDueRounds` e `openRoundNow`) chama uma função comum que aplica as voltas na mesma transação, cria os jogos de volta com a marca `license_return` no evento de criação e grava o registro (6.2). Depois do commit, a mesma função tira a foto de início e notifica. O cálculo do mês lê a marca como já lê a do desafio de acesso.

**Tech Stack:** Next.js 16 (webpack), React 19, TypeScript, Prisma 6, Postgres (Supabase), zod, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-04-volta-licenca-design.md`

## Global Constraints

- Textos para o usuário em português, sem jargão. O jogador nunca vê o nome de outro jogador nos motivos do 1.5.
- Testes: `npm test` (todos), `npx tsx --test <arquivo>` (um arquivo), `npx tsc --noEmit -p .` (ignorar `.next/`), `npx eslint src`.
- Banco: escrever só no Postgres descartável do Docker (`ranking-fluxo-teste`, localhost:55432/ranking_teste), com dump antes e restauração depois. O `.env` é produção: nunca usar em teste, nem em build, nem em cópia do app.
- Produção: só leitura, até o ok do usuário para cada passo. As colunas novas entram ANTES do deploy.
- Nenhum tipo novo em `notification_type`: a notificação usa `challenge_received`.
- Marca do jogo de volta: no `challenge_events` (`event_type = created`), `payload.license_return = true` e `payload.access = false`.
- Valores do R5: `scheduled_for` = hora da abertura (o app mostra "a combinar"), `created_by` = quem volta, `round_id` = a rodada que abriu.

## Review Focus

1. **Duas aberturas ao mesmo tempo** (o relógio e uma tela): a volta é aplicada uma vez só. Teste: Task 8, três `openDueRounds` simultâneos → um `license_off` e posições certas.
2. **Marcar ou desistir enquanto a rodada abre:** com a trava por categoria, ou a volta entra com o jeito marcado, ou não entra. Nunca fica a coluna preenchida com o jogador já de volta. Teste: Task 8, POST e `openRoundNow` simultâneos.
3. **A equipe tira a licença na mão depois de o jogador marcar:** na abertura não acontece nada de novo e ele não entra duas vezes. Teste: Task 4 (limpeza) e Task 8.
4. **Jogo de volta sem resultado no Salvar** vira W.O. duplo pela regra do R7, e o W.O. conta na penalidade. Teste: Task 2 (motor) e Task 8 (prévia do mês).
5. **Foto de início depois do registro da volta:** o 1.5 mostra a volta em "Antes de a rodada começar". Teste: Task 8, comparando os `created_at`.

## Ponto para levar ao usuário (não trava a construção)

**W.O. duplo no jogo de volta.** O spec aprovado (R7) diz: quem volta não cai, e o adversário cai 1, como hoje. Isso deixa uma brecha. Se nenhum dos dois marcar o jogo, ele vira W.O. duplo no Salvar, o adversário cai 1, e quem volta sobe para o lugar dele sem jogar. O adversário evita isso lançando o W.O. de quem volta, porque aí quem volta perde e não sobe.

A construção segue o spec aprovado. No fim, a pergunta vai para o usuário com a alternativa: "no W.O. duplo do jogo de volta, ninguém cai pelo jogo". Se ele escolher a alternativa, a mudança é um ramo do motor, um teste e uma frase do 7.10.

## Decisão já tomada na construção

**Aviso de "voltou sem o jogo de volta".** O spec pede o aviso "no Dashboard e na notificação". O banco só tem 4 tipos de notificação, e nenhum serve para um aviso a quem volta, então seria preciso mudar o tipo no banco. O aviso aparece no Dashboard, na linha do "Por que mudou?" (Task 6), e não vira notificação. Ruling no ledger.

---

### Task 1: Banco — volta marcada na inscrição

**Files:**
- Create: `prisma/license_return.sql`
- Modify: `prisma/schema.prisma` (model `ranking_memberships`)

**Interfaces:**
- Produces: `ranking_memberships.return_mode` (`String?`: `"below"` | `"challenge"`) e `ranking_memberships.return_requested_at` (`DateTime?`).

- [ ] **Step 1: Escrever `prisma/license_return.sql`.** Idempotente, sem bloco `DO`, porque o script de produção divide por `;`:
  ```sql
  ALTER TABLE public.ranking_memberships
    ADD COLUMN IF NOT EXISTS return_mode TEXT
    CONSTRAINT ranking_memberships_return_mode_check CHECK (return_mode IN ('below', 'challenge'));
  ALTER TABLE public.ranking_memberships
    ADD COLUMN IF NOT EXISTS return_requested_at TIMESTAMP(3);
  ```
  Comentário no topo: rodar ANTES do deploy; a versão no ar não lê as colunas; a tabela já tem RLS.
- [ ] **Step 2: `schema.prisma`.** Acrescentar `return_mode String?` e `return_requested_at DateTime?` em `ranking_memberships`, com um comentário que aponta para o spec.
- [ ] **Step 3: Conferir.** Num banco novo do Docker (`ddl_teste`):
  - `prisma db push` com o schema copiado para o scratchpad (sem `.env` por perto);
  - `ALTER TABLE ... DROP COLUMN` das duas colunas;
  - rodar o SQL 2 vezes;
  - `prisma migrate diff --from-url <ddl_teste> --to-schema-datamodel schema.prisma`.
  Expected: o diff só mostra as chaves de `admin_actions`, que são diferença conhecida. Depois, apagar `ddl_teste`, rodar o SQL 2x no `ranking_teste` e rodar `npx prisma generate`.
- [ ] **Step 4:** `npx tsc --noEmit -p .` → sem erros.
- [ ] **Step 5: Commit** — `git add prisma/license_return.sql prisma/schema.prisma && git commit -m "Banco: volta da licença marcada na inscrição"`

### Task 2: Cálculo do mês — derrota no jogo de volta sem queda

**Files:**
- Modify: `src/lib/domain/ranking-round-processor.ts` (tipo `RankingRoundEvent`; ramos `challenger_loss` e `double_wo` de `atualizarRanking`; `buildExplanation`)
- Modify: `src/lib/domain/month-flow.ts` (`licenseReturnFromCreatedEvent`, opção em `buildMonthEvents`)
- Modify: `src/lib/domain/round-actions.ts:232-256` (lê a marca junto com a de acesso)
- Modify: `src/lib/domain/position-change.ts` (`MonthGame.licenseReturn`, `OwnGame.licenseReturn`)
- Modify: `src/lib/domain/position-change-loader.ts:93-140`
- Modify: `src/lib/ui/position-change-text.ts` (`ownLines`)
- Test: `src/lib/domain/ranking-round-processor.test.ts`, `src/lib/domain/month-flow.test.ts`, `src/lib/ui/position-change-text.test.ts`

**Interfaces:**
- Produces:
  - `RankingRoundEvent.isLicenseReturn?: boolean`;
  - `licenseReturnFromCreatedEvent(payload: unknown): boolean`: `true` só com `payload.license_return === true`;
  - `buildMonthEvents(rows, { ...; licenseReturnIds?: Set<number> })`, que preenche `isLicenseReturn`;
  - `MonthGame.licenseReturn: boolean` e `OwnGame.licenseReturn: boolean`. No `OwnGame`, só vale para o desafiante; para o desafiado é sempre `false`.

- [ ] **Step 1: Testes do motor** em `ranking-round-processor.test.ts`, com `eightPlayers` e o jogador 6 voltando contra o 5:
  ```ts
  test("volta da licença: quem volta e perde não cai pelo jogo", () => {
    const events: RankingRoundEvent[] = [
      { challengerId: 6, challengedId: 5, result: "challenger_loss", isAccess: false, isLicenseReturn: true, challengerSnapshot: 6, challengedSnapshot: 5 },
    ]
    const positions = positionsOf(atualizarRanking(eightPlayers, events, 10))
    assert.equal(positions.get(6), 6)
    assert.equal(positions.get(5), 5)
  })
  test("volta da licença: depois da derrota, oscila como quem não jogou", () => {
    const winner: RankingRoundEvent = { challengerId: 8, challengedId: 4, result: "challenger_win", isAccess: false, challengerSnapshot: 8, challengedSnapshot: 4 }
    const returnLoss: RankingRoundEvent = { challengerId: 6, challengedId: 5, result: "challenger_loss", isAccess: false, isLicenseReturn: true, challengerSnapshot: 6, challengedSnapshot: 5 }
    const withGame = positionsOf(atualizarRanking(eightPlayers, [winner, returnLoss], 10))
    const withoutGame = positionsOf(atualizarRanking(eightPlayers, [winner], 10))
    assert.equal(withGame.get(6), withoutGame.get(6))
  })
  test("volta da licença: W.O. de quem volta não faz cair pelo jogo", () => {
    // result "challenger_loss" é o que buildMonthEvents gera para o W.O. do desafiante
    // mesmas asserções do primeiro teste
  })
  test("volta da licença: W.O. duplo — quem volta não cai, o adversário cai 1", () => {
    const events: RankingRoundEvent[] = [
      { challengerId: 6, challengedId: 5, result: "double_wo", isAccess: false, isLicenseReturn: true, challengerSnapshot: 6, challengedSnapshot: 5 },
    ]
    const positions = positionsOf(atualizarRanking(eightPlayers, events, 10))
    assert.equal(positions.get(5), 6)
    assert.equal(positions.get(6), 5)
  })
  test("volta da licença: vitória como qualquer vitória", () => {
    // 6 vence o 5 com isLicenseReturn: 6 → 5 e 5 → 6
  })
  ```
- [ ] **Step 2:** `npx tsx --test src/lib/domain/ranking-round-processor.test.ts`. Expected: os testes de derrota FALHAM (6 cai). O de vitória passa. O de W.O. duplo falha só se o 6 também cair 1.
- [ ] **Step 3: Motor.**
  - `challenger_loss` com `isLicenseReturn`: não chama `applyDefeat` e não grava limite de queda; só `simulator.markDefenseWin(challengedId)`.
  - `double_wo` com `isLicenseReturn`: o adversário leva `applyPenalty(…, 1)` e a proteção de hoje; quem volta, não.
  - `buildExplanation`: "Desafio de volta da licença: X perdeu para Y e não cai por essa derrota." e "Desafio de volta da licença: W.O. duplo entre X e Y; quem voltou não cai pelo jogo."
- [ ] **Step 4:** rodar de novo → PASS.
- [ ] **Step 5: Testes de `month-flow`.**
  - `licenseReturnFromCreatedEvent({ license_return: true })` → `true`; `({ access: true })`, `(null)` e `({ license_return: "true" })` → `false`.
  - `buildMonthEvents([...um jogo id 7...], { accessByUser: new Map(), accessLimit: null, adminCreatedIds: new Set(), licenseReturnIds: new Set([7]) }).events[0].isLicenseReturn === true`; sem o Set, `false`.
  - Rodar → FAIL; implementar → PASS.
- [ ] **Step 6: Ligar.**
  - `round-actions.ts`: no laço dos `createdEvents`, monta `licenseReturnIds` e passa para `buildMonthEvents`.
  - `position-change-loader.ts`: idem, e preenche `MonthGame.licenseReturn`.
  - `position-change.ts`: leva a marca para o `OwnGame` do desafiante, como o `access`.
- [ ] **Step 7: Texto do "Por que mudou?"**
  - Teste em `position-change-text.test.ts`: desafiante com `licenseReturn: true`, `outcome: "lost"`, início 13, fim 13.
    - Linha: `"Desafiou <Nome> (12º) no desafio de volta da licença e perdeu: não cai por essa derrota."`, com `rules: ["7.10"]`.
    - Com `walkover_given`: `"Não compareceu contra <Nome> (12º) no desafio de volta da licença (W.O.): não cai por essa derrota."`.
    - Com `double_walkover`: `"W.O. duplo com <Nome> no desafio de volta da licença: não cai por esse jogo."`.
  - Rodar → FAIL. Implementar em `ownLines`, antes do `lostAccess` → PASS.
- [ ] **Step 8:** `npm test` → tudo passa. `npx tsc --noEmit -p .` → limpo.
- [ ] **Step 9: Commit** — `"Cálculo: derrota no jogo de volta da licença não faz cair"`

### Task 3: A volta na abertura da rodada

**Files:**
- Create: `src/lib/domain/license-return.ts`
- Create: `src/lib/domain/license-return.test.ts`
- Modify: `src/lib/domain/notifications.ts` (`notifyLicenseReturnChallenge`)
- Modify: `src/lib/domain/round-lifecycle.ts` (`openDueRounds`, `openRoundNow`)
- Test: `src/lib/domain/round-lifecycle.test.ts` (teste de fonte)

**Interfaces:**
- Consumes: as colunas da Task 1; a marca `license_return` da Task 2.
- Produces:
  ```ts
  export type ReturnMode = "below" | "challenge"
  export type ReturnFallback = "no_one_above" | "opponent_returning" | "opponent_busy"
  export type ReturnPlacement = {
    userId: number; mode: ReturnMode; position: number
    orderAfter: number[]            // ordem dos ativos logo depois desta volta
    opponentId: number | null; fallback: ReturnFallback | null
  }
  export function planLicenseReturns(input: {
    active: number[]                // userIds dos ativos, na ordem de posição
    returners: Array<{ userId: number; licensePosition: number; mode: ReturnMode; requestedAt: Date }>
    busy: Set<number>               // quem já tem jogo nesta rodada
  }): { order: number[]; placements: ReturnPlacement[] }
  export type AppliedLicenseReturn = { userId: number; position: number; challengeId: number | null; opponentId: number | null }
  export async function applyLicenseReturns(tx: Prisma.TransactionClient, input: { rankingId: number; roundId: number; now: Date }): Promise<AppliedLicenseReturn[]>
  export async function afterLicenseReturns(input: { rankingId: number; roundMonth: Date; applied: AppliedLicenseReturn[] }): Promise<void>
  export function licenseReturnProblem(membership: { is_suspended: boolean | null; license_position: number | null } | null): string | null
  ```
  - `licenseReturnProblem` serve à Task 4.
  - `notifyLicenseReturnChallenge(params: { challengeId: number; rankingId: number; rankingName: string; challengerId: number; challengedId: number })`:
    - título `"Desafio de volta da licença"`;
    - corpo `"<Nome> voltou da licença e te desafiou em <categoria>. O jogo é a combinar e não pode ser recusado."`;
    - `data` igual ao de `notifyChallengeReceived`.

- [ ] **Step 1: Testes de `planLicenseReturns`.** `active` é `[101..120]` (20 jogadores, `101` é o 1º):
  1. uma volta "abaixo", lp 12 → `position` 13; `orderAfter[12]` é quem volta; `opponentId` null; `fallback` null.
  2. uma volta "desafio", lp 12 → `position` 13; `opponentId` 112.
  3. fim da lista: `active` com 10 jogadores, lp 12, "desafio" → `position` 11; `opponentId` é o 10º.
  4. mesma lp, quem marcou antes fica na frente: A (lp 12, marcou antes) e B (lp 12), os dois "desafio" → A em 13 contra 112; B em 14, `fallback` `"opponent_returning"`.
  5. encostadas: A (lp 12, "abaixo") e B (lp 13, "desafio") → A em 13, B em 14, `fallback` `"opponent_returning"`.
  6. adversário ocupado: `busy` com 112, lp 12, "desafio" → `position` 13; `fallback` `"opponent_busy"`; `opponentId` null.
  7. lista vazia, lp 3, "desafio" → `position` 1; `fallback` `"no_one_above"`.
  8. ordem por lp, não por quem marcou: A (lp 20, marcou antes) e B (lp 5) → B em 6 e A em 21. Na `order` final, A fica na posição 21.
  - Testes de `licenseReturnProblem`:
    - `null` → `"Você não está nesta categoria."`;
    - `{ is_suspended: false, license_position: null }` → `"Você não está em licença nesta categoria."`;
    - `{ is_suspended: true, license_position: null }` → `"Você não está em licença nesta categoria."`;
    - `{ is_suspended: true, license_position: 12 }` → `null`.
- [ ] **Step 2:** `npx tsx --test src/lib/domain/license-return.test.ts` → FAIL (o módulo não existe).
- [ ] **Step 3: `planLicenseReturns`.**
  - Ordena por `licensePosition` e depois por `requestedAt`.
  - Para cada volta: `alvo = max(lp + 1, posição da volta anterior + 1)`, limitado a `order.length + 1`. Insere em `order` e guarda `orderAfter`. Como os alvos nunca diminuem, as voltas anteriores não se movem.
  - Depois de todas: para cada "desafio", `acima = order[position - 2]`:
    - ausente → `no_one_above`;
    - é outra volta desta abertura → `opponent_returning`;
    - está em `busy` → `opponent_busy`;
    - senão, `opponentId = acima`.
  - Rodar → PASS.
- [ ] **Step 4: `applyLicenseReturns(tx, …)`.**
  1. Lê as inscrições da categoria. Quem volta: suspenso, com `license_position` e com `return_mode`.
  2. Lê `busy` em `challenges` com `round_id = roundId` e status `scheduled`, `accepted` ou `completed`.
  3. Planeja com `planLicenseReturns`.
  4. Cria os jogos de volta com as posições finais:
     - `challenges`: `created_at = now` e `scheduled_for = now` (igual, para `isDateToBeAgreed` mostrar "A combinar"), `status = "scheduled"`, `round_id`, `challenger_position_at_challenge = position`, `challenged_position_at_challenge = position - 1`;
     - `challenge_events`: `created`, com o `payload` no formato do POST de desafio, mais `access: false` e `license_return: true`, e `created_by` = quem volta.
  5. Para cada volta, na ordem:
     - `readPositions` antes;
     - grava as posições de `orderAfter` (só as que mudaram) e, em quem volta, `is_suspended = false`, `license_position = null`, `return_mode = null`, `return_requested_at = null`;
     - `readPositions` depois;
     - `logAction` com:
       - `action: "license_off"`, `actorId: userId`, `targetUserId: userId`, `rankingId`, `roundId`;
       - `details: { to: position, byPlayer: true, mode, requestedAt, challengeId, fallback }`;
       - `positions: diffPositions(antes, depois)`.
  6. Devolve os `AppliedLicenseReturn`.
- [ ] **Step 5: `afterLicenseReturns`.**
  - Se `applied` vier vazio, não faz nada.
  - Senão: `ensureBaselineSnapshot(rankingId, roundMonth)`, depois do commit, para a hora da foto ficar depois do registro; e `notifyLicenseReturnChallenge` para cada jogo criado.
  - Uma falha de notificação vai para o `console.error` e não derruba nada.
- [ ] **Step 6: Ligar na abertura.**
  - `openDueRounds`: dentro da transação, logo depois de `updated.count` e do `round_opened`, chama `applyLicenseReturns(tx, { rankingId, roundId: id, now })`. Guarda o resultado com o `reference_month` e, depois do commit, chama `afterLicenseReturns`.
  - `openRoundNow`: o mesmo.
  - As duas transações ganham `{ timeout: 60_000 }`.
  - Teste de fonte em `round-lifecycle.test.ts`: as duas funções chamam `applyLicenseReturns(tx` depois de `updated.count` e chamam `afterLicenseReturns(`.
- [ ] **Step 7:** `npm test` e `tsc` → limpos.
- [ ] **Step 8: Commit** — `"Volta da licença: aplicada na abertura da rodada, com o jogo de volta"`

### Task 4: Rotas do jogador, limpeza pela equipe, Admin → Usuários

**Files:**
- Create: `src/app/api/rankings/[id]/license-return/route.ts`
- Modify: `src/app/api/admin/users/[id]/route.ts` (`reactivateMembership`; a troca de categoria, por volta das linhas 699-745)
- Modify: `src/app/api/admin/users/route.ts` (linhas 361 e 481: `returnMode`)
- Modify: `src/app/(app)/admin/usuarios/page.tsx` (tipo da inscrição e linhas 1734-1738)
- Test: `src/lib/domain/license-return.test.ts` (teste de fonte da rota e da limpeza)

**Interfaces:**
- Consumes: `licenseReturnProblem`, `lockCategory` (de `round-lifecycle.ts`).
- Produces:
  - `POST /api/rankings/[id]/license-return`, corpo `{ mode: "below" | "challenge" }`, resposta `{ ok: true, data: { mode, requestedAt } }`;
  - `DELETE` na mesma rota, resposta `{ ok: true, data: null }`.
  - Erros:
    - 401 sem sessão;
    - 400 corpo inválido;
    - 404 `"Você não está nesta categoria."`;
    - 422 `"Você não está em licença nesta categoria."`.

- [ ] **Step 1: Teste de fonte.**
  - A rota usa `lockCategory(tx, rankingId)` dentro de `db.$transaction` e chama `licenseReturnProblem`.
  - `reactivateMembership` grava `return_mode: null` e `return_requested_at: null`.
  - A troca de categoria inclui `return_mode: null` nas `membershipUpdates`.
  - Rodar → FAIL.
- [ ] **Step 2: Rota.**
  - Sessão de qualquer papel. O alvo é sempre a própria inscrição (`session.userId`).
  - POST: grava `return_mode` e `return_requested_at = new Date()`.
  - DELETE: limpa os dois.
- [ ] **Step 3: Limpeza.** Nos dois pontos do Step 1.
- [ ] **Step 4: Admin → Usuários.**
  - A lista recebe `returnMode: membership.return_mode ?? null`.
  - Abaixo de "Licença na posição N", aparece `"Volta marcada: abaixo"` ou `"Volta marcada: desafio"`.
  - Acentuar o texto que já existe: `Licenca na posicao` → `Licença na posição`.
- [ ] **Step 5:** `npm test`, `tsc` e `eslint src` → limpos.
- [ ] **Step 6: Commit** — `"Volta da licença: o jogador marca e desiste; a equipe vê e desfaz"`

### Task 5: Dashboard — botão, janela e volta marcada

**Files:**
- Modify: `src/lib/domain/dashboard-player.ts` (`NextActionInput`, `NextAction`, `nextAction`)
- Modify: `src/lib/domain/dashboard-player-loader.ts` (seleção da inscrição; chamada de `nextAction`)
- Modify: `src/lib/ui/dashboard-player-text.ts` (`nextActionText`, `licenseReturnWhenText`)
- Create: `src/components/dashboard/LicenseReturnDialog.tsx`
- Modify: `src/components/dashboard/PlayerDashboard.tsx` (quadro "O que fazer agora")
- Test: `src/lib/domain/dashboard-player.test.ts`, `src/lib/ui/dashboard-player-text.test.ts`

**Interfaces:**
- Consumes: `ReturnMode` e as rotas da Task 4.
- Produces:
  ```ts
  NextActionInput.licenseReturn?: { licensePosition: number | null; mode: ReturnMode | null; roundOpen: boolean }
  NextAction: { kind: "suspended"; licensePosition: number | null; returnMode: ReturnMode | null; roundOpen: boolean; nextRound: { label: string; opensAt: string } | null }
  licenseReturnWhenText(action: Extract<NextAction, { kind: "suspended" }>, now: Date): string
  ```

- [ ] **Step 1: Testes.**
  - `nextAction({ suspended: true, licenseReturn: { licensePosition: 12, mode: null, roundOpen: false }, nextRound: { label: "1ª rodada de 2027 · fevereiro", opensAt: "2027-02-01T10:00:00.000Z" }, ... })` → `{ kind: "suspended", licensePosition: 12, returnMode: null, roundOpen: false, nextRound: {…} }`.
  - Textos com `now` em dez/2026:
    - suspenso sem volta marcada → `"Você está em licença neste ranking (saiu em 12º)."`;
    - sem `licensePosition` → `"Você está em licença neste ranking."`;
    - volta "desafio" marcada → `"Volta marcada: você entra em 13º quando a rodada abrir (01/02), com desafio contra quem estiver em 12º."`;
    - volta "abaixo" marcada → a mesma frase, sem a parte do desafio;
    - rodada aberta → `"... quando a próxima rodada abrir ..."`;
    - sem programada → `"... quando a próxima rodada abrir ..."`.
  - `licenseReturnWhenText`:
    - com a próxima → `"Vale a partir da 1ª rodada de 2027 · fevereiro (abre em 01/02)."`;
    - com rodada aberta → `"Vale a partir da próxima rodada, depois desta."`;
    - sem nenhuma → `"Vale a partir da próxima rodada (ainda sem data)."`.
  - Rodar → FAIL.
- [ ] **Step 2: Código dos dois arquivos de domínio e texto.** Rodar → PASS.
- [ ] **Step 3: Loader.**
  - A seleção da inscrição do jogador inclui `return_mode`.
  - `nextAction` recebe `licenseReturn: { licensePosition: membership.license_position, mode, roundOpen: Boolean(openRound) }`.
  - Com rodada aberta, `nextRound` continua `undefined`; o `nextAction` converte para `null`.
- [ ] **Step 4: Tela.**
  - Com `licensePosition`, sem volta marcada: botão "Voltar da licença", que abre o `LicenseReturnDialog`.
  - Com volta marcada: botão "Desistir da volta". Usa `useDialog().confirm`, depois `apiDelete` e `onReload`.
  - A janela (`components/ui/dialog`):
    - mostra a linha de `licenseReturnWhenText`;
    - tem duas opções de rádio: `Voltar em ${lp + 1}º (1 abaixo de onde saiu)` e `Desafiar quem estiver em ${lp}º na abertura`, esta com a linha `Ganhou: fica em ${lp}º. Perdeu: fica em ${lp + 1}º.`;
    - tem os botões "Cancelar" e "Confirmar volta" (este desabilitado sem escolha);
    - "Confirmar volta" faz `apiPost`, fecha a janela e chama `onReload`;
    - um erro aparece na própria janela.
- [ ] **Step 5:** `npm test`, `tsc` e `eslint src` → limpos.
- [ ] **Step 6: Commit** — `"Dashboard: voltar da licença pelo próprio jogador"`

### Task 6: Desafios, histórico da equipe e motivo do jogador

**Files:**
- Modify: `src/app/api/challenges/route.ts` (GET: `licenseReturn` e `canCancel`)
- Modify: `src/app/api/challenges/[id]/cancel/route.ts`
- Modify: `src/components/challenges/ChallengeCard.tsx` (tipo `ChallengeItem.licenseReturn?: boolean`; selo)
- Modify: `src/lib/ui/admin-action-text.ts` (`license_off`)
- Modify: `src/lib/domain/position-log.ts` (`LoggedChange.returnNote`; `targetText`)
- Modify: `src/lib/domain/position-log-loader.ts` (lê `details.fallback` no `license_off`)
- Test: `src/lib/ui/admin-action-text.test.ts`, `src/lib/domain/position-log.test.ts`, `src/lib/ui/position-log-screens.test.ts` (fonte: rota de cancelar e GET)

**Interfaces:**
- Consumes: a marca `license_return` (Task 2) e `details` do `license_off` (Task 3).
- Produces: `LoggedChange.returnNote: ReturnFallback | null`.

- [ ] **Step 1: Testes.**
  - `describeAdminAction({ action: "license_off", details: { to: 13, byPlayer: true, mode: "challenge", challengeId: 812 }, target: "Fulano", ... })` → título `"Licença: Fulano voltou (em 13º) · pedido pelo jogador"`, linhas `["Desafio de volta #812"]`.
    - Com `mode: "below"` → linhas `["Escolheu voltar 1 abaixo"]`.
    - Com `fallback: "opponent_returning"` → linhas `["Sem jogo de volta: quem estava acima também voltou da licença"]`.
    - Sem `byPlayer` → igual a hoje.
  - `changeLineText` do próprio jogador, com `license_off` e `returnNote: "opponent_busy"` → `"Você voltou da licença (em 14º), sem o jogo de volta: quem estava acima já tinha jogo na rodada"`.
    - `no_one_above` → `"... não havia ninguém acima"`;
    - `opponent_returning` → `"... quem estava acima também voltou da licença"`.
  - Fonte:
    - a rota de cancelar recusa jogador quando o evento de criação tem `license_return`, com a mensagem `"O desafio de volta da licença só pode ser cancelado pela administração."`;
    - o GET põe `canCancel` falso para quem não é admin e preenche `licenseReturn`.
  - Rodar → FAIL.
- [ ] **Step 2: Código.**
  - GET: uma consulta a `challenge_events` (`created`, `payload.license_return = true`) para os ids da página.
  - Selo no cartão: `"Volta da licença"`, com `Badge variant="secondary"`, ao lado da situação.
- [ ] **Step 3:** rodar → PASS; `npm test`, `tsc` e `eslint src` → limpos.
- [ ] **Step 4: Commit** — `"Volta da licença: selo nos Desafios, registro da equipe e motivo do jogador"`

### Task 7: Regulamento

**Files:**
- Modify: `docs/REGULAMENTO-RANKING.md` (2.1, 3.2, novo 7.10)
- Test: `src/lib/regulamento/parse.test.ts`

- [ ] **Step 1: Teste.**
  - `"subitens 7.1 a 7.10 viram subtítulos"` → `Array.from({ length: 10 }, (_, i) => \`item-7-${i + 1}\`)`;
  - e o texto do 7.10 contém `"não cai"`.
  - Rodar → FAIL.
- [ ] **Step 2: Texto.**
  - **2.1:** na janela do ponto azul, acrescentar "(o desafio de volta da licença, criado pelo app, também vale nela)".
  - **3.2:** acrescentar "O desafio de volta da licença só a administração cancela."
  - **Novo `### 7.10. Volta da licença`**, depois do 7.9:
    1. Quem está de licença marca a volta pelo app, no Início, e escolhe:
       - **voltar 1 posição abaixo** de onde saiu (saiu em 12º, volta em 13º);
       - **voltar desafiando** quem estiver na posição de onde saiu.
    2. A volta acontece na **abertura da próxima rodada** da categoria, antes de qualquer jogo. Até lá, dá para desistir.
    3. No desafio de volta, o app cria o jogo sozinho, com data a combinar.
       - Ele vale também na janela do ponto azul, e só a administração cancela.
       - O adversário fica com esse jogo na rodada, mesmo que tenha ponto azul ou desafio de acesso.
    4. Quem volta e **vence** fica com a posição do adversário. Quem volta e **perde**, no placar ou por W.O., **não cai** por essa derrota: continua 1 abaixo de onde saiu e só muda pela oscilação dos outros resultados.
    5. **W.O. duplo** no desafio de volta, inclusive o jogo sem resultado no fechamento: quem volta não cai pelo jogo, e o adversário cai 1, como em qualquer W.O. duplo.
    6. O W.O. no desafio de volta conta para a penalidade de W.O. (7.8).
    7. Duas voltas para a mesma posição na mesma abertura: fica na frente quem marcou antes. O outro entra logo abaixo, sem desafio de volta.
  - Rodar → PASS.
- [ ] **Step 3: Commit** — `"Regulamento: 7.10 Volta da licença"`

### Task 8: Fluxo no banco de teste e fotos

**Files:**
- Create (fora do repositório, no scratchpad): `fluxo-volta.mts`

- [ ] **Step 1: Preparar.**
  - Dump do `ranking_teste`.
  - Build com env falso.
  - Cópia do app sem `.env`, na porta 3100, ligada ao Docker.
- [ ] **Step 2: Cena.**
  - Categoria nova com 20 jogadores e uma rodada programada (`draft`, data já vencida).
  - Jogadores de licença:
    - A (lp 12, vai "desafio");
    - B (lp 5, vai "abaixo");
    - C (lp 18, a equipe tira a licença na mão depois de marcar);
    - D (inativado: licença em todas, vai "abaixo").
  - Jogador comum tentando marcar volta → 422.
- [ ] **Step 3: Conferir pela API e pelo banco.**
  - POST e DELETE pela rota do jogador.
  - Admin "Abrir agora".
  - Depois da abertura:
    - posições certas;
    - um jogo de volta com a marca e "a combinar";
    - notificação para o adversário;
    - `license_off` com `byPlayer`;
    - foto de início com `created_at` depois do registro;
    - C entrou só uma vez.
  - O jogador A não consegue cancelar (422); o admin consegue.
- [ ] **Step 4: Resultado do jogo.**
  - Lançar a derrota de A → a prévia do mês ("Atualizar") deixa A em 13.
  - Restaurar. Lançar a vitória de A → A em 12.
  - Restaurar. Sem resultado → W.O. duplo no Salvar → A não cai pelo jogo e o adversário cai 1 (R7).
- [ ] **Step 5: Corridas.**
  - Três `openDueRounds` ao mesmo tempo, numa rodada nova com volta marcada → um `license_off`.
  - POST e `openRoundNow` ao mesmo tempo → estado coerente.
- [ ] **Step 6: Fotos.**
  - Dashboard nos 4 estados: em licença, janela, volta marcada, jogo de volta.
  - Desafios com o selo.
  - Admin → Usuários com "Volta marcada".
  - Histórico de ações.
- [ ] **Step 7: Encerrar.**
  - Restaurar o dump e desligar o app de teste.
  - Ledger: `Task 8: complete`, com o resumo do que foi conferido.
