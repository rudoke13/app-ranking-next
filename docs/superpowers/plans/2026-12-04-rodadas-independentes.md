# Rodadas independentes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** rodadas numeradas e programadas, com período livre, que abrem sozinhas e fecham sem abrir a próxima; todo jogo ligado à rodada em que foi criado.

**Architecture:** regras puras novas em `round-schedule.ts` (nome, datas, decisão de abrir, empurrar) e `round-backfill.ts` (ligar jogos antigos); ciclo de vida com banco em `round-lifecycle.ts`; o mês de um jogo passa a vir de `challenges.round_id → rounds.reference_month` em todo o app (o `challengesInPeriod` muda por dentro e os ~20 chamadores herdam). Sem mudança de estrutura no banco.

**Tech Stack:** Next.js 16, React 19, Prisma 6 / Postgres, Tailwind v4, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-04-rodadas-independentes-design.md` (regras R1–R13, telas, migração, mapa no apêndice).

## Global Constraints

- Sem mudança de estrutura no banco: usar `rounds_status.draft` = programada, `rounds.round_opens_at` = abertura, `rounds.matches_deadline` = encerramento, `challenges.round_id` (relação Prisma `rounds`).
- Nenhuma posição já gravada pode mudar; o conjunto de jogos de cada (categoria, mês) dos meses passados fica igual (exceto os jogos sem rodada, que já não contam hoje).
- Mês de rodada = chave UTC dia 1 (`reference_month`, igual a `ranking_snapshots.round_month`); horários de parede em Brasília (`appWallTime`, `appMonthStart`).
- Textos exatos: "Nª rodada de AAAA · <mês>" (ex.: "1ª rodada de 2027 · fevereiro"; curto "1ª/2027 · fev"); "Sem rodada aberta"; "Próxima: 1ª rodada de 2027 · fevereiro" / "abre em 28/01 às 07:00"; "Nenhuma rodada programada."; "Não há rodada aberta nesta categoria."; botão "Fechar rodada".
- `.env` é produção: nunca em teste/build. Gravar em produção só com ok do usuário em cada passo e backup antes; leituras com `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`.
- Verificação de cada task: `npm test`, `npx tsc --noEmit -p .` (ignorar `.next/`), `npx eslint src`.

## Review Focus

1. Duas aberturas ao mesmo tempo (timer + tela + Fechar rodada) não podem deixar duas rodadas abertas na categoria — Task 3 (trava por categoria + update condicional) e conferência concorrente na Task 9.
2. Categoria sem rodada aberta: nenhum caminho cria desafio (botão do Ranking, Início, POST de jogador ou admin), sem a janela inventada do calendário de hoje — Task 3 (`resolveChallengeWindows` → null) e Task 4 (POST), conferido na Task 9.
3. Meses passados iguais depois de ligar os jogos: mesmo conjunto de jogos por (categoria, mês) — Task 8 (teste de `assignRounds` + script de conferência).
4. Fechar a rodada com a próxima vencida mas com o ponto azul já começado: a próxima fica "atrasada", não abre — Task 1 (teste de `planOpenings`) e Task 9.
5. Jogador remarca para depois do encerramento ou antes da abertura da rodada: recusado; admin muda a data e o jogo continua na mesma rodada — Task 2 (teste de `rescheduleBlockReason`) e Task 4.

---

### Task 1: Regras puras da rodada

**Files:**
- Create: `src/lib/domain/round-schedule.ts`, Test: `src/lib/domain/round-schedule.test.ts`
- Modify: `src/lib/domain/round-actions.ts` (importar `shiftMonth` de round-schedule)

**Interfaces:**
- Produces:
  - `type RoundDates = { opensAt: Date; blueOpensAt: Date; blueClosesAt: Date; freeOpensAt: Date; freeClosesAt: Date; closesAt: Date }`
  - `type ScheduleRound = { id: number; rankingId: number; referenceMonth: string; status: "draft" | "open" | "closed"; dates: RoundDates }`
  - `shiftMonth(value: Date | null | undefined, offset: number): Date | null` (movida de round-actions, mesma conta)
  - `roundNumber(categoryMonths: string[], referenceMonth: string): number`
  - `roundLabel(number: number, referenceMonth: string): string`; `roundShortLabel(number: number, referenceMonth: string): string`
  - `roundDatesProblem(dates: RoundDates): string | null`
  - `planOpenings(rounds: ScheduleRound[], now: Date): { open: number[]; waiting: number[]; late: number[] }`
  - `manualOpenProblem(round: ScheduleRound, others: ScheduleRound[], now: Date): string | null`
  - `shiftRoundDates(dates: RoundDates, days: number): RoundDates`
  - `cascadeShift(rounds: ScheduleRound[], fromRoundId: number, days: number): Array<{ id: number; dates: RoundDates }>`
  - `suggestRoundDates(previous: { referenceMonth: string; dates: RoundDates } | null, referenceMonth: string): RoundDates`
  - `closeAllProblem(categories: Array<{ name: string; openMonth: string | null; saved: boolean }>): string | null`

- [ ] **Step 1:** Testes em `round-schedule.test.ts`:
  - "número da rodada: ordem do mês no ano da categoria" — `roundNumber(["2026-11","2027-02","2027-03","2027-05"], "2027-05")` = 3; `"2027-02"` = 1; mês fora da lista conta pela posição (`"2027-04"` = 3).
  - "nome da rodada" — `roundLabel(1, "2027-02")` = "1ª rodada de 2027 · fevereiro"; `roundShortLabel(10, "2026-11")` = "10ª/2026 · nov".
  - "datas: os textos de hoje, na ordem de hoje" — um caso para cada texto, copiados de `src/app/api/admin/config/route.ts:304-345` ("A rodada deve iniciar antes do ponto azul.", "Encerramento do ponto azul deve ser posterior.", "Desafios livres devem iniciar após o ponto azul.", "Encerramento dos desafios livres deve ser posterior.", "Encerramento da rodada deve ser posterior ao início.", "Desafios livres devem encerrar antes do fim da rodada."); datas válidas → null.
  - "abrir: uma por categoria; espera; atrasada" — categoria 1 com aberta + programada vencida → `waiting`; categoria 2 sem aberta, programada vencida com ponto azul no futuro → `open`; categoria 3 sem aberta, programada vencida com ponto azul já começado → `late`; programada com abertura no futuro → nenhuma lista; duas programadas vencidas na mesma categoria → só a de menor `opensAt` entra.
  - "abrir agora" — com outra aberta → "Feche a rodada aberta desta categoria antes."; ponto azul já começado → "Ajuste as datas antes de abrir: o ponto azul começava em 01/02 às 07:00." (data/hora em Brasília, formato dd/mm e HH:mm); ok → null.
  - "empurrar" — `shiftRoundDates` soma dias a todas as 6 datas; `cascadeShift` devolve só as programadas da mesma categoria depois de `fromRoundId` (por `referenceMonth`), nunca abertas/fechadas.
  - "sugestão de datas" — com anterior de "2027-02" (abre 28/01 07:00 … encerra 28/02 23:59) → "2027-03" vira abre 28/02 07:00 … encerra 28/03 23:59 (mesma conta do `shiftMonth`); sem anterior → as de `scheduleFormDefaults("2027-03")` (roundOpen→opensAt, roundClose→closesAt, blue*, open*).
  - "fechar todas" — meses diferentes → "As categorias estão em rodadas de meses diferentes: <nome> (<mês>)…"; uma sem salvar → o texto de hoje do `closeBlockReason` para não salvo; todas iguais e salvas → null.
- [ ] **Step 2:** `npx tsx --test src/lib/domain/round-schedule.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar. `planOpenings`: por categoria, ignora se há `open`; pega a `draft` de menor `opensAt` com `opensAt <= now`; `blueOpensAt <= now` → late, senão open. `waiting` = categoria com `open` e `draft` vencida. Mover `shiftMonth` de round-actions para cá e importar lá.
- [ ] **Step 4:** → PASS; `npm test`.
- [ ] **Step 5:** Commit "Rodadas: regras puras (nome, datas, abrir, empurrar)".

