# Cálculo do ranking e fluxo do admin — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o cálculo do mês segue as regras R1–R8 confirmadas, reproduz o novembro/2026 aprovado, e o admin passa a usar Atualizar (prévia) → Salvar → ajustes → Fechar mês, sem penalidade dobrada nem números pulados.

**Architecture:** a conta do mês vira funções puras e testáveis sem banco (`walkover-rules.ts`, `month-ranking.ts`), que reaproveitam o motor atual (`atualizarRanking` + `RankingSimulator`). `round-actions.ts` ganha quatro operações de servidor (prévia, salvar, restaurar, fechar), usadas pelas rotas de admin. A tela troca os botões. Travas para o jogador nas rotas de desafio.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 6, Postgres; testes `node:test` via `tsx` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-02-ranking-calculo-e-fluxo-design.md`

## Global Constraints

- Penalidade de W.O.: 10 posições (`WALKOVER_PENALTY_POSITIONS`), uma vez por fechamento.
- Mês do desafio = `scheduled_for` (`challengesInPeriod`, `challengeReferenceDate`).
- Nada de escrita no banco de produção nesta implementação; verificação em produção só em transação READ ONLY.
- Banco descartável (Docker) para testar escrita; nunca o `.env` de produção.
- Mensagens para o usuário em português, sem acento obrigatório (seguir o estilo das rotas: "Mes", "nao").
- Sem merge, push ou deploy sem pedir.

## Review Focus

1. Mês com suspenso no meio da foto de início (suspenso depois de jogar): resultado sem buraco e o jogo vale para o adversário.
2. Apertar Salvar duas vezes / Atualizar depois de salvo: o segundo é recusado, nada muda.
3. Desafio sem resultado no Salvar vira W.O. duplo e entra na penalidade de W.O. do mesmo fechamento.
4. Admin muda placar depois do Salvar: Fechar mês recusa e lista o desafio.
5. Mês sem foto de início (Masculino fev/2027): a prévia monta a partida a partir das posições atuais (ativos, depois suspensos).

---

### Task 1: Desempate no limite de queda (R3)

**Files:**
- Modify: `src/lib/domain/ranking-round-processor.ts` (sort de `defeatProtectionEntries`)
- Test: `src/lib/domain/ranking-round-processor.test.ts` (novo)

**Interfaces:** Produces: comportamento corrigido de `atualizarRanking` (mesma assinatura).

- [ ] Teste `no mesmo limite de queda, fica na frente quem tinha melhor posição de início`: ranking 1..10 (ids = posições); eventos: 4 perde para 1 (snap 4x1), 5 perde para 3 (snap 5x3), 10 vence 6 (snap 10x6). Esperado: id 4 na 7ª e id 5 na 8ª.
- [ ] Rodar e ver falhar (hoje dá 5 na 7ª e 4 na 8ª).
- [ ] No sort: limites iguais → `b.baselinePosition - a.baselinePosition` (pior início aplicado primeiro).
- [ ] Rodar o teste e `npm test`; commit "Desempate no limite de queda: fica na frente quem tinha melhor posicao de inicio".

### Task 2: Regras de penalidade de W.O. (R5)

**Files:**
- Create: `src/lib/domain/walkover-rules.ts`, `src/lib/domain/walkover-rules.test.ts`
- Modify: `src/lib/domain/walkover-penalty.ts` (`getAutomaticWalkoverPenaltiesForRound` passa a usar as regras novas e aceitar W.O. automáticos)

**Interfaces:**
- Produces:
  - `type WalkoverEntry = { userId: number; month: string /* YYYY-MM */; justified?: boolean }`
  - `walkoversFromChallenges(rows: Array<{ challenger_id; challenged_id; challenger_walkover; challenged_walkover; scheduled_for: Date }>): WalkoverEntry[]` (W.O. duplo gera uma entrada para cada um)
  - `walkoverPenaltiesForMonth(input: { month: string; roundMonths: string[]; walkovers: WalkoverEntry[] }): Array<{ userId: number; reasons: Array<"consecutive" | "year">; previousRoundMonth: string | null }>`
  - `getAutomaticWalkoverPenaltiesForRound(rankingId, referenceMonth, candidateUserIds, extraWalkovers?: WalkoverEntry[])` → mesmo tipo de retorno de hoje + `reasons`.

- [ ] Testes (cada um falha antes):
  - `2 W.O. em rodadas seguidas penaliza` (out e nov).
  - `nov e fev são seguidas quando dez e jan não têm rodada`.
  - `3º W.O. no ano civil penaliza no mês em que chega a 3` (fev, mar, mai → mai; só "year" se mai não segue mar).
  - `depois da penalidade do ano a conta zera` (6 W.O. → penaliza no 3º e no 6º; 4º e 5º não).
  - `as duas regras no mesmo mês dão uma penalidade só` (uma entrada com as duas razões).
  - `W.O. de anos diferentes não somam` (2 em 2026 + 1 em 2027 → nada por "year").
  - `W.O. justificado não conta em nenhuma regra`.
  - `walkoversFromChallenges: W.O. duplo conta para os dois`.
- [ ] Implementar. Conta do ano: percorre os meses do ano do `month`, em ordem, somando W.O. não justificados; ao chegar a ≥3 num mês, esse mês dispara e a conta volta a 0. "consecutive": W.O. em `month` e na rodada imediatamente anterior em `roundMonths` (ordenado).
- [ ] `getAutomaticWalkoverPenaltiesForRound`: carrega meses de rodada do ranking (rodadas próprias e globais, como `listRankingReferenceMonths`, sem limite de 3), desafios `completed` desde min(1º de janeiro do ano, início da rodada anterior) até o fim do mês, soma `extraWalkovers`, chama `walkoverPenaltiesForMonth`, filtra `candidateUserIds`. Mantém `positionsDown: 10` e `triggerMonths`.
- [ ] `npm test`; commit "Penalidade de W.O.: 2 seguidos ou 3 no ano civil, uma vez so".

### Task 3: Cálculo puro do mês (R2–R6)

**Files:**
- Create: `src/lib/domain/month-ranking.ts`, `src/lib/domain/month-ranking.test.ts`

**Interfaces:**
- Consumes: `atualizarRanking`, `RankingSimulator` (Task 1).
- Produces:
  ```ts
  type MonthMember = { userId: number; membershipId: number; isSuspended: boolean; position: number | null }
  type MonthRankingInput = {
    start: Array<{ userId: number; position: number }>   // foto de início (pode estar vazia)
    members: MonthMember[]
    events: RankingRoundEvent[]
    penalizedUserIds: number[]
    maxPositionsUp: number
  }
  type MonthRankingResult = {
    startOrder: number[]          // lista de partida (foto + quem entrou no mês)
    active: number[]              // ativos, posição = índice + 1
    suspended: number[]           // depois dos ativos
    penalties: Array<{ userId: number; before: number; after: number }>
    log: string[]
    violations: string[]
  }
  export function buildStartOrder(start, members): number[]
  export function calcularRankingDoMes(input: MonthRankingInput): MonthRankingResult
  ```
- [ ] Testes:
  - `quem perde termina abaixo do início` (caso Ferraz: perdedor que subiria por causa de quedas acima termina em início+1).
  - `penalidade aplicada uma vez, depois dos jogos e antes da garantia`.
  - `suspenso no meio da foto: ativos sem buraco e o jogo dele vale para o adversário`.
  - `quem saiu do ranking some da numeração`.
  - `quem entrou no mês vai para o fim da partida, em ordem de inscrição, e o jogo dele conta`.
  - `sem foto de início: partida = ativos por posição, depois suspensos`.
  - `mesma entrada, mesma saída` (rodar duas vezes).
- [ ] Implementar: partida = `buildStartOrder` (foto ordenada; sem foto → ativos por `position`, depois suspensos; + ativos fora da foto por `membershipId`); `atualizarRanking`; penalidades de cima para baixo com `RankingSimulator.applyPenalty(id, 10, N)`; garantia R4 (perdedores dos eventos: desafiante que perdeu, desafiado que perdeu, os dois do W.O. duplo; posição k recebe o primeiro da ordem que não é perdedor ou tem início+1 ≤ k); filtro R6; suspensos por `position`, depois `userId`.
- [ ] `npm test`; commit "Calculo do mes: garantia de queda e so ativos numerados".

### Task 4: Teste de regressão — novembro/2026 aprovado

**Files:**
- Create: `src/lib/domain/fixtures/master45-nov-2026.json`, `src/lib/domain/fixtures/geral-nov-2026.json` (do scratchpad, só ids/posições/resultados)
- Create: `src/lib/domain/month-ranking.nov-2026.test.ts`

- [ ] Testes `reproduz o novembro aprovado do Master 45+` e `... do Masculino Geral`: monta `events` (isAccess false, ignoreRules false, snapshots do desafio), `penalizedUserIds` via `walkoverPenaltiesForMonth` (fixture `walkovers`, `roundMonths`), `members` = usuários da foto com `isSuspended` = `suspendedAtClose`; espera `[...active, ...suspended]` posição a posição igual a `expected`.
- [ ] Rodar: deve passar (se não passar, é defeito das Tasks 1–3, não da fixture).
- [ ] Commit "Teste: calculo reproduz novembro/2026 aprovado".

### Task 5: Operações de servidor (prévia, salvar, restaurar, fechar)

**Files:**
- Modify: `src/lib/domain/round-actions.ts`, `src/lib/domain/ranking.ts` (`ensureBaselineSnapshot`: ativos por posição, depois suspensos)
- Create: `src/lib/domain/month-flow.ts` (regras puras do fluxo) e `src/lib/domain/month-flow.test.ts`

**Interfaces:**
- Produces (puros, em `month-flow.ts`):
  - `pendingToDoubleWalkover(rows)` → `RankingRoundEvent[]` com `result: "double_wo"` para desafios `scheduled`/`accepted`.
  - `saveBlockReason({ saved, violations, expectedOrder, computedOrder }): string | null`
  - `closeBlockReason({ saved, changedAfterSave: number[] }): string | null`
- Produces (servidor, em `round-actions.ts`):
  - `previewMonth(rankingId, referenceMonth): Promise<MonthPreview>` com `{ saved, rows: [{ userId, name, startPosition, newPosition }], suspended, autoWalkovers: [{ challengeId, challengerName, challengedName }], penalties, log, violations, order }`
  - `saveMonth(rankingId, referenceMonth, actorId, expectedOrder: number[])`
  - `restoreMonth(rankingId, referenceMonth)`
  - `closeMonth(rankingId, referenceMonth, actorId, { targetMonth, includeAll })`
  - `isMonthSaved(rankingId, monthStart): Promise<boolean>` (= existe foto `end`)
- [ ] Testes puros de `month-flow`: recusa salvar já salvo; recusa com violação; recusa se a ordem mudou desde a prévia; fechar recusa não salvo; fechar recusa e lista desafios alterados depois do Salvar; pendentes viram W.O. duplo.
- [ ] `previewMonth`: só leitura. Partida da foto `start` do mês (ou `buildStartOrder` sem foto). Eventos: `completed` do mês + pendentes como W.O. duplo. Penalidades via Task 2 com os W.O. automáticos como `extraWalkovers`. Calcula com Task 3.
- [ ] `saveMonth`: mês aberto; numa transação: grava a foto `start` se faltar; converte pendentes em W.O. duplo (status `completed`, os dois `*_walkover = true`, `winner = null`, `played_at = scheduled_for`, `result_reported_at = now`, evento `updated` com `payload.automatic_double_walkover = true`, `created_by = actorId`); posições (ativos 1..K, suspensos K+1.. sem mexer em `license_position`); foto `end` (ativos + suspensos); `round_logs` (log + penalidades + W.O. automáticos). Não muda `rounds.status`. Depois, ponto azul como o "Atualizar" antigo (`evaluateBluePoints`).
- [ ] `restoreMonth`: mês aberto; posições ← partida da foto `start` filtrada pela R6 (sem eventos e sem penalidade); apaga foto `end` e `round_logs` do mês.
- [ ] `closeMonth`: para cada ranking alvo: `closeBlockReason` (salvo? desafios do mês com `updated_at` > `created_at` da foto `end`); se algum recusar, nada muda e a mensagem lista os rankings/desafios; senão `rolloverRound(..., { skipRecalculate: true, targetMonth, includeAll })`.
- [ ] Remover o caminho antigo (`closeRound` deixa de ser chamado pelas rotas); manter `closeRound` só se outro código usar.
- [ ] `npm test` + `npx tsc --noEmit` (ignorar `.next/`); commit "Fluxo do mes: previa, salvar, restaurar e fechar".

### Task 6: Rotas de admin e modo edição

**Files:**
- Modify: `src/app/api/admin/rankings/[id]/recalculate/route.ts` (vira prévia), `rollover/route.ts` (`closeMonth`), `restore/route.ts` (`restoreMonth`), `reorder/route.ts`
- Create: `src/app/api/admin/rankings/[id]/save/route.ts`

- [ ] `recalculate` (POST `{ referenceMonth }`) → `{ ok, data: { preview } }`, sem escrita.
- [ ] `save` (POST `{ referenceMonth, expectedOrder: number[] }`) → `saveMonth`; erros de regra viram 422 com a mensagem.
- [ ] `rollover` → `closeMonth`; 422 com a lista quando recusar.
- [ ] `restore` → `restoreMonth`.
- [ ] `reorder`: mês salvo → grava posições + foto `end` (não a `start`), refaz ponto azul; mês não salvo → como hoje (foto `start`). Não grava mais o marcador `MANUAL_ORDER`.
- [ ] Mesmas checagens de sessão/permissão de hoje. `npx tsc --noEmit`; commit "Rotas do admin no fluxo novo".

### Task 7: Travas para o jogador depois do Salvar (R8)

**Files:**
- Modify: `src/app/api/challenges/[id]/result/route.ts`, `src/app/api/challenges/[id]/route.ts`, `src/app/api/challenges/route.ts` (POST)
- Modify: `src/lib/domain/challenge-month.ts` (+ teste em `challenge-month.test.ts`)

**Interfaces:** Produces `savedMonthBlockReason({ isAdmin, monthSaved }): string | null` → "O ranking deste mes ja foi atualizado pelo admin. Fale com o admin." para não-admin.

- [ ] Teste: bloqueia jogador em mês salvo; não bloqueia admin; não bloqueia mês não salvo.
- [ ] Usar nas três rotas (lançar resultado, editar placar, criar desafio no mês salvo), com `isMonthSaved` do mês do desafio. Admin passa.
- [ ] `npm test`; commit "Mes salvo fica travado para o jogador".

### Task 8: Tela do admin

**Files:**
- Modify: `src/app/api/rankings/[id]/players/route.ts` (`data.month.saved: boolean` para o mês aberto)
- Modify: `src/components/ranking/RankingList.tsx`

- [ ] "Atualizar ranking" chama a prévia e mostra um painel: tabela (posição de início → nova posição, só quem mudou primeiro e depois o resto recolhido), W.O. automáticos, penalidades, violações; botões "Salvar" e "Cancelar". Desabilitado com `saved`.
- [ ] "Salvar" manda `expectedOrder = preview.order`; ao dar certo, recarrega e abre o modo edição.
- [ ] "Fechar mes" desabilitado se `!saved`; mostra a mensagem de recusa quando houver.
- [ ] "Restaurar": confirmação ("Volta o ranking do inicio do mes e apaga o resultado salvo. Os W.O. automaticos continuam gravados nos desafios.").
- [ ] `npx tsc --noEmit` e `npm run lint` nos arquivos tocados; commit "Tela do admin: previa, salvar, fechar".

### Task 9: Verificação

- [ ] `npm test` (tudo verde) e `npx tsc --noEmit`.
- [ ] Banco descartável (Docker Postgres + `prisma db push`), script `tsx` com um ranking pequeno: prévia → salvar (com 1 pendente e 1 suspenso no meio) → salvar de novo recusa → editar placar como admin → fechar recusa → restaurar → prévia → salvar → fechar. Conferir posições sem buraco e W.O. uma vez.
- [ ] Produção, só leitura: rodar `calcularRankingDoMes` com os dados de novembro lidos do banco e comparar com a foto `end` de nov (Master: 0 diferenças; Geral: 0 diferenças considerando o Marcos Filho como ativo no fechamento). Conferir que nenhum mês aberto tem foto `end`.
- [ ] Atualizar a memória e o doc `docs/superpowers/snapshot-restore-rollover.md` com o fluxo novo; commit "Documenta o fluxo novo do mes".


---

## Adendo (02/12, depois da revisão final): regras R4b, R9, R10 e correções da revisão

### Task 10: Teto do W.O. duplo e vencedor na frente (R4b)
- Teste em `ranking-round-processor.test.ts`: W.O. duplo empurrado por vencedores de baixo termina no máximo em início + 1; desafiado que perde fica logo atrás de quem venceu mesmo quando outros passam os dois.
- `atualizarRanking`: entradas de teto para os dois jogadores do W.O. duplo (`snapshot + 1`).

### Task 11: Acesso guardado no desafio e vencido no Fechar mês (R9)
- Puro: `accessFromCreatedEvent(payload)` em `month-flow.ts`; `buildMonthEvents` recebe `accessChallengeIds` (com o cadastro como reserva para desafios antigos).
- Criação do desafio grava `access: true|false` no evento `created`.
- `closeMonth` apaga `is_access_challenge` dos rankings fechados.

### Task 12: Acesso automático ao entrar e trava dos 6 meses (R10)
- Puro: `accessAllowed({ lastGameAt, now })` (6 meses).
- Rotas do admin que criam/mudam inscrição: liga o acesso de quem entra (categoria com regra de acesso, sem jogo nos últimos 6 meses); recusa ligar manualmente dentro dos 6 meses.

### Task 13: Correções da revisão final (Important 1–4)
- Fechar recusa desafio do mês criado depois do Salvar ou ainda pendente; admin não apaga nem tira do mês um desafio de mês salvo.
- Jogador não remarca para antes do mês do desafio.
- Prévia mostra o log; log e violações com nomes.
- `saveMonth`: hora do Salvar antes da leitura; trava por ranking/mês (advisory lock) e recusa limpa no clique duplo.

### Task 14: Novembro do Feminino B
- Tabela de quem muda; gravar só com o ok do usuário, com backup.

## Adendo 2 (02/12, fim da tarde): R4c, ajustes de R9/R10 e a 2ª revisão

### Task 15: Vencedor não passa quem estava à frente do adversário dele (R4c)
- Teste em `month-ranking.test.ts` com o caso do Sergio reduzido: o perdedor que estava à frente do derrotado termina na frente do vencedor; quem caiu para trás do lugar do derrotado (Pistilli/Croza) continua atrás; o perdedor nunca passa quem o venceu.
- `applyLoserGuarantee` recebe os vencedores desafiantes (vencedor → derrotado) e a posição de cada um depois dos jogos; na posição x, se o escolhido é um vencedor desafiante, entra antes dele o primeiro (na ordem calculada) que começou à frente do derrotado e, depois dos jogos, estava no lugar de início do derrotado ou acima.
- `month-ranking.nov-2026.test.ts` e as fixtures: novembro com R4c (Master e Geral).

### Task 16: Correções da 2ª revisão (Important 1 e 2)
- I1: a trava dos 6 meses só vale quando o acesso passa de desligado para ligado (o salvar do jogador manda as três marcações sempre).
- I2: a trava de apagar/tirar do mês só vale no mês salvo **e aberto**; mês já fechado volta ao comportamento antigo.

### Task 17: Acesso no Fechar e na troca de categoria (R9/R10 ajustados)
- `closeMonth` apaga o acesso só de quem está na foto `end` do mês fechado.
- Troca de categoria (`move_to_ranking_id`) usa `accessOnJoin` na categoria nova.
- I4 da 2ª revisão: conferir em produção (só leitura) se há desafio do mês aberto sem `payload.access`.

### Task 18: Novembro com R4c
- Tabela de quem muda (Geral e Master); gravar só com o ok do usuário, com backup.
