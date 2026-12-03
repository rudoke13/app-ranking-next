# Clareza das telas do jogador (item 3) — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** os 10 pontos do item 3, sem mudar regra nenhuma.

**Architecture:** cada decisão de tela que tem lógica vira uma função pura em `src/lib/ui/` com teste em node:test. Os componentes só chamam essas funções. O visual é conferido no app local, ligado ao Postgres descartável.

**Tech Stack:** Next.js 16, React 19, TypeScript, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-03-clareza-telas-design.md`

## Global Constraints

- Nenhuma regra muda: quem pode desafiar, o cálculo e os prazos continuam iguais.
- Horário sempre no fuso do app (`APP_TIMEZONE`, America/Sao_Paulo), com as funções de `src/lib/timezone-client.ts`.
- Textos em português com acento. Só o texto visível muda, nunca nomes internos, chaves ou valores de API.
- Os Tasks 4 e 5 mexem em `RankingList.tsx`, `DashboardCards.tsx` e `src/app/api/dashboard/route.ts`, que estão na revisão do item 1. Só começam depois que a revisão voltar e as correções dela estiverem feitas.

## Review Focus

1. Janela que abre exatamente daqui a 24 h, ou que já passou: a data não pode aparecer no passado. Teste no Task 4.
2. Jogador suspenso ou fora da categoria: o botão "Ir para minha posição" não aparece, e o motivo de não poder desafiar faz sentido. Teste no Task 4.
3. Mês sem nenhum desafio e rodada aberta sem desafios: a tela Desafios não pode abrir vazia quando existe mês com jogos. Teste no Task 3.
4. Desafio de mês antigo ainda sem resultado: continua em "Meus desafios". Teste no Task 5.
5. Notificação clicada que leva a outra tela: o painel fecha. Conferido no navegador, Task 2.

---

### Task 1: cartão do desafio

**Files:**
- Modify: `src/components/challenges/ChallengeCard.tsx`

**Passos:**
- Agendado e jogado: sem segundos. "Criado em" mantém os segundos.
- O nome do desafiante leva " (desafiante)".
- Corrigir os acentos dos textos visíveis do arquivo.

**Verificação:** `npx tsc --noEmit -p .`, eslint no arquivo e conferência no navegador. Não há lógica nova a testar.

**Commit:** `Telas: cartao do desafio sem segundos e com o desafiante marcado`

### Task 2: notificações

**Files:**
- Modify: `src/components/app/NotificationBell.tsx`
- Modify: `src/lib/domain/notifications.ts` (título "Você foi desafiado!" e os acentos dos textos)
- Test: `src/lib/domain/notifications.test.ts`, se houver lógica nova

**Passos:**
1. Reproduzir no app de teste o caso das notificações antigas que não ficam como lidas. Corrigir a causa com teste antes.
2. Fechar o painel:
   - botão "Fechar" no cabeçalho do painel;
   - tecla Esc;
   - `usePathname` mudou → fecha.

**Commit:** `Telas: painel de notificacoes fecha e textos corrigidos`

### Task 3: tela Desafios

**Files:**
- Create: `src/lib/ui/challenge-months.ts`, com `pickDefaultChallengeMonth(input: { months: string[]; currentMonth: string | null; monthsWithChallenges: string[] }): string | null`
- Test: `src/lib/ui/challenge-months.test.ts`
- Modify: `src/app/api/challenges/months/route.ts` (devolve `monthsWithChallenges`), `src/components/challenges/DesafiosClient.tsx`

**Regra da função:** devolve a rodada aberta se ela tem desafio. Senão, o mês mais recente com desafio. Senão, a rodada aberta. Senão, `months[0]` ou `null`.

**Testes:**
- `"abre na rodada aberta quando ela já tem desafio"`
- `"rodada aberta vazia: abre no último mês com jogos"`, com fev/2027 aberta e vazia e nov/2026 com jogos → `"2026-11"`
- `"sem nenhum desafio: abre na rodada aberta"`
- `"sem rodada aberta: último mês com jogos"`

**Textos:**
- "convites" vira "desafios";
- "agendados ou aceitos" vira "marcados";
- os acentos são corrigidos nos textos visíveis.

**Commit:** `Telas: Desafios abre no ultimo mes com jogos; textos`

### Task 4: Ranking (depois da revisão)

**Files:**
- Create: `src/lib/ui/window-label.ts`, com `windowOpensLabel(label: "Ponto azul" | "Desafios livres", opensAt: number, now: number): string | null`
  - mais de 24 h → `"<label> abre(m) em dd/mm às HH:MM"`;
  - até 24 h → contagem `hh:mm:ss`;
  - já passou → `null`.
- Test: `src/lib/ui/window-label.test.ts`
- Modify: `src/components/ranking/RankingList.tsx`
  - usa `windowOpensLabel`;
  - botão "Ir para minha posição" (`scrollIntoView` na linha do jogador);
  - uma linha no topo com o motivo de não poder desafiar, a partir dos motivos que o componente já calcula para esconder o botão.

**Testes:**
- mais de 24 h mostra a data no fuso do app;
- exatamente 24 h mostra a contagem;
- já passou devolve `null`.

**Commit:** `Telas: Ranking com data de abertura, ir para minha posicao e motivo`

### Task 5: Dashboard (depois da revisão)

**Files:**
- Create: `src/lib/ui/my-challenges.ts`, com `isCurrentOrPending(challenge: { status: string; scheduledFor: string }, roundMonth: string | null): boolean`
- Test: `src/lib/ui/my-challenges.test.ts`
- Modify:
  - `src/components/dashboard/DashboardCards.tsx`: datas da rodada, lista filtrada, datas sem segundos e textos;
  - `src/app/api/dashboard/route.ts`, se precisar.

**Testes:**
- desafio do mês da rodada entra;
- de mês antigo, concluído, sai;
- de mês antigo, sem resultado, entra;
- cancelado sai.

**Commit:** `Telas: Dashboard com datas da rodada e so desafios atuais`
