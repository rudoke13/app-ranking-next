# Histórico de ações do admin + motivo da mudança de posição — Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** registrar toda ação da equipe (quem, quando, o quê, posições que mudaram) e mostrar ao jogador o motivo de cada mudança da própria posição fora do resultado do mês.

**Architecture:** duas tabelas novas (`admin_actions`, `admin_action_positions`). Cada rota grava o registro na mesma transação da ação, lendo as posições antes e depois (`readPositions` + `diffPositions`). Funções puras decidem os textos e os períodos; uma tela nova do admin lista os registros; o Dashboard e o "Por que mudou?" leem as posições registradas do jogador.

**Tech Stack:** Next.js 16 (App Router, webpack), React 19, TypeScript, Prisma 6, Postgres (Supabase), zod, testes `node:test` via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-historico-acoes-design.md`

## Global Constraints

- O jogador nunca vê o nome de outro jogador no motivo: "um jogador acima de você".
- Nunca gravar senha, telefone, e-mail ou data de nascimento. Em dados pessoais, só os nomes dos campos.
- O registro entra na mesma transação da ação; uma ação recusada (4xx/5xx) não registra nada.
- O colaborador só vê ações que tocaram pelo menos uma categoria dele, e dentro delas só as posições das categorias dele.
- Motivo da Ordenação manual: limpo nas pontas, mínimo 5 e máximo 200 caracteres. Mensagem de recusa (422): "Escreva o motivo do ajuste (o jogador vai ver)."
- `membership.position` na edição de usuário: recusa 422 com "Para mudar a posição, use a Ordenação manual."
- Datas exibidas no horário de Brasília (`America/Sao_Paulo`). O servidor roda em UTC.
- Textos em português com acento. Telas novas seguem as cores do tema (sem cor fixa).
- `.env` é produção: nunca usar em teste ou build. Escrita só no Postgres descartável (`ranking-fluxo-teste`, localhost:55432/ranking_teste). Em produção, só leitura até o ok do usuário.

## Review Focus

1. Uma ação recusada no meio (ex.: troca de categoria para categoria onde o jogador já está → 422) não deixa registro. Teste no fluxo da Task 9.
2. Um colaborador pedindo `ranking_id` de outra categoria na tela do histórico recebe 403. As posições de outra categoria não aparecem dentro de uma troca de categoria. Teste na Task 7 (função de filtro) e no fluxo da Task 9.
3. Um jogador em duas categorias vê, no Dashboard, só as mudanças da categoria do cartão. Teste na Task 8 (`openPeriodBlock` recebe só as mudanças daquela categoria; o loader filtra por `ranking_id`).
4. Motivo só com espaços ("     ") na Ordenação manual → 422. Teste na Task 2 (`cleanReason`).
5. Categoria sem nenhum Salvar ainda (primeiro mês): o período não tem começo e o Dashboard não quebra. Teste na Task 8 (`openPeriodBlock` com `lastSave: null`).

---

### Task 1: Tabelas novas

**Files:**
- Create: `prisma/admin_actions.sql`
- Modify: `prisma/schema.prisma` (dois models novos no fim, antes dos enums)

**Interfaces:**
- Produces:
  - `admin_actions`: `id`, `created_at`, `actor_id`, `action`, `ranking_id`, `ranking_ids`, `round_month`, `target_user_id`, `challenge_id`, `round_id`, `reason`, `details`, `undated`.
  - `admin_action_positions`: `id`, `action_id`, `ranking_id`, `user_id`, `from_position`, `to_position`.

- [ ] **Step 1: Escrever `prisma/admin_actions.sql`.** Idempotente, no estilo de `prisma/removal_requests.sql`.
  - `admin_actions`:
    - `id` SERIAL PK
    - `created_at` TIMESTAMP(3) NOT NULL DEFAULT now()
    - `actor_id` INTEGER NULL, FK users ON DELETE SET NULL
    - `action` TEXT NOT NULL
    - `ranking_id` INTEGER NULL, FK rankings ON DELETE SET NULL
    - `ranking_ids` INTEGER[] NOT NULL DEFAULT '{}'
    - `round_month` DATE NULL
    - `target_user_id` INTEGER NULL, FK users ON DELETE SET NULL
    - `challenge_id` INTEGER NULL e `round_id` INTEGER NULL, sem FK
    - `reason` TEXT NULL
    - `details` JSONB NULL
    - `undated` BOOLEAN NOT NULL DEFAULT false
    - índices: (created_at), (ranking_id, created_at), (target_user_id)
  - `admin_action_positions`:
    - `id` SERIAL PK
    - `action_id` INTEGER NOT NULL, FK admin_actions ON DELETE CASCADE
    - `ranking_id` INTEGER NOT NULL
    - `user_id` INTEGER NOT NULL
    - `from_position` INTEGER NULL
    - `to_position` INTEGER NULL
    - índices: (user_id, ranking_id), (action_id)
- [ ] **Step 2: Models em `prisma/schema.prisma`.**
  - `admin_actions` e `admin_action_positions` com os campos acima: `ranking_ids Int[]`, `round_month DateTime? @db.Date`, `details Json?`.
  - A relação existe só entre as duas tabelas novas (`positions admin_action_positions[]`).
  - Sem relação com `users` e `rankings`, para não mexer nos models antigos. A FK fica só no SQL.
- [ ] **Step 3: Aplicar no Docker duas vezes (idempotente) e gerar o client.**
  - Run: `docker exec -i ranking-fluxo-teste psql -U postgres -d ranking_teste -v ON_ERROR_STOP=1 < prisma/admin_actions.sql` (2x) e depois `npx prisma generate`.
  - Expected: as duas execuções sem erro; o client é gerado.
- [ ] **Step 4: Tipos.** Run: `npx tsc --noEmit -p .`. Expected: nenhum erro fora de `.next/`.
- [ ] **Step 5: Commit** — `git add prisma/admin_actions.sql prisma/schema.prisma && git commit -m "Banco: tabelas do histórico de ações"`

### Task 2: Núcleo do registro

**Files:**
- Create: `src/lib/domain/admin-log.ts`, `src/lib/domain/admin-log.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const ADMIN_ACTIONS: readonly [
    // Jogadores
    "user_created", "member_added", "member_removed", "member_moved", "license_on", "license_off",
    "removal_approved", "removal_rejected", "blue_point_set", "access_set", "account_deactivated",
    "account_reactivated", "role_changed", "collaborator_rankings_changed", "temp_password", "profile_changed",
    // Desafios
    "challenge_created", "challenge_result", "challenge_edited", "challenge_cancelled", "challenge_deleted", "pending_unlocked",
    // Ranking e rodadas
    "manual_order", "month_saved", "month_closed", "month_restored", "rounds_programmed", "round_edited", "round_opened", "round_deleted",
    // Configurações
    "category_created", "category_edited", "settings_changed",
  ]
  export type AdminActionCode = (typeof ADMIN_ACTIONS)[number]
  export type ActionGroup = "players" | "challenges" | "ranking" | "settings"
  export function actionGroup(code: AdminActionCode): ActionGroup
  export type PositionRow = { rankingId: number; userId: number; from: number | null; to: number | null }
  export type PositionMap = Map<string, number | null> // chave `${rankingId}:${userId}`; licença = null
  export function diffPositions(before: PositionMap, after: PositionMap): PositionRow[]
  export function cleanReason(value: unknown): string | null
  export const REASON_REQUIRED_MESSAGE = "Escreva o motivo do ajuste (o jogador vai ver)."
  export const POSITION_EDIT_REFUSED_MESSAGE = "Para mudar a posição, use a Ordenação manual."
  export async function readPositions(client: Prisma.TransactionClient, rankingIds: number[]): Promise<PositionMap>
  export async function roundMonthFor(client: Prisma.TransactionClient, rankingId: number): Promise<Date | null>
  export type LogInput = {
    action: AdminActionCode; actorId: number | null; rankingId?: number | null; rankingIds?: number[]
    targetUserId?: number | null; challengeId?: number | null; roundId?: number | null
    reason?: string | null; details?: Prisma.InputJsonValue; positions?: PositionRow[]
    undated?: boolean; roundMonth?: Date | null; at?: Date
  }
  export async function logAction(client: Prisma.TransactionClient, input: LogInput): Promise<number>
  ```

- [ ] **Step 1: Testes que falham** em `admin-log.test.ts`:
  - `diffPositions`: entra só quem mudou; quem sumiu vai para `to: null`; quem apareceu vem de `from: null`. As linhas são ordenadas por `rankingId` e depois por `from ?? to`.
    ```ts
    const before = new Map([["1:10", 18], ["1:11", 19], ["1:12", 20], ["1:13", 1]])
    const after = new Map([["1:10", null], ["1:11", 18], ["1:12", 19], ["1:13", 1]])
    assert.deepEqual(diffPositions(before, after), [
      { rankingId: 1, userId: 10, from: 18, to: null },
      { rankingId: 1, userId: 11, from: 19, to: 18 },
      { rankingId: 1, userId: 12, from: 20, to: 19 },
    ])
    ```
  - Uma chave ausente em um dos lados conta como `null`; `diffPositions(new Map([["2:5", 3]]), new Map())` → `[{ rankingId: 2, userId: 5, from: 3, to: null }]`.
  - `cleanReason`:
    - `"  troca combinada  "` → `"troca combinada"`;
    - `"     "` → `null` (Review Focus 4);
    - `"abc"` → `null`;
    - um texto de 201 caracteres → `null`;
    - `42` → `null`.
  - `actionGroup`: `"license_on"` → players; `"challenge_deleted"` → challenges; `"round_opened"` → ranking; `"settings_changed"` → settings. Cada código de `ADMIN_ACTIONS` tem um grupo.
- [ ] **Step 2: Rodar e ver falhar.** Run: `npx tsx --test src/lib/domain/admin-log.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implementar.**
  - `readPositions`: lê `ranking_memberships` dos `rankingIds`. Suspenso → `null`; ativo → `position`.
  - `roundMonthFor`: o `reference_month` da rodada `open` da categoria. Sem rodada aberta, o maior `round_month` com foto `end`; sem nada, `null`.
  - `logAction`:
    - cria `admin_actions` com `ranking_ids` = união de `rankingIds`, `rankingId` e os `rankingId` das `positions`;
    - usa `roundMonth ?? roundMonthFor(rankingId)` quando há `rankingId`;
    - cria as `admin_action_positions` com `createMany`;
    - devolve o id.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Histórico: núcleo do registro (posições antes/depois, motivo)"`