### Task 2: O jogo pertence à rodada (núcleo)

**Files:**
- Modify: `src/lib/domain/challenge-month.ts`, `src/lib/domain/walkover-penalty.ts:73`, `src/lib/domain/walkover-rules.ts:40-46`, `src/lib/ui/my-challenges.ts:12`
- Test: `challenge-month.test.ts`, `walkover-rules.test.ts`, `my-challenges.test.ts`, `month-ranking.nov-2026.test.ts` (ajustar fixtures)

**Interfaces:**
- Produces:
  - `challengesInPeriod(start: Date, end: Date): Prisma.challengesWhereInput` → `{ rounds: { reference_month: { gte: start, lt: end } } }` (mesma assinatura)
  - `challengeRoundMonth(challenge: { rounds: { reference_month: Date } | null }): Date | null` (substitui `challengeReferenceDate`, que é removida)
  - `rescheduleBlockReason(input: { newScheduledFor: Date; roundOpensAt: Date | null; roundClosesAt: Date | null }): string | null`
  - `resolveChallengeMonthValue(challenge)` e as linhas de `walkoversFromChallenges` passam a usar o mês da rodada (`roundMonth: string` na linha)
  - `isCurrentOrPending` compara `roundMonth` (campo novo do item da API)

- [ ] **Step 1:** Testes:
  - `challengesInPeriod(nov, dez)` → `{ rounds: { reference_month: { gte: nov, lt: dez } } }`.
  - `challengeRoundMonth({ rounds: { reference_month: 2027-02-01Z } })` → a mesma data; `{ rounds: null }` → null.
  - remarcar: antes de `roundOpensAt` → "A nova data fica antes do início da rodada. Se precisar, fale com o admin."; depois de `roundClosesAt` → "A nova data passa do encerramento da rodada. Se precisar, fale com o admin."; dentro → null.
  - W.O.: jogo agendado 30/11/2026 22:00 de Brasília (01/12 01:00 UTC) com rodada "2026-11" conta em novembro (hoje conta em dezembro).
  - my-challenges: jogo de 29/01 com `roundMonth` "2027-02" é da rodada de fevereiro.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementar; ajustar os chamadores de `challengeReferenceDate` (lista: `api/challenges/[id]/route.ts:145,172,184,194,244,345`, `[id]/result/route.ts:101`, `admin/users/[id]/challenge-lock/route.ts:336`, `admin/blue-point-history/route.ts:177`, `blue-point.ts:396`, `walkover-rules.ts:46`, `walkover-penalty.ts:74`) para buscar `rounds: { select: { reference_month: true } }` junto e usar `challengeRoundMonth`.
