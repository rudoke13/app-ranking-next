# Envio 3 (mudanças no banco) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Regras por categoria vindas do banco (6.3), W.O. justificado por jogador (6.9) e lembrete do prazo dos jogos (6.9).

**Architecture:** Um arquivo SQL idempotente cria as colunas e o tipo de notificação novos. As regras por categoria passam por duas funções puras (`categoryAccessFrom` e `categoryChallengeRange`), que leem a linha de `rankings`. A contagem de W.O. pula o W.O. justificado no único ponto em que os W.O. viram contagem (`walkoversFromChallenges`). O lembrete roda no mesmo relógio que abre as rodadas e marca o jogo, para avisar uma vez só.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 6 (Postgres/Supabase), zod, node:test via tsx.

**Spec:** docs/superpowers/specs/2026-12-04-blocos-6-7-design.md (Parte C: 6.3 e 6.9; "Ordem de entrega", Envio 3).

## Global Constraints

- Colunas novas em `rankings`, com os nomes e os padrões do desenho:
  - `challenge_range int not null default 10`;
  - `has_access_challenge boolean not null default false`;
  - `access_from_position int null`;
  - `in_close_all boolean not null default false`.
- Valores iniciais: Masculino Geral (`ranking-masculino`) com acesso a partir de 30, Feminino A (`ranking-feminino`) a partir de 10 e Master 45+ (`ranking-master-45`) a partir de 20. Essas 3 têm `in_close_all = true`; a Feminino B fica de fora.
- Colunas novas em `challenges`: `challenger_walkover_justified` e `challenged_walkover_justified` (`boolean not null default false`).
- Tipo de notificação novo: `match_deadline_reminder`.
- Nenhuma regra lê mais o slug. Saem: o mapa de slug em `ranking.ts`, o alcance fixo 10 e as 3 categorias fixas do "Fechar todas" (`CLOSE_ALL_SLUGS`).
- O W.O. justificado não conta para a penalidade (2 seguidos e 3 no ano), e o resultado do jogo não muda. Só o admin marca, com confirmação, e a marcação vai para o histórico de ações. A mensagem depende da rodada:
  - aberta e ainda não salva: vale no Salvar;
  - já salva: "Para valer nesta rodada, Restaurar e Salvar de novo.";
  - fechada: a penalidade daquela rodada não é devolvida, e o W.O. deixa de contar só nas rodadas seguintes.
- O lembrete chega aos dois jogadores de cada jogo sem resultado, 3 dias antes do prazo dos jogos, uma vez por jogo. Texto: "Seu jogo contra Fulano ainda está sem resultado. O prazo da rodada termina em 01/03 às 23:59." Roda no relógio que abre as rodadas.
- Banco real:
  - o SQL roda ANTES de o código ir ao ar, só com OK e backup;
  - o payload dos eventos é TEXT: nunca filtrar por caminho do JSON;
  - não há tabela nova, então a RLS não muda.
- Textos em português, com acento.

## Review Focus

- Categoria sem acesso (`has_access_challenge = false`) com `access_from_position` preenchido: tratada como sem acesso, inclusive na entrada de jogador novo → teste em Task 2.
- Alcance diferente de 10 numa categoria: o Ranking (quem pode desafiar), a rota de desafio, o cálculo da rodada e o ponto azul usam o mesmo número → teste em Task 2.
- W.O. duplo com atestado de um só jogador: só aquele deixa de contar; o outro continua → teste em Task 4.
- Marcar o W.O. justificado de um lado que não teve W.O., ou de jogo sem resultado: recusado → teste em Task 4.
- Jogo criado dentro dos últimos 3 dias, ou rodada que não está aberta: sem lembrete; o lembrete não sai duas vezes se dois processos rodarem juntos → teste em Task 5.

---

### Task 1: Banco (SQL + schema)

**Files:** Create `prisma/envio3.sql`. Modify `prisma/schema.prisma`. Test: `src/lib/domain/envio3-schema.test.ts`.

- [ ] Teste (forma):
  - o SQL tem os 7 `ADD COLUMN IF NOT EXISTS` com os tipos e padrões acima;
  - tem `ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'match_deadline_reminder'`;
  - tem os `UPDATE` dos 3 slugs (30/10/20, com `in_close_all`) e a coluna `deadline_reminder_sent_at TIMESTAMP(3)` em `challenges`;
  - o schema tem os mesmos campos e o valor no enum.
- [ ] Ver falhar; escrever; ver passar; aplicar no Docker; `npx prisma generate`; commit.

### Task 2: Regras da categoria pelo banco (6.3, domínio)

**Files:** Modify `src/lib/domain/ranking.ts`, `round-schedule.ts` (`closeAllTargets`) e todos os usos de `getAccessThreshold`, `maxPositionsUp` e `rankingConfig.maxPositionsUp`:
- `challenges/route.ts`, `rankings/[id]/players/route.ts`;
- `blue-point.ts`, `round-actions.ts`, `access.ts`;
- `dashboard-player-loader.ts`, `position-change-loader.ts`.