### Task 3: Textos da tela do admin

**Files:**
- Create: `src/lib/ui/admin-action-text.ts`, `src/lib/ui/admin-action-text.test.ts`

**Interfaces:**
- Consumes: `AdminActionCode`, `PositionRow` (Task 2).
- Produces:
  ```ts
  export type ActionTextInput = {
    action: AdminActionCode; details: Record<string, unknown> | null; reason: string | null
    target: string | null; ranking: string | null; challengeId: number | null
    roundMonth: string | null // "2026-11"
    nameOf: (userId: number) => string
  }
  export function describeAdminAction(input: ActionTextInput): { title: string; lines: string[] }
  export function positionsSummary(rows: PositionRow[]): string | null
  ```

- [ ] **Step 1: Testes que falham.**
  - `positionsSummary` com 51 linhas de −1 (19→18 … 69→68), 23 de −2 (71→69 … 93→91) e o alvo 18→null deve devolver `"51 jogadores subiram 1 (19º a 69º) · 23 jogadores subiram 2 (71º a 93º)"`.
    - O alvo (vindo de ou indo para `null`) não entra na conta.
    - Os grupos são por diferença, e a faixa é a das posições de antes.
    - Uma linha só usa o singular: "1 jogador desceu 1 (13º)".
    - Sem linhas → `null`.
  - `describeAdminAction`:
    - `license_on` com `target: "Fulano"` e `details: { from: 18 }` → título `"Licença: Fulano entrou em licença (estava em 18º)"`.
    - `challenge_result` com `details: { challengerId: 1, challengedId: 2, before: "6/4 6/3", after: "6/4 3/6 10/8" }`, `challengeId: 812` e `nameOf` → título `"Placar editado · desafio #812 Ana × Bia"` e linha `"antes 6/4 6/3 → depois 6/4 3/6 10/8"`.
      - Com `before: null`, o título é `"Placar lançado · …"` e a linha é `"placar 6/4 6/3"`.
    - `manual_order` com `details: { phase: "after_save" }`, `roundMonth: "2026-11"` e `reason: "troca combinada"` → título `"Ordenação manual depois do Salvar · novembro/2026"` e linha `"Motivo: troca combinada"`.
    - `round_opened` → `"Rodada de fevereiro/2027 abriu"`.
    - `profile_changed` com `details: { fields: ["phone", "email"] }` → `"Dados alterados: Fulano (telefone, e-mail)"`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `npx tsx --test src/lib/ui/admin-action-text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar.** Títulos (o alvo vem de `target`; o mês é `monthLabel` sem o "de"):

  | código | título | linhas |
  |---|---|---|
  | user_created | Cadastro: {alvo} | — |
  | member_added | Entrou na categoria: {alvo} (em {to}º) | — |
  | member_removed | Saída da categoria: {alvo} (estava em {from}º) | — |
  | member_moved | Troca de categoria: {alvo} ({fromRanking} → {toRanking}) | — |
  | license_on / license_off | Licença: {alvo} entrou em licença (estava em {from}º) / Licença: {alvo} voltou (em {to}º) | — |
  | removal_approved / removal_rejected | Pedido de saída aprovado / recusado: {alvo} | — |
  | blue_point_set / access_set | Ponto azul marcado/desmarcado: {alvo} / Desafio de acesso marcado/desmarcado: {alvo} (pelo `details.value`) | — |
  | account_deactivated / account_reactivated | Conta desativada / reativada: {alvo} | — |
  | role_changed | Função: {alvo} ({antes} → {depois}) | — |
  | collaborator_rankings_changed | Categorias do colaborador: {alvo} | — |
  | temp_password | Senha provisória gerada: {alvo} | — |
  | profile_changed | Dados alterados: {alvo} ({campos em português}) | — |
  | challenge_created | Desafio criado · #{id} {A} × {B} | — |
  | challenge_result | Placar lançado/editado · desafio #{id} {A} × {B} | antes → depois |
  | challenge_edited | Desafio editado · #{id} {A} × {B} | um "campo: antes → depois" por campo |
  | challenge_cancelled / challenge_deleted | Desafio cancelado / excluído · #{id} {A} × {B} | situação e placar no excluído |
  | pending_unlocked | Pendentes destravados: {alvo} ({n} desafios) | — |
  | manual_order | Ordenação manual antes/depois do Salvar · {mês} | Motivo: … |
  | month_saved | Salvar · {mês} | "{n} W.O. automáticos" se houver |
  | month_closed / month_restored | Fechar mês · {mês} / Restaurar · {mês} | — |
  | rounds_programmed | Rodadas programadas: {meses} | — |
  | round_edited | Datas da rodada editadas · {mês} | "e {n} seguintes empurradas" |
  | round_opened / round_deleted | Rodada de {mês} abriu / Rodada programada excluída · {mês} | — |
  | category_created / category_edited | Categoria criada / editada: {nome} | campos alterados |
  | settings_changed | Configurações do app alteradas ({campos}) | — |

  Nomes dos campos: first_name "nome", last_name "sobrenome", nickname "apelido", email "e-mail", phone "telefone", birth_date "nascimento", avatarUrl "foto".
- [ ] **Step 4: Rodar e ver passar.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Histórico: textos da tela do admin"`