- [ ] **Step 4:** → PASS; `npm test`; `npx tsc --noEmit -p .`.
- [ ] **Step 5:** Commit "Jogo pertence à rodada: mês do jogo vem da rodada".

### Task 3: Ciclo de vida da rodada (banco)

**Files:**
- Create: `src/lib/domain/round-lifecycle.ts`, Test: `src/lib/domain/round-lifecycle.test.ts` (partes puras e fonte)
- Modify: `src/lib/domain/round-actions.ts` (`closeMonth` → `closeRound`; `rolloverRound` sai; `isOpenMonth`), `src/lib/domain/challenges.ts:72-203` (`resolveChallengeWindows` → `ChallengeWindow | null`), `src/app/api/admin/rankings/[id]/rollover/route.ts`

**Interfaces:**
- Consumes: Task 1 `planOpenings`, `manualOpenProblem`, `closeAllProblem`, `roundNumber`, `roundLabel`.
- Produces:
  - `type OpenRound = { id: number; rankingId: number | null; referenceMonth: Date; opensAt: Date | null; closesAt: Date | null }`
  - `findOpenRound(rankingId: number): Promise<OpenRound | null>` (da categoria, senão geral aberta)
  - `openDueRounds(now: Date, rankingIds?: number[]): Promise<{ opened: number[]; waiting: number[]; late: number[] }>`
  - `openRoundNow(roundId: number, now: Date): Promise<string | null>` (null = abriu; texto = motivo)
  - `closeRound(rankingId: number, referenceMonth: string, actorId: number | null, options: { includeAll?: boolean }): Promise<void>` (mesmas recusas de hoje + `closeAllProblem`; fecha; limpa acesso como hoje; chama `openDueRounds(new Date(), ids)`)
  - `roundStateFor(rankingId: number, now: Date): Promise<{ open: { id: number; referenceMonth: string; label: string } | null; next: { id: number; referenceMonth: string; label: string; opensAt: string; state: "programada" | "esperando" | "atrasada" } | null }>`
  - `roundLabelsFor(rankingId: number): Promise<Map<string, string>>` (mês "YYYY-MM" → `roundLabel`)
  - `ROUND_OPEN_LOCK_NAMESPACE` (número novo, diferente dos de hoje)