**Interfaces:**
- `type CategoryRules = { challenge_range: number; has_access_challenge: boolean; access_from_position: number | null }`
- `categoryAccessFrom(r: Pick<CategoryRules, "has_access_challenge" | "access_from_position"> | null | undefined): number | null`
- `categoryChallengeRange(r: Pick<CategoryRules, "challenge_range"> | null | undefined): number` (padrão 10 se vier vazio ou < 1)
- `CATEGORY_RULES_SELECT = { challenge_range: true, has_access_challenge: true, access_from_position: true, in_close_all: true }`
- `closeAllTargets<T extends { id: number; in_close_all: boolean }>(rankings: T[], currentId: number): T[]`

- [ ] Testes:
  - `categoryAccessFrom` (sem acesso → null mesmo com posição; com acesso → a posição; com acesso sem posição → null);
  - `categoryChallengeRange` (12 → 12; 0/undefined → 10);
  - `closeAllTargets` por `in_close_all` (a atual primeiro, sem repetir);
  - forma: nenhum arquivo de `src` (fora testes) tem `ranking-masculino`, `accessEntryRules`, `CLOSE_ALL_SLUGS` ou `maxPositionsUp()`.
- [ ] Ver falhar; trocar os usos; suíte; commit.

### Task 3: Tela Configurações → Categorias (6.3)

**Files:** Modify `src/app/api/admin/rankings/route.ts` (GET devolve os 4 campos), `src/app/api/admin/rankings/[id]/route.ts` (PATCH aceita `challengeRange` 1–50, `hasAccessChallenge`, `accessFromPosition` 1–999 ou null, `inCloseAll`; o histórico grava os campos mudados), `src/app/(app)/admin/configuracoes/page.tsx`, `src/lib/ui/admin-action-text.ts`.

- [ ] Teste (forma):
  - zod com os limites;
  - GET e PATCH devolvem `challengeRange`, `hasAccessChallenge`, `accessFromPosition` e `inCloseAll`;
  - tela com "Alcance do desafio", "Desafio de acesso", "a partir da posição" e "Entra no Fechar todas";
  - acesso ligado sem posição → 422 "Informe a posição do acesso.";
  - "Publica" vira "Pública" (varredura de acentos).
- [ ] Ver falhar; escrever; commit.

### Task 4: W.O. justificado (6.9)

**Files:**
- Modify `src/lib/domain/walkover-rules.ts` (`walkoversFromChallenges` pula o lado justificado) e as selects que alimentam a função (`walkover-penalty.ts`, `round-actions.ts`).
- Create `src/app/api/challenges/[id]/walkover-justified/route.ts` (PATCH, só admin, `{ side: "challenger" | "challenged", justified: boolean }`) e `src/lib/domain/walkover-justified.ts` (`justifiedNotice(state: "open" | "saved" | "closed"): string`).
- Modify:
  - GET `/api/challenges`, que devolve `challengerWalkoverJustified` e `challengedWalkoverJustified`;
  - `ChallengeCard.tsx`: selo "W.O. justificado"; botão do admin "Atestado de {nome}" / "Tirar atestado", com confirmação;
  - `admin-action-text.ts` (`walkover_justified`).

- [ ] Testes:
  - `walkoversFromChallenges` com W.O. duplo e atestado de um só;
  - `justifiedNotice` nos 3 estados com os textos do desenho;
  - forma da rota: 403 para quem não é admin, 422 quando aquele lado não teve W.O., `logAction` com `walkover_justified`.
- [ ] Ver falhar; escrever; commit.

### Task 5: Lembrete do prazo (6.9)

**Files:**
- Create `src/lib/domain/deadline-reminders.ts`, com as funções:
  - `reminderWindowOpen(deadline: Date, now: Date): boolean`: true quando `deadline − 3 dias ≤ now < deadline`;
  - `reminderText(opponentName: string, deadline: Date): string`;
  - `sendDeadlineReminders(now: Date): Promise<number>`.
- Modify `round-auto-open.ts` (chama depois de `openDueRounds`), `notifications.ts` (tipo novo) e `NotificationBell.tsx` (o lembrete leva a Desafios).

**Regras:**
- só entram as rodadas `open` com `matches_deadline` na janela;
- só os jogos `scheduled` ou `accepted` criados até `deadline − 3 dias` e ainda sem `deadline_reminder_sent_at`;
- o jogo é reservado com `updateMany` (`where` com o campo vazio) antes de criar as 2 notificações.

- [ ] Testes:
  - janela: 3 dias antes entra, depois do prazo não entra, 3 dias e 1 minuto antes não entra;
  - texto com a data no horário de Brasília ("01/03 às 23:59");
  - forma: reserva com `deadline_reminder_sent_at: null` e `created_at: { lte`.
- [ ] Ver falhar; escrever; commit.

### Task 6: Verificação

- [ ] Suíte, tsc, eslint.
- [ ] Build com env falso. Teste de ponta a ponta no Docker:
  - alcance 12 numa categoria;
  - acesso desligado;
  - "Fechar todas" pela coluna;
  - W.O. duplo com atestado de um lado (penalidade só do outro);
  - lembrete enviado uma vez.
- [ ] Fotos (Categorias, atestado no cartão, sino com lembrete). Restaurar o dump.