### Task 4: Jogadores (usuários, saída, troca de categoria)

**Files:**
- Create: `src/lib/domain/user-patch-actions.ts`, `src/lib/domain/user-patch-actions.test.ts`
- Modify:
  - `src/app/api/admin/users/[id]/route.ts`: o PATCH inteiro; a troca de categoria em ~661-690; `player_ranking_ids` em ~757-805.
  - `src/app/api/admin/users/route.ts`: o POST, por volta da linha 229.
  - `src/lib/domain/removal-requests.ts`: `approveRemovalRequest` (173) e `rejectRemovalRequest` (223), recebendo `actorId`, que já recebem.

**Interfaces:**
- Consumes: `readPositions`, `diffPositions`, `logAction`, `POSITION_EDIT_REFUSED_MESSAGE` (Task 2).
- Produces:
  ```ts
  export type UserState = {
    role: string; active: boolean; profile: Record<string, string | null> // só para comparar; não vai para o registro
    collaboratorRankingIds: number[]
    memberships: Array<{ rankingId: number; suspended: boolean; bluePoint: boolean; access: boolean }>
  }
  export type PlannedAction = { action: AdminActionCode; rankingId: number | null; details?: Record<string, unknown> }
  export function userPatchActions(before: UserState, after: UserState, opts: { tempPassword: boolean; movedFrom: number | null }): PlannedAction[]
  export const POSITION_ACTION_PRIORITY: AdminActionCode[] // member_moved, member_removed, license_on, license_off, account_deactivated, account_reactivated, member_added
  ```