- [ ] **Step 1:** Testes: `isOpenMonth` sem rodada aberta → falso (função pura extraída `isOpenMonthValue(openMonth: string | null, month: string): boolean`); "abrir usa trava e update condicional" (teste de fonte: `pg_advisory_xact_lock(CAST(${ROUND_OPEN_LOCK_NAMESPACE}` e `status: "draft"` no `where` do update); `resolveChallengeWindows` sem rodada aberta → null (extrair a escolha pura `pickOpenRound(rankingRound, globalRound)` e testar null/null → null).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementar. Em `openDueRounds`, por categoria: transação com `pg_advisory_xact_lock(ROUND_OPEN_LOCK_NAMESPACE, rankingId)`, reler as rodadas, `planOpenings`, `updateMany({ where: { id, status: "draft" }, data: { status: "open" } })` só se ainda não houver `open` na categoria. `openRoundNow`: mesma trava; abrir antes da data grava `round_opens_at = now` (decisão 8). A rota `rollover` chama `closeRound` e ignora `targetMonth`. Ajustar os 3 chamadores de `resolveChallengeWindows` para o `null` (POST → "Não há rodada aberta nesta categoria." 422; players e dashboard → fase "closed" com a mensagem "Sem rodada aberta").
- [ ] **Step 4:** → PASS; `npm test`; tsc.
- [ ] **Step 5:** Commit "Rodadas: abrir e fechar sem abrir a próxima".

### Task 4: Criar, remarcar, lançar resultado e apagar desafio

**Files:**
- Modify: `src/app/api/challenges/route.ts:683-1130` (POST), `src/app/api/challenges/[id]/route.ts:141-348`, `src/app/api/challenges/[id]/result/route.ts:101-151`, `src/app/api/admin/users/[id]/challenge-lock/route.ts`
- Test: `src/lib/domain/challenge-month.test.ts` (fonte), Docker na Task 9

**Interfaces:**
- Consumes: Task 2 `challengeRoundMonth`, `rescheduleBlockReason`; Task 3 `findOpenRound`, `resolveChallengeWindows` (null).

- [ ] **Step 1:** Teste de fonte "criar desafio grava a rodada aberta": o POST chama `findOpenRound(rankingId)`, recusa com "Não há rodada aberta nesta categoria." e grava `round_id: openRound.id`; as checagens "um por rodada" e "confronto não repete" (fora e dentro da transação) usam `round_id: openRound.id` e não `challengesInPeriod`; o PATCH não grava `round_id`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementar: POST (jogador e admin) exige rodada aberta; `savedMonthBlockReason` pelo mês da rodada; `ensureBaselineSnapshot(rankingId, openRound.referenceMonth)`; ponto azul já usado = desafio da mesma `round_id` criado (`created_at`) dentro da janela azul. PATCH: jogador remarca com `rescheduleBlockReason` usando `round_opens_at`/`matches_deadline` da rodada do jogo; admin livre; sai a lógica de "mudou de mês"; trava de salvo pela rodada do jogo. Resultado e apagar: trava de salvo pela rodada do jogo. challenge-lock: período = rodada aberta (ou a do mês pedido).
- [ ] **Step 4:** → PASS; `npm test`; tsc; eslint.
- [ ] **Step 5:** Commit "Desafios: criados na rodada aberta, remarcados dentro dela".

### Task 5: Leituras pelo mês da rodada

**Files:**
- Modify: `src/app/api/challenges/route.ts:233-586` (GET: filtro, botões de mês salvo, `roundMonth` em cada item), `src/app/api/challenges/months/route.ts:87-111`, `src/app/api/rankings/[id]/players/route.ts:109-142, 514-580`, `src/app/api/rankings/[id]/players/[userId]/history/route.ts:104-354`, `src/app/api/admin/blue-point-history/route.ts:100-178`, `src/lib/domain/walkover-penalty.ts:86-281`, `src/lib/domain/blue-point.ts:322-397`, `src/lib/domain/position-change-loader.ts`, `src/lib/domain/player-history-loader.ts`, `src/lib/domain/dashboard-player-loader.ts`, `src/lib/domain/dashboard-categories-loader.ts`, `src/lib/domain/dashboard-round.ts`, `src/components/dashboard/DashboardCards.tsx:358-651`
- Test: `src/lib/domain/challenge-round-guard.test.ts` (novo)

- [ ] **Step 1:** Teste "nada em src decide o mês do jogo pela data": varre `src/**/*.ts(x)` fora de testes e falha se achar `challengeReferenceDate`, `date_trunc('month', scheduled_for`, `date_trunc('month', c.scheduled_for`, `to_char(scheduled_for`, `to_char(c.scheduled_for`, `date_trunc('month', played_at`, `appMonthOf(item.scheduledFor`, `scheduledFor.slice(0, 7)`.
- [ ] **Step 2:** → FAIL (lista os arquivos).
- [ ] **Step 3:** Implementar: SQL cru com `JOIN rounds r ON r.id = c.round_id` e `r.reference_month`; agrupamentos pelo mês da rodada; itens da API de desafios levam `roundMonth` ("YYYY-MM"); `DashboardCards` usa `roundMonth`.
- [ ] **Step 4:** → PASS; `npm test`; tsc; eslint.
- [ ] **Step 5:** Commit "Telas e cálculos leem o mês da rodada do jogo".

