# Envio 2: telas do admin (bloco 6, sem banco) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar as telas do admin do bloco 6 que não mudam o banco: 6.1, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10 e, da 6.9, a origem do W.O. e o Restaurar desfazendo o W.O. automático.

**Architecture:** Regras e textos novos em funções puras (`src/lib/ui/*`, `src/lib/domain/*`) com teste de comportamento; as telas só usam essas funções. O servidor continua a autoridade: o desafio manual ganha uma consulta "dry_run" que devolve avisos e bloqueios sem criar nada; o W.O. automático é reconhecido pelo último evento do jogo (lido e interpretado no app, nunca filtrado por caminho do JSON).

**Tech Stack:** Next.js 16 (webpack), React 19, TypeScript, Prisma 6 (Postgres/Supabase), zod, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-04-blocos-6-7-design.md` (Parte C; aprovado "Pode seguir"; desenhos em `scratchpad/desenho-b67/desenho-f2..f4.png`).

## Global Constraints

- Nenhuma mudança de estrutura no banco (colunas e tipos de notificação novos são do Envio 3).
- No banco real `challenge_events.payload` e `challenges.penalty_summary` são TEXT: nunca `payload: { path: ... }`; ler o payload e interpretar no app (`eventObject` de `month-flow.ts`).
- Textos em português com acento. `RankingList.tsx` não pode conter "Fechar mês" (`admin-rounds-screens.test.ts`).
- Confirmações pelo `useDialog().confirm({ title, description, confirmLabel, destructive })` de `src/components/app/DialogProvider.tsx`.
- 1 jogo por rodada vale também para o admin; sem rodada aberta ninguém cria desafio.
- Testes: `npx tsx --test <arquivo>`; suíte `npm test`; tipos `npx tsc --noEmit -p .`; `npx eslint src`.
- Teste completo só no Docker `ranking-fluxo-teste` (dump antes, restaurar depois), servidor com TZ=UTC; nunca o `.env`.

## Review Focus

- Jogo que virou W.O. automático e depois teve o resultado corrigido pelo admin (ou lançado depois de um Restaurar): não é mais "automático" e o Restaurar não mexe nele → teste em Task 1.
- Rodada salva sem nenhum W.O. automático: o texto do Restaurar não fala em "0 W.O." → teste em Task 3.
- "Aplicar as mesmas datas" quando outra categoria tem fevereiro aberto, fechado ou não tem a rodada: fica de fora, o app avisa e nada dela muda → teste em Task 4.
- Desafio manual com jogador sem posição (licença) ou sem ponto azul fora da janela: avisos não quebram e não acusam "acima" sem posição → teste em Task 5.
- Filtro de Usuários "sem categoria" junto com uma categoria escolhida, e página além da última depois de filtrar: lista certa, volta para a página 1 → teste em Task 6.

---

### Task 1: W.O. automático reconhecido e desfeito pelo Restaurar (6.9)

**Files:**
- Create: `src/lib/domain/auto-walkover.ts`, `src/lib/domain/auto-walkover.test.ts`
- Modify: `src/lib/domain/month-flow.ts` (exportar `eventObject`), `src/lib/domain/round-actions.ts` (`restoreMonth`, :553-612), `src/lib/ui/admin-action-text.ts` (`month_restored`, :173), `src/lib/ui/admin-action-text.test.ts`

**Interfaces:**
- Produces: `autoWalkoverIdsFromEvents(events: Array<{ id: number; challenge_id: number; created_at: Date | null; payload: unknown }>): Set<number>`; `autoWalkoverChallengeIds(client: Prisma.TransactionClient | typeof db, challengeIds: number[]): Promise<Set<number>>`; `undoAutoWalkoverData(now: Date)` (objeto `data` do `updateMany`).

- [ ] **Step 1: Failing tests** em `auto-walkover.test.ts`:
  - último evento do jogo com `automatic_double_walkover: true` → automático;
  - marca e depois evento `completed` (resultado lançado) → não; marca e depois `automatic_double_walkover_undone: true` → não;
  - payload em texto (`JSON.stringify(...)`) funciona; empate de `created_at` decide pelo `id`;
  - `undoAutoWalkoverData(now)` = `{ status: "scheduled", winner: null, challenger_walkover: false, challenged_walkover: false, played_at: null, result_reported_at: null, updated_at: now }`;
  - forma: `restoreMonth` contém `autoWalkoverChallengeIds(tx,`, `automatic_double_walkover_undone: true` e `autoWalkoversUndone`; o arquivo novo não tem `path:`.
  - `admin-action-text`: `month_restored` com `details.autoWalkoversUndone: [1,2]` mostra a linha "2 W.O. automáticos desfeitos" (1 → "1 W.O. automático desfeito").
- [ ] **Step 2: Run** `npx tsx --test src/lib/domain/auto-walkover.test.ts src/lib/ui/admin-action-text.test.ts` → FAIL
- [ ] **Step 3: Implement.** `autoWalkoverChallengeIds` lê `challenge_events` com `event_type in ["updated","completed"]` dos ids e chama a função pura. No `restoreMonth`, dentro da transação, depois da trava: candidatos = jogos da categoria no período (`challengesInPeriod`), `status: "completed"`, os dois W.O.; para cada automático, `updateMany({ where: { id, status: "completed", challenger_walkover: true, challenged_walkover: true }, data: undoAutoWalkoverData(now) })` e um evento `updated` com payload `{ automatic_double_walkover_undone: true, reason: "Restaurar desfez o W.O. automático." }`; o registro `month_restored` leva `autoWalkoversUndone` e é gravado também quando só houve W.O. desfeito.
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Restaurar desfaz os W.O. automáticos (jogos voltam a ficar sem resultado)"`

### Task 2: Selo "W.O. automático" e contagem para o Restaurar (6.9)

**Files:**
- Modify: `src/app/api/challenges/route.ts` (GET, mapeamento :560-640), `src/components/challenges/ChallengeCard.tsx` (`ChallengeItem` :65-94, selos :715-728), `src/app/api/rankings/[id]/players/route.ts` (objeto `month`, :851), `src/components/ranking/RankingList.tsx` (tipo `PlayersResponse.month`)
- Test: `src/lib/domain/auto-walkover.test.ts` (forma)

**Interfaces:**
- Consumes: `autoWalkoverChallengeIds` (Task 1).
- Produces: `ChallengeItem.autoWalkover?: boolean`; `PlayersResponse.month.autoWalkovers: number` (0 quando não salvo ou quem vê não é da equipe).

- [ ] **Step 1: Failing test (forma)** — a rota de desafios chama `autoWalkoverChallengeIds(` e manda `autoWalkover:`; o `ChallengeCard` mostra "W.O. automático" e "Sem resultado no fechamento da rodada."; a rota de jogadores manda `autoWalkovers:`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.** Selo no mesmo padrão do `StatPill` "Volta da licença", visível para todos; a linha "Sem resultado no fechamento da rodada." embaixo do placar. A contagem só para a equipe e com a rodada salva (mesmos candidatos da Task 1).
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Desafios: selo W.O. automático; Ranking recebe quantos há na rodada salva"`

### Task 3: Fechamento da rodada por etapas (6.1)

**Files:**
- Create: `src/lib/ui/round-close.ts`, `src/lib/ui/round-close.test.ts`
- Modify: `src/lib/domain/round-schedule.ts` (exportar `CLOSE_ALL_SLUGS`, `closeAllTargets`), `src/lib/domain/round-actions.ts` (`rolloverTargetIds` usa `closeAllTargets`), `src/components/ranking/RankingList.tsx` (:1585-1700 e :2082-2215)
- Test: `src/lib/domain/round-schedule.test.ts`, `src/lib/ui/admin-rounds-screens.test.ts`

**Interfaces:**
- Consumes: `PlayersResponse.month.autoWalkovers` (Task 2).
- Produces: `type RoundStage = "aberta" | "previa" | "salva" | "fechada"`; `roundStage({ openRoundSelected, hasPreview, saved }): RoundStage`; `ROUND_STAGES: Array<{ key: RoundStage; label: string }>` (Aberta, Prévia, Salva, Fechada); `saveConfirm`, `closeConfirm`, `restoreConfirm`, `closeAllConfirm` → `{ title: string; description: string }`; `closeAllTargets<T extends { id: number; slug: string }>(rankings: T[], currentId: number): T[]`.

- [ ] **Step 1: Failing tests**
  - `roundStage`: não é a rodada aberta → `"fechada"`; salva → `"salva"` (mesmo com prévia); prévia → `"previa"`; senão `"aberta"`.
  - `saveConfirm({ roundLabel: "13ª rodada de 2026 · novembro", categoryName: "Masculino Geral", autoWalkovers: 4 })` → título "Salvar a rodada?", descrição "Salvar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições passam a valer e 4 jogos sem resultado viram W.O. automático."; com 1: "… e 1 jogo sem resultado vira W.O. automático."; com 0: "… As posições passam a valer."
  - `closeConfirm({ roundLabel, categoryName, nextMonth: "2027-02" })` → "Fechar a rodada?" / "Fechar a 13ª rodada de 2026 · novembro do Masculino Geral? As posições ficam como estão e o ponto azul de fevereiro é marcado."; `nextMonth: null` → "… e o ponto azul da próxima rodada é marcado."
  - `restoreConfirm({ categoryName: "Masculino Geral", month: "2026-11", autoWalkovers: 4 })` → "Restaurar a rodada?" / "Volta o Masculino Geral ao início de novembro: apaga o resultado salvo e desfaz os 4 W.O. automáticos (os jogos voltam a ficar sem resultado)."; com 1: "… e desfaz o W.O. automático (o jogo volta a ficar sem resultado)."; com 0: "Volta o Masculino Geral ao início de novembro: apaga o resultado salvo."
  - `closeAllConfirm({ month: "2026-11", names: ["Masculino Geral", "Feminino A", "Master 45+"] })` → "Fechar todas as categorias?" / "Fechar a rodada de novembro/2026 de 3 categorias: Masculino Geral, Feminino A, Master 45+?"
  - `closeAllTargets` com Masculino, Feminino A, Master 45+ e Feminino B, atual = Feminino A → [Feminino A, Masculino, Master 45+] (sem repetir, Feminino B fora); a forma de `rolloverTargetIds` chama `closeAllTargets(`.
  - forma da tela: `ROUND_STAGES`, "Ações de cuidado", `restoreConfirm(`, `closeAllConfirm(`, `saveConfirm(`, `closeConfirm(`; não tem mais "Fechar todas as categorias (usar com cuidado)" nem `rolloverAll`.
- [ ] **Step 2: Run** `npx tsx --test src/lib/ui/round-close.test.ts src/lib/domain/round-schedule.test.ts src/lib/ui/admin-rounds-screens.test.ts` → FAIL
- [ ] **Step 3: Implement.** Barra de 4 etapas com a atual destacada; só o botão da próxima ação ligado ("Atualizar ranking" em aberta; "Salvar" na caixa da prévia; "Fechar rodada" em salva; fechada sem botão, com a linha "Próxima: …" que já existe). Caixa "Ações de cuidado" com borda vermelha: "Restaurar" (só em salva) e, para quem gerencia todas, "Fechar todas as categorias" (só em salva; manda `includeAll: true`). Cada botão abre a confirmação da função pura; o `month` de `closeAllConfirm` é a rodada escolhida e os nomes vêm de `closeAllTargets` sobre as categorias que a tela já carrega.
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Ranking (admin): etapas da rodada, confirmações com categoria e Ações de cuidado"`

### Task 4: Programar datas com os nomes do regulamento e "aplicar às outras categorias" (6.4)

**Files:**
- Modify: `src/lib/ui/admin-rounds-view.ts` (`ROUND_DATE_FIELDS`), `src/lib/domain/round-schedule.ts` (planejador puro), `src/app/api/admin/rounds/[id]/route.ts` (PATCH), `src/app/(app)/admin/rodadas/page.tsx` ("Editar datas")
- Test: `src/lib/domain/round-schedule.test.ts`, `src/lib/ui/admin-rounds-screens.test.ts`

**Interfaces:**
- Produces: `planSameDatesForOthers(input: { month: string; editedRankingId: number; rounds: Array<{ id: number; rankingId: number; rankingName: string; month: string; status: "draft" | "open" | "closed" }>; categories: Array<{ id: number; name: string }> }): { targets: Array<{ roundId: number; rankingId: number }>; skipped: Array<{ rankingName: string; reason: string }> }`; PATCH aceita `applyToOthers?: boolean` e devolve `others: { updated: string[]; skipped: Array<{ rankingName: string; reason: string }> }`.

- [ ] **Step 1: Failing tests**
  - rótulos: "Abertura", "Janela do ponto azul: início", "Janela do ponto azul: fim", "Desafios livres a partir de", "Desafios livres até", "Prazo dos jogos (encerramento)".
  - planejador: só rodadas `draft` do mesmo mês das outras categorias entram; aberta → `skipped` "fevereiro/2027 já está aberta"; fechada → "fevereiro/2027 já está fechada"; sem a rodada → "não tem a rodada de fevereiro/2027"; a categoria editada nunca entra.
  - forma: a rota trava as categorias em ordem crescente (`lockCategory`) e usa `planEdit(..., false)` em cada outra; a tela mostra a caixa "Aplicar as mesmas datas à rodada de {mês} das outras categorias" só em rodada programada e mostra os avisos de quem ficou de fora.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.** As outras recebem as mesmas 6 datas (o "Empurrar também" continua só na categoria editada); um problema do `planEdit` numa outra a põe em `skipped` com a mensagem dele; o registro `round_edited` leva `othersUpdated`.
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Rodadas: nomes do regulamento e aplicar as mesmas datas às outras categorias"`

### Task 5: Desafio manual com posição, rodada, avisos e motivo (6.5)

**Files:**
- Create: `src/lib/domain/manual-challenge.ts`, `src/lib/domain/manual-challenge.test.ts`
- Modify: `src/app/api/challenges/route.ts` (`createSchema` :742, `handleCreateChallenge` :702-1229), `src/components/challenges/DesafiosClient.tsx` (:320-337, :804-960, :970-1100)

**Interfaces:**
- Produces: `manualChallengeWarnings(input: { challengerPosition: number | null; challengedPosition: number | null; maxUp: number; challengerHasAccess: boolean; accessFrom: number | null; challengerBlue: boolean; challengedBlue: boolean; bluePhase: boolean; monthSaved: boolean }): string[]`; POST `/api/challenges` aceita `reason?: string` (até 500) e `dry_run?: boolean` (só admin) → `{ ok: true, data: { dryRun: true, roundLabel: string, warnings: string[] } }`; sem motivo e com aviso → 422 `{ code: "REASON_REQUIRED", warnings }`.

- [ ] **Step 1: Failing tests**
  - 25º × 9º, limite 10 → `["Fora da regra: o desafiante está 16 posições abaixo (o limite é 10)."]`
  - 5º × 9º → "Fora da regra: o desafiante está acima do desafiado."
  - janela do ponto azul, desafiante sem ponto azul → "Fora da regra: na janela do ponto azul só desafia quem tem ponto azul."; os dois com ponto azul → "Fora da regra: na janela do ponto azul, um ponto azul não desafia outro ponto azul."
  - acesso, desafiado em 25º com acesso a partir de 30 → "Fora da regra: jogador de acesso só desafia a partir da posição 30." (e sem aviso de distância)
  - rodada salva → "Fora da regra: a rodada já foi salva."
  - posição nula (licença) → sem aviso de distância nem de "acima"
  - forma: a rota calcula `manualChallengeWarnings(` só para o admin, devolve `REASON_REQUIRED` sem motivo, responde o `dry_run` depois das travas de "1 jogo por rodada" e antes da transação, e grava `reason` e `warnings` em `details` do `challenge_created`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.** Na tela: opções "12º · Fulano" ("Licença · Fulano" sem posição); com os dois escolhidos, chama o `dry_run` e mostra "Vai para a {roundLabel} (aberta)", avisos em amarelo, campo "Motivo (obrigatório)" e o botão "Criar mesmo assim"; erro do `dry_run` (sem rodada, já tem jogo) aparece em vermelho e o botão fica desligado.
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Desafio manual: posição, rodada, avisos fora da regra e motivo obrigatório"`

### Task 6: Usuários com filtros, páginas, menu Ações e Ferramentas (6.6)

**Files:**
- Create: `src/lib/ui/admin-users-list.ts`, `src/lib/ui/admin-users-list.test.ts`, `src/components/admin/ActionsMenu.tsx`
- Modify: `src/app/(app)/admin/usuarios/page.tsx`

**Interfaces:**
- Produces: `type UserSituation = "todos" | "ativo" | "licenca" | "acesso" | "ponto_azul" | "sem_categoria"`; `filterAdminUsers<T extends AdminUserLike>(users: T[], filter: { query: string; rankingId: number | null; situation: UserSituation }): T[]`; `pageOf<T>(items: T[], page: number, size?: number): { items: T[]; page: number; pages: number; label: string }` (25 por padrão; `label` "1–25 de 196"; página fora do intervalo cai na mais próxima); `removeMembershipConfirm(userName, rankingName)`; `deleteChallengeConfirm(userName, rankingName, challengeId)`.

- [ ] **Step 1: Failing tests**
  - situação com categoria: "licenca" só quem está de licença naquela categoria; "ponto_azul" e "acesso" idem; "ativo" = inscrito sem licença; "sem_categoria" ignora a categoria e traz quem não tem inscrição; busca por nome junto.
  - `pageOf` com 196 itens: página 1 → "1–25 de 196", 8 páginas; página 9 → vira 8; lista vazia → "0 de 0".
  - textos: `removeMembershipConfirm("Fulano", "Masculino Geral")` → "Remover do ranking?" / "Remover Fulano do Masculino Geral? Quem está abaixo sobe 1 posição."; `deleteChallengeConfirm("Fulano", "Masculino Geral", 49)` → "Excluir o desafio?" / "Excluir definitivamente o desafio #49 de Fulano no Masculino Geral?"
  - forma: a página usa `filterAdminUsers(`, `pageOf(`, `ActionsMenu`, "Ferramentas", "Licença" (com acento), e não tem mais "Vinculos" nem "permissoes".
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.** Filtros "Categoria" e "Situação" ao lado da busca; voltar à página 1 quando qualquer filtro muda. Cada inscrição mostra "Categoria · 16º" e os selos, com o menu "Ações ▾" (Alterar categoria, Dar/Tirar ponto azul, Dar/Remover acesso, Colocar em licença/Reativar, "Remover do ranking…" em vermelho). "Alterar categoria" abre um diálogo com a lista de categorias. "Verificar bloqueio", "Destravar pendentes" e "Excluir desafio (ID)" saem das linhas e vão para "Ferramentas" (recolhida, no fim), com escolha de jogador e categoria. `ActionsMenu` fecha ao clicar fora e com Esc.
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Usuários: filtros, 25 por página, menu Ações e caixa Ferramentas"`

### Task 7: Painel de ponto azul enxuto e com a regra do regulamento (6.7)

**Files:**
- Create: `src/lib/ui/blue-panel.ts`, `src/lib/ui/blue-panel.test.ts`
- Modify: `src/app/api/admin/blue-point-history/route.ts`, `src/components/admin/BluePointHistoryPage.tsx`

**Interfaces:**
- Produces: `bluePanelReason(item: { shouldBeBluePoint: boolean; currentBluePoint: boolean; locked: boolean; recentChallengeMonths: string[]; lastUnusedBluePointMonth: string | null; recentChallengeCount: number }, threshold: number): string`; `bluePanelTotals(categories: Array<{ players: Array<{ userId: number; isSuspended: boolean }> }>): { active: number; suspended: number }` (sem contar duas vezes quem está em 2 categorias); `bluePanelVisible<T extends { shouldBeBluePoint: boolean; currentBluePoint: boolean }>(players: T[], showAll: boolean): T[]`.

- [ ] **Step 1: Failing tests**
  - razão: "desafiado em out e nov"; "sem adversário em nov"; manual (marcado e não pela regra) "dado pela administração"; sem ponto azul com 1 rodada → "desafiado em nov (1 de 2)"; tinha e não usou → "tinha em fev e não usou: a contagem recomeça".
  - totais: um jogador em 2 categorias conta 1; licença fora de `active` e contada em `suspended`.
  - visíveis: padrão só quem tem ou vai ter; `showAll` todos.
  - forma: a rota lista só categorias ativas; a tela mostra "Mostrando: com ponto azul (N)", "Mostrar todos", "ativos ({N} de licença fora da conta)" e não tem mais "nao", "Beneficio", "Mes de referencia", "adversario".
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.** Lista com posição, nome e a razão (como no desenho); 25 por página com `pageOf` da Task 6; os números por mês continuam no detalhe.
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Painel do ponto azul: só quem tem ou vai ter, totais de ativos e a regra do regulamento"`

### Task 8: Pedidos pendentes, manutenção na hora e acentos (6.8)

**Files:**
- Create: `src/lib/ui/accents.test.ts`, `src/lib/ui/admin-bell.ts`, `src/lib/ui/admin-bell.test.ts`
- Modify: `src/app/api/notifications/route.ts` (GET), `src/components/app/NotificationBell.tsx`, `src/app/(app)/admin/usuarios/page.tsx` (botão "Notificações"), `src/app/(app)/admin/configuracoes/page.tsx` (:535-585), textos sem acento listados no teste

**Interfaces:**
- Produces: GET `/api/notifications` manda `pendingRemovals: number` para o admin (0 para os outros) e `unreadCount` sem os `removal_requested`; `adminBellCount({ unread: number; pendingRemovals: number }): number` em `src/lib/ui/admin-bell.ts` (novo, com `src/lib/ui/admin-bell.test.ts`).

- [ ] **Step 1: Failing tests**
  - `adminBellCount({ unread: 1, pendingRemovals: 2 })` = 3.
  - forma: o item `removal_requested` do sino leva para `/admin/notificacoes` ("Ver pedidos"); o botão "Notificações" mostra o número de pendentes; manutenção com selo "App no ar" / "Em manutenção", botão "Colocar em manutenção" / "Voltar ao ar" com confirmação e gravação na hora (`apiPatch` só com `maintenanceEnabled`).
  - acentos: em `src/app/(app)/admin`, `src/components/admin`, `RankingList.tsx`, `src/app/api` e `ProfileForm.tsx`, fora de comentários, nenhum texto com: "nao ", "estao", "serao", " e permitido", " e possivel", "Licenca", "Vinculos", "permissoes", "Mudancas de posicao", "vao para o fim", "Mes de referencia", "Beneficio", "beneficio", "adversario".
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Notificações com pedidos pendentes, manutenção na hora e acentos do admin"`

### Task 9: Resumo de Desafios do admin (6.10)

**Files:**
- Modify: `src/lib/ui/challenge-summary.ts` (`clubCards`), `src/lib/ui/challenge-summary.test.ts`, componente que desenha os cartões (grade de 4 → 5 no admin)

**Interfaces:**
- Produces: `SummaryCard.key` ganha `"done" | "wo" | "double_wo" | "retired"` para o admin; o do jogador não muda.

- [ ] **Step 1: Failing test** — clube com 3 concluídos por placar, 1 W.O. simples, 1 W.O. duplo, 1 desistência e 1 pendente → `[["Concluídos", 6], ["Pendentes", 1], ["W.O.", 1], ["W.O. duplo", 1], ["Desistências", 1]]`; o teste do jogador continua igual.
- [ ] **Step 2: Run** `npx tsx --test src/lib/ui/challenge-summary.test.ts` → FAIL
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `npm test`
- [ ] **Step 5: Commit** — `"Desafios (admin): resumo com Concluídos, Pendentes, W.O., W.O. duplo e Desistências"`

### Task 10: Verificação completa

- [ ] `npm test`, `npx tsc --noEmit -p .`, `npx eslint src`.
- [ ] Build com env falso; cópia sem `.env`.
- [ ] Docker (dump antes; payload/penalty_summary em texto como no banco real): rodada com jogo sem resultado → Salvar (confirmação com "1 jogo sem resultado vira W.O. automático"), selo no Desafios, Restaurar (texto com o número) → jogo volta a "sem resultado" e sem selo; etapas na tela; Fechar todas com os nomes; datas aplicadas às outras categorias (uma aberta fica de fora); desafio manual fora da regra (aviso, motivo, registro) e bloqueado (já tem jogo); Usuários (filtros, páginas, menu, Ferramentas); painel do ponto azul; manutenção na hora; pedido pendente no sino; resumo do admin. Fotos claro/escuro e celular. Restaurar o dump.
- [ ] Revisão final por agente novo (modelo mais capaz); correções com teste que falha antes.