- [ ] **Step 1: Testes que falham** (`user-patch-actions.test.ts`):
  - Nada mudou → `[]`. É o caso do formulário do Ranking que manda as flags iguais.
  - `suspended` false→true na categoria 1 → `[{ action: "license_on", rankingId: 1 }]`; true→false → `license_off`.
  - `bluePoint` mudou → `blue_point_set` com `details: { value: true }`; `access` mudou → `access_set`.
  - A categoria 1 sumiu e a 2 apareceu numa PATCH com `move` → `member_moved`, `rankingId: 2`, `details: { fromRankingId: 1, toRankingId: 2 }`. O `opts.movedFrom` diferencia a troca de uma saída seguida de entrada.
  - A categoria sumiu sem move → `member_removed`; a categoria apareceu → `member_added`.
  - `active` true→false → `account_deactivated` (`rankingId: null`); `role` mudou → `role_changed` com `details: { from, to }`.
  - `profile.phone` mudou → `profile_changed` com `details: { fields: ["phone"] }`, sem valores. Assert com `JSON.stringify(result)` sem conter o telefone novo.
  - `tempPassword: true` → `temp_password`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `npx tsx --test src/lib/domain/user-patch-actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar `userPatchActions`.** Uma entrada por mudança, nesta ordem: conta, função, perfil, senha, categorias do colaborador, depois as categorias em ordem de id.
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Ligar nas rotas.**
  - **PATCH `/api/admin/users/[id]`:**
    - recusa `membership.position` com 422 (`POSITION_EDIT_REFUSED_MESSAGE`) antes de tudo;
    - dentro da transação existente, lê `UserState` e `readPositions` de todas as categorias tocadas (as do usuário antes e depois, mais `move_to_ranking_id`) no começo, e de novo no fim;
    - chama `userPatchActions` e grava cada ação com `logAction`;
    - o diff das posições vai inteiro para a primeira ação, conforme `POSITION_ACTION_PRIORITY`;
    - `targetUserId` = o usuário;
    - as ações sem categoria (conta, função, perfil, senha) levam `rankingIds` = as categorias do jogador antes.
    - O caminho sem transação (só dados do usuário, por volta da linha 545-566) passa a rodar numa transação para gravar o registro.
  - **R6:**
    - Na troca de categoria, se o jogador estava ativo com posição, quem está abaixo na categoria antiga (não suspenso) recebe −1.
    - Na nova categoria, `position` = maior posição + 1, e não `null`.
    - Em `player_ranking_ids`, as remoções usam `removeRankingMembership`, que fecha o buraco, no lugar de `deleteMany`.
  - **POST `/api/admin/users`:** `user_created` e um `member_added` por categoria. As posições vêm do diff.
  - **`approveRemovalRequest`:** `removal_approved` com o diff da categoria. **`rejectRemovalRequest`:** `removal_rejected`, dentro de uma transação.
- [ ] **Step 6: Suíte, tipos e lint.**
  - Run: `npm test 2>&1 | tail -5 && npx tsc --noEmit -p . && npx eslint src`
  - Expected: tudo verde.
- [ ] **Step 7: Commit** — `git commit -m "Histórico: ações sobre jogadores; troca de categoria fecha o buraco; posição direta recusada"`

### Task 5: Desafios

**Files:**
- Modify:
  - `src/app/api/challenges/route.ts`: o POST; a transação fica por volta da linha 1154.
  - `src/app/api/challenges/[id]/route.ts`: o PATCH (248) e o DELETE (275-329).
  - `src/app/api/challenges/[id]/result/route.ts`: a transação (173).
  - `src/app/api/challenges/[id]/cancel/route.ts`: a transação (70).
  - `src/app/api/admin/users/[id]/challenge-lock/route.ts`: `cancel_pending` (277) e `delete_challenge` (351).
- Create: `src/lib/domain/challenge-log.ts`, `src/lib/domain/challenge-log.test.ts`

**Interfaces:**
- Consumes: `logAction` (Task 2).
- Produces:
  ```ts
  export function isStaffActingForOthers(input: { staff: boolean; actorId: number; challengerId: number; challengedId: number }): boolean
  export function scoreText(row: { challenger_games: number | null; challenged_games: number | null; challenger_tiebreak: number | null; challenged_tiebreak: number | null; challenger_walkover: boolean; challenged_walkover: boolean }): string | null
  ```
  O `scoreText` reusa o formato que o histórico já usa, se houver função pronta em `src/lib/domain/player-history.ts`; a ruling vai para o ledger.

- [ ] **Step 1: Testes que falham.**
  - `isStaffActingForOthers`:
    - staff e não participante → true;
    - staff e participante → false (o jogo é dele);
    - não staff → false.
  - `scoreText`: os três casos — placar com tiebreak, W.O. de um lado e W.O. duplo ("W.O. duplo").
- [ ] **Step 2: Ver falhar.** Run: `npx tsx --test src/lib/domain/challenge-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar e ver passar.**
- [ ] **Step 4: Ligar nas rotas.** Só registra quando `isStaffActingForOthers`, menos no DELETE e no challenge-lock, que são sempre do admin.
  - POST → `challenge_created`.
  - result → `challenge_result` com `details: { challengerId, challengedId, before: scoreText(antes) | null, after: scoreText(depois) }`.
  - PATCH → `challenge_edited` com `details.changes: [{ field, before, after }]`, só com os campos que mudaram.
  - cancel → `challenge_cancelled`.
  - DELETE → passa a rodar numa transação. O registro `challenge_deleted` é gravado ANTES do delete, com `details: { challengerId, challengedId, status, scheduledFor, score, roundId }`.
  - challenge-lock: `cancel_pending` → `pending_unlocked` com `details: { challengeIds }` (o `db.$transaction([...])` vira uma transação interativa); `delete_challenge` → `challenge_deleted`.
  - Todos com `rankingId` = a categoria do desafio e `challengeId`.