### Task 6: Abertura automática

**Files:**
- Create: `src/lib/domain/round-auto-open.ts`, Test: `src/lib/domain/round-auto-open.test.ts`
- Modify: `src/instrumentation.ts`, `src/app/api/rankings/[id]/players/route.ts`, `src/app/api/dashboard/route.ts`, `src/app/api/challenges/months/route.ts`, `src/app/api/challenges/route.ts` (POST)

**Interfaces:**
- Consumes: Task 3 `openDueRounds`.
- Produces: `shouldRunAutoOpen(lastRunAt: number | null, now: number, intervalMs: number): boolean`; `ensureRoundsOpened(now?: Date): Promise<void>` (no máximo 1 vez a cada 30 s por processo, erros só no log); `startRoundAutoOpen(): void` (timer de 60 s, `unref`).

- [ ] **Step 1:** Testes de `shouldRunAutoOpen` (null → true; 29 s → false; 30 s → true) e de fonte: `instrumentation.ts` chama `startRoundAutoOpen` só com `NEXT_RUNTIME === "nodejs"`; as 4 rotas chamam `ensureRoundsOpened()` antes de ler a rodada.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS; `npm test`; tsc; eslint.
- [ ] **Step 5:** Commit "Rodadas abrem sozinhas na data".

### Task 7: Admin — programar, editar, abrir, fechar

**Files:**
- Modify: `src/lib/domain/admin-rounds-list.ts` (+ teste), `src/app/api/admin/rounds/route.ts` (GET lista; POST programa várias), Create: `src/app/api/admin/rounds/[id]/route.ts` (PATCH datas + empurrar; DELETE só programada), `src/app/api/admin/rounds/[id]/open/route.ts` (POST abrir agora)
- Modify: `src/app/(app)/admin/rodadas/page.tsx` (tela nova), `src/app/(app)/admin/config/page.tsx` (redireciona para `/admin/rodadas`), `src/components/ranking/RankingList.tsx:2060-2205` (painel)

**Interfaces:**
- Consumes: Task 1 (todas), Task 3 `openRoundNow`, `closeRound`, `roundStateFor`.
- Produces: `adminRoundsListData(rounds, viewer, now)` → `{ rounds: Array<AdminRoundItem & { number: number; label: string; state: "programada" | "aberta" | "fechada"; waiting: boolean; late: boolean; dates: Record<keyof RoundDates, string> }>; warnings: string[]; viewer }`.

- [ ] **Step 1:** Testes de `adminRoundsListData`: número e nome; estado em português; aviso de esperando ("Masculino Geral: a 1ª rodada de 2027 (fevereiro) devia abrir em 28/01 às 07:00, mas a 10ª rodada de 2026 ainda está aberta.") e de atrasada ("Master 45+: a 1ª rodada de 2027 está atrasada (o ponto azul começava em 01/02 às 07:00).").
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementar as rotas (só admin; colaborador vê as categorias dele, como hoje): POST recusa mês repetido na categoria ("Já existe a <nome> nesta categoria."), abertura antes da abertura da rodada anterior da categoria ("A rodada não pode abrir antes da anterior."), e `roundDatesProblem`; "todas" = categorias ativas. PATCH: aberta ou programada; `cascade: true` empurra as seguintes com `cascadeShift` pela diferença em dias do encerramento; fechada → 422. Tela: avisos; "Programar rodadas" (categoria ou todas, ano, meses, montar com `suggestRoundDates`, editar cada linha, salvar todas); listas Abertas / Programadas / Fechadas (últimas 12); "Editar datas" com a caixa "Empurrar também a 2ª até a 10ª em +N dias" e as datas novas; "Abrir agora"; "Excluir". Painel do Ranking: "Rodada" com o nome, linha "Próxima: …" ou "Nenhuma rodada programada · Programar", sem "Abrir rodada em", botão "Fechar rodada", link "Programar rodadas" → `/admin/rodadas`.
- [ ] **Step 4:** → PASS; `npm test`; tsc; eslint.
- [ ] **Step 5:** Commit "Admin: programar, editar, abrir e fechar rodadas".