- [ ] **Step 5: Suíte, tipos e lint.** Expected: verde.
- [ ] **Step 6: Commit** — `git commit -m "Histórico: ações da equipe nos desafios"`

### Task 6: Ranking, rodadas e configurações (com o motivo da Ordenação manual)

**Files:**
- Modify:
  - `src/app/api/admin/rankings/[id]/reorder/route.ts`: tudo dentro de uma transação, com `reason` obrigatório.
  - `src/lib/domain/round-actions.ts`:
    - `saveMonth`: grava `month_saved` dentro da transação; o diff envolve `applyMembershipPositions`; `details: { month, autoWalkovers: [ids] }`.
    - `restoreMonth`: `month_restored`.
    - `closeRound`: `rounds.updateMany` e a limpeza do acesso numa transação, com um `month_closed` por categoria.
    - Todos recebem `actorId`.
  - `src/app/api/admin/rankings/[id]/restore/route.ts`: passa o `actorId`.
  - `src/lib/domain/round-lifecycle.ts`: `openDueRounds` grava `round_opened` com `actorId: null` na transação; `openRoundNow(roundId, now, actorId)` grava com o ator.
  - `src/app/api/admin/rounds/route.ts` → `rounds_programmed`; `src/app/api/admin/rounds/[id]/route.ts` → `round_edited` (`details: { updatedIds, days }`) e `round_deleted`, este numa transação; `src/app/api/admin/rounds/[id]/open/route.ts` passa o ator.
  - `src/app/api/admin/rankings/route.ts` → `category_created`; `src/app/api/admin/rankings/[id]/route.ts` → `category_edited` (`details.changes`); `src/app/api/admin/app-settings/route.ts` → `settings_changed` (`details: { fields }`, só os nomes).
  - `src/components/ranking/RankingList.tsx`: "Salvar ordem" (por volta de 1543 e 2023-2056).
- Test: `src/lib/ui/admin-rounds-screens.test.ts` (teste de código-fonte, no mesmo estilo).

**Interfaces:**
- Consumes: `cleanReason`, `REASON_REQUIRED_MESSAGE`, `readPositions`, `diffPositions`, `logAction` (Task 2).
- Produces:
  - o corpo da Ordenação manual passa a ser `{ orderedUserIds, referenceMonth?, reason: string }`;
  - `manual_order` é gravado com `details: { phase: "before_save" | "after_save", month }` e `roundMonth` = o mês da ordem.

- [ ] **Step 1: Teste de fonte que falha** (em `admin-rounds-screens.test.ts`):
  - `RankingList.tsx` contém `"Motivo do ajuste"` e manda `reason` no corpo do `/reorder`;
  - `reorder/route.ts` contém `REASON_REQUIRED_MESSAGE` e `$transaction`.
- [ ] **Step 2: Ver falhar.** Run: `npx tsx --test src/lib/ui/admin-rounds-screens.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
  - A rota valida `cleanReason(body.reason)`. Sem motivo: 422 com `REASON_REQUIRED_MESSAGE` e nada gravado.
  - Na tela, "Salvar ordem" abre `dialog.prompt`:
    - título "Motivo do ajuste";
    - descrição "O jogador vai ver este motivo.";
    - `validate` com mínimo de 5 caracteres;
    - cancelar não envia nada.
- [ ] **Step 4: Ligar os registros** das outras rotas listadas em Files.
- [ ] **Step 5: Suíte, tipos e lint.** Expected: verde.
- [ ] **Step 6: Commit** — `git commit -m "Histórico: ranking, rodadas e configurações; motivo obrigatório na Ordenação manual"`

### Task 7: Tela "Histórico de ações"

**Files:**
- Create:
  - `src/lib/domain/admin-actions-query.ts` e `src/lib/domain/admin-actions-query.test.ts`
  - `src/app/api/admin/actions/route.ts`
  - `src/app/(app)/admin/historico/page.tsx`
- Modify:
  - `src/proxy.ts`: inclui `"/admin/historico"` em `collaboratorAllowed`.
  - `src/app/(app)/admin/usuarios/page.tsx`: botão "Histórico de ações" ao lado de "Rodadas", visível para a equipe.

**Interfaces:**
- Consumes: `describeAdminAction`, `positionsSummary` (Task 3); `actionGroup` (Task 2).
- Produces:
  ```ts
  export function visibleRankingFilter(input: { role: "admin" | "collaborator"; allowed: number[]; requested: number | null }):
    | { ok: true; rankingIds: number[] | null } // null = todas (admin)
    | { ok: false; status: 403 }
  export function visiblePositions<T extends { rankingId: number }>(rows: T[], allowed: number[] | null): T[]
  export type AdminActionItem = {
    id: number; at: string; undated: boolean; actor: string | null // "Carlos (admin)"; null = Automático
    ranking: string | null; title: string; lines: string[]; positionsSummary: string | null
    positions: Array<{ ranking: string; player: string; from: number | null; to: number | null }>
  }
  // GET /api/admin/actions?ranking_id=&month=YYYY-MM&group=&before=<id> → { ok: true, data: { items: AdminActionItem[]; nextBefore: number | null; rankings: Array<{ id: number; name: string }> } }
  ```

- [ ] **Step 1: Testes que falham** (`admin-actions-query.test.ts`):
  - admin sem `requested` → `{ ok: true, rankingIds: null }`;
  - admin com `requested: 3` → `[3]`;
  - colaborador sem `requested` → `allowed`;
  - colaborador com `requested` fora de `allowed` → `{ ok: false, status: 403 }` (Review Focus 2);
  - `visiblePositions` com `allowed: [1]` tira as linhas da categoria 2; com `null`, mantém tudo.
- [ ] **Step 2: Ver falhar.** Run: `npx tsx --test src/lib/domain/admin-actions-query.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar a função e a rota.**
  - A rota é só da equipe.
  - O mês padrão é o mês atual de Brasília (`appMonthOf(new Date())`), e o intervalo vem de `appMonthRange`.
  - O colaborador só vê linhas em que `ranking_ids && allowed`.
  - O `group` filtra pelos códigos daquele grupo.
  - A lista vai dos mais novos para os mais antigos, 50 por vez, com o cursor `before`.
  - Os nomes vêm de `users`.