### Task 8: Jogador sem rodada aberta, nomes das rodadas e ligar jogos antigos

**Files:**
- Create: `src/lib/ui/no-round-text.ts` (+ teste), `src/lib/domain/round-backfill.ts` (+ teste)
- Modify: `src/app/api/rankings/[id]/players/route.ts` (`roundState`, rótulos dos meses), `src/app/api/challenges/months/route.ts` (`nextRound`, rótulos), `src/app/api/dashboard/route.ts` + `dashboard-player-loader.ts` (`roundState`), `RankingList.tsx`, `DesafiosClient.tsx`, `src/components/dashboard/*` (aviso e nomes), `player-history-loader.ts` (nomes), `docs/REGULAMENTO-RANKING.md` e a página `/regulamento`

**Interfaces:**
- Consumes: Task 3 `roundStateFor`, `roundLabelsFor`.
- Produces:
  - `noRoundText(next: { label: string; opensAt: string } | null): { title: string; description: string }`
  - `assignRounds(challenges: Array<{ id: number; rankingId: number; scheduledFor: Date; createdAt: Date }>, rounds: Array<{ id: number; rankingId: number | null; referenceMonth: string; status: string; openedAt: Date | null; closedAt: Date | null; saved: boolean }>): Array<{ challengeId: number; roundId: number | null; reason: "month" | "general" | "open_at_creation" | "none" }>`

- [ ] **Step 1:** Testes: `noRoundText({ label: "1ª rodada de 2027 · fevereiro", opensAt: <28/01 07:00 Brasília> })` → `{ title: "Sem rodada aberta", description: "Próxima: 1ª rodada de 2027 · fevereiro, abre em 28/01 às 07:00" }`; `noRoundText(null)` → `{ title: "Sem rodada aberta", description: "Nenhuma rodada programada." }`. `assignRounds`: jogo de nov com rodada de nov da categoria → "month"; mês só com rodada geral → "general"; jogo de dez sem rodada, criado com a rodada de fev aberta e não salva → "open_at_creation" (fev); jogo de mês sem rodada e sem rodada aberta não salva → `null` "none"; mês da data pela virada de Brasília (30/11 22:00 → nov).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementar; telas mostram o aviso (Ranking acima da lista, sem botões de desafio; Início no cartão da rodada; Desafios acima do filtro) e o nome "Nª rodada de AAAA · <mês>" onde hoje aparece só o mês (seletor "Mês" do Ranking, filtro dos Desafios, Início, histórico). Regulamento: seção 2 (rodada com período próprio; jogo da rodada em que foi criado; rodadas numeradas; programar o ano), "Fechar mês" → "Fechar rodada" (não abre a próxima), W.O. "3 no mesmo ano" pelo mês da rodada.
- [ ] **Step 4:** → PASS; `npm test`; tsc; eslint.
- [ ] **Step 5:** Commit "Jogador: aviso sem rodada, nomes das rodadas; ligar jogos antigos (regra)".

### Task 9: Conferência no banco de teste e scripts de produção

- [ ] **Step 1:** Scripts no scratchpad (fora do repo): `ligar-jogos.mts` (usa `assignRounds`; `--apply` só com `--backup <arquivo>`; imprime só ids e contagens), `conferir-meses.mts` (por categoria e mês salvo: conjunto de jogos pela data hoje × pela rodada; W.O. por mês), `fevereiro-programada.mts`.
- [ ] **Step 2:** Docker: rodar `ligar-jogos --apply` e `conferir-meses` (diferença só nos "none"); build com env falso; app de teste; 390px, claro e escuro: programar 2027 (fev–nov); rodada de 28/01 a 28/02 com jogo de 29/01 contando em fevereiro; abertura automática; esperando com a anterior aberta; atrasada ao fechar a anterior com o ponto azul começado; "Ajustar datas e abrir" empurrando as seguintes; sem rodada aberta ninguém desafia (Ranking, Início, POST); duas chamadas de abrir ao mesmo tempo → uma aberta. Fotos. Devolver os dados do Docker.
- [ ] **Step 3:** Produção, só leitura (quando o usuário parar o `next dev`): `conferir-meses` com o `round_id` simulado; datas das rodadas de fevereiro/2027; se elas têm jogo; categoria "Teste". Levar o resultado ao usuário; gravar (ligar jogos, fevereiro programada) só com o ok dele, com backup.