- [ ] **Step 4: Tela.**
  - Filtros Categoria, Mês e Tipo, e a lista no desenho do spec.
  - "Ver posições" abre e fecha a lista de posições; "Carregar mais".
  - `undated` aparece como "Registrado depois · sem data".
- [ ] **Step 5: Suíte, tipos e lint.** Expected: verde.
- [ ] **Step 6: Commit** — `git commit -m "Histórico: tela de consulta para a equipe"`

### Task 8: O que o jogador vê (Dashboard e "Por que mudou?")

**Files:**
- Create:
  - `src/lib/domain/position-log.ts` e `src/lib/domain/position-log.test.ts`
  - `src/lib/domain/position-log-loader.ts`
- Modify:
  - `src/lib/domain/dashboard-player-loader.ts` e `src/lib/domain/dashboard-player.ts`: campo `positionLog`.
  - `src/components/dashboard/PlayerDashboard.tsx`: bloco abaixo do "Ver por quê".
  - `src/lib/ui/position-change-text.ts`: `describePositionChange` aceita `logged`.
  - `src/app/api/rankings/[id]/players/[userId]/history/route.ts`, `src/components/ranking/PositionChangeDetails.tsx` e `src/components/history/PlayerHistory.tsx`: mostram "Antes de a rodada começar".

**Interfaces:**
- Consumes: `AdminActionCode` (Task 2).
- Produces:
  ```ts
  export type LoggedChange = {
    at: Date; undated: boolean; action: AdminActionCode; isTarget: boolean
    from: number | null; to: number | null; reason: string | null
    ownMonth: string | null // "2026-11": manual_order depois do Salvar e month_restored pertencem a esse mês
  }
  export type SaveMark = { month: string; savedAt: Date } // hora da foto de fim
  export function changeLineText(change: LoggedChange): string | null // null = não aparece para o jogador
  export function periodMonthOf(change: LoggedChange, saves: SaveMark[]): string | null // null = período aberto
  export function openPeriodBlock(input: {
    lastSave: { month: string; endPosition: number | null } | null
    current: number | null; changes: LoggedChange[]; saves: SaveMark[]
  }): { title: string; lines: string[] } | null
  export function monthPeriodLines(input: { month: string; startPhotoAt: Date | null; changes: LoggedChange[]; saves: SaveMark[] }):
    { beforeRound: string[]; duringRound: string[] }
  export async function loadPositionLog(rankingId: number, userId: number): Promise<{ changes: LoggedChange[]; saves: SaveMark[]; startPhotos: Map<string, Date> }>
  ```

- [ ] **Step 1: Testes que falham** (`position-log.test.ts`). As datas ficam em UTC e as horas são escolhidas para cair no mesmo dia em Brasília.
  - **`changeLineText`:**
    - outro jogador, `license_on` 19→18 em 05/12 → `"05/12 · subiu 1 (19º → 18º) · licença de um jogador acima de você"`;
    - o alvo, `license_on` 18→null → `"05/12 · Você entrou em licença (estava em 18º)"`;
    - `license_off` 13→14 → `"… · desceu 1 (13º → 14º) · volta da licença de um jogador"`;
    - `member_removed`, `removal_approved` e `member_moved`, para os outros → "saída de um jogador acima de você";
    - `account_deactivated`: o alvo vê `null` e os outros "um jogador acima de você ficou inativo";
    - `manual_order` com o motivo "troca combinada" → "… · ajuste da administração: troca combinada";
    - `member_added` do alvo null→20 → "05/12 · Você entrou no ranking em 20º";
    - `month_saved`, `month_closed` e `month_restored` → `null`;
    - `undated: true` → sem a data e sem o " · " inicial: `"subiu 1 (19º → 18º) · licença de um jogador acima de você"`.
  - **`periodMonthOf`**, com saves de out em 2026-11-01 e de nov em 2026-12-01:
    - uma mudança em 15/11 → `"2026-11"`;
    - uma em 05/12 → `null` (aberto);
    - uma em 05/12 com `ownMonth: "2026-11"` → `"2026-11"`.
  - **`openPeriodBlock`:**
    - `lastSave` de nov com `endPosition` 19, `current` 18 e uma linha de licença → título `"Depois de novembro: subiu 1 (19º → 18º)"` e 1 linha;
    - com `current` 17 e a mesma linha → as linhas terminam com `"Outra mudança sem registro"`;
    - com uma linha de +1 e outra de −1 e `current` 19 → título `"Depois de novembro: mesma posição (19º)"`;
    - com `current` null (licença) e a linha do alvo → título `"Depois de novembro: em licença"`;
    - sem linhas e sem diferença → `null`;
    - com `lastSave: null` e uma linha → título `"Mudanças na sua posição"`, sem a checagem de soma (Review Focus 5);
    - quem passa só as mudanças da categoria A não vê as da B: o loader filtra, e o teste garante que `openPeriodBlock` usa só o que recebe (Review Focus 3).
  - **`monthPeriodLines`:** com o Salvar de out em 01/11, a foto de início de nov em 05/11 e o Salvar de nov em 01/12:
    - uma licença em 03/11 → `beforeRound`;
    - uma em 10/11 → `duringRound`;
    - uma em 05/12 → nenhum dos dois.
- [ ] **Step 2: Ver falhar.** Run: `npx tsx --test src/lib/domain/position-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar e ver passar.**
  - O período de M vai de (o Salvar anterior a M, ou o começo) até o Salvar de M, com o fim incluído.
  - O `ownMonth` decide sozinho quando existe.
  - O mês do título é `monthLabel(month).split(" de ")[0]`.
- [ ] **Step 4: Loader e ligação.**
  - **`loadPositionLog`:**
    - pega as linhas de `admin_action_positions` do usuário na categoria, junto com a ação;
    - `isTarget` = `target_user_id === userId`;
    - `ownMonth` = `details.month` quando a ação é `manual_order` com `phase: "after_save"` ou `month_restored`;
    - `saves` = o menor `created_at` das fotos `end` de cada mês da categoria;
    - `startPhotos` = o menor `created_at` das fotos `start` de cada mês.
  - **Dashboard:** `positionLog = openPeriodBlock(...)`, com `lastSave` = o último mês com foto de fim e `endPosition` = a posição do jogador nessa foto.
  - **Histórico:** para cada mês com `positionChange`, `monthPeriodLines`. O `describePositionChange(change, { ...context, logged })`:
    - acrescenta as linhas de `duringRound` ao `own`;
    - troca o texto genérico só quando há linhas registradas;
    - devolve `beforeRound` num campo novo de `PositionChangeText`.
  - **Componentes:** o grupo "Antes de a rodada começar" aparece quando existe.
  - Os testes atuais de `position-change-text.test.ts` continuam passando sem `logged`.
- [ ] **Step 5: Suíte, tipos e lint.** Expected: verde.
- [ ] **Step 6: Commit** — `git commit -m "Jogador: motivo das mudanças de posição no Dashboard e no Por que mudou?"`

### Task 9: Conferência no app rodando (banco descartável)

**Files:**
- Create (fora do repo): `<scratchpad>/fluxo-historico.mts`

- [ ] **Step 1: Build com env falso e cópia sem `.env`**, como nas obras anteriores. Subir na porta 3100 com `TZ=UTC` e o Postgres descartável.
- [ ] **Step 2: Fluxo pela API.** Cada item confere as linhas em `admin_actions` e `admin_action_positions` direto no Docker:
  - licença e volta: o diff tem o alvo e quem está abaixo;
  - troca de categoria: o diff tem as duas categorias, e a categoria antiga fica sem buraco;
  - troca para uma categoria onde o jogador já está → 422 e nenhuma linha nova (Review Focus 1);
  - `membership.position` → 422;
  - Ordenação manual sem motivo → 422 e nada gravado; com motivo → `manual_order` com `reason`;
  - placar editado pelo admin → `challenge_result` com antes e depois;
  - exclusão de desafio → `challenge_deleted` continua existindo depois do delete;
  - Salvar → `month_saved`, e o Dashboard do jogador não mostra linhas do Salvar;
  - colaborador: `GET /api/admin/actions?ranking_id=<de outro>` → 403; na troca de categoria, ele não vê as posições da outra.
  - Esperado: todos ok.
- [ ] **Step 3: Fotos.**
  - Tela do histórico (admin, claro e escuro).
  - Dashboard com o bloco "Depois de …" (jogador, celular).
  - "Por que mudou?" com "Antes de a rodada começar".
  - A janela do motivo.
- [ ] **Step 4: Voltar o Docker pelo dump.**

### Task 10: Registro inicial (R7) e produção

**Files:**
- Create (fora do repo): `<scratchpad>/registro-inicial.mts`

- [ ] **Step 1: Script.**
  - Para o Masculino Geral (id 1): a foto de fim de nov/2026, os ativos dessa foto e as posições atuais.
  - Deduz a licença (quem estava ativo no fim e está suspenso agora) e a saída (quem estava ativo no fim e não está mais na categoria).
  - Simula a ordem do fim aplicando a licença e depois a saída. Se o resultado não bater 100% com as posições atuais, recusa.
  - Com `--apply --backup`, grava as duas ações:
    - `license_on` e `member_removed`;
    - `actor_id` null, `undated` true, `details: { backfill: true }`;
    - os diffs de cada passo.
  - Sem `--apply`, só lê.
- [ ] **Step 2: Testar no Docker** com uma cena que reproduz o caso (licença do 18º e saída do 70º). Esperado: grava. Mexendo numa posição a mais, esperado: recusa.
- [ ] **Step 3: Produção, só com o ok do usuário em cada passo:**
  1. criar as tabelas (`prisma/admin_actions.sql`, com a autorização já dada);
  2. rodar a simulação do registro inicial, só lendo;
  3. gravar com backup;
  4. enviar ao main;
  5. o deploy fica com o usuário.
