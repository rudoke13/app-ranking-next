# Dashboard do jogador (bloco 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Dashboard do jogador começa pelo que ele tem que fazer agora e mostra a posição, as estatísticas, sugestões de desafio, a situação e os últimos resultados.

**Architecture:** A regra de quem pode ser desafiado vira uma função pura compartilhada (`challenge-eligibility.ts`), usada pelo Ranking e pelas sugestões. Regras puras do Dashboard (`dashboard-player.ts`) decidem o estado do "O que fazer agora", as estatísticas, a sequência e as sugestões. Um carregador (`dashboard-player-loader.ts`) lê o banco e a rota `/api/dashboard` devolve um bloco `player` pronto para cada cartão. A tela troca os cartões antigos pelos novos; o formulário de resultado sai para um componente próprio, sem mudar o comportamento.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 6, `node:test` via tsx.

**Spec:** `docs/superpowers/specs/2026-12-03-dashboard-jogador-design.md`

## Global Constraints

- Textos em português com acentos; datas "04/11/2026 às 08:07", ano só quando não for o atual (`formatDayTimeInAppTz` já faz "04/11 às 08:07"); singular e plural certos.
- Mês de um jogo = mês do agendamento no horário de Brasília (`resolveChallengeMonthValue`); "A combinar" quando o jogo não tem data (`scheduledDateLabel`, `isDateToBeAgreed`).
- Mesmas contas do histórico: `gameOutcomeFor` (vencedor por `resolveChallengeWinner`; W.O. recebido = vitória; W.O. dado = derrota; W.O. duplo fora de vitória e derrota).
- `POST /api/challenges` não muda. Nenhuma tabela nova; nada gravado.
- Admin sem categoria continua com o quadro "Categorias" (1.1).
- Claro, escuro e celular (390px).

## Review Focus

1. Jogador com desafio da rodada já com resultado e mês ainda aberto: o "O que fazer agora" mostra o resultado, e as sugestões não aparecem (ele já tem jogo).
2. Jogador em licença ou com o mês salvo: nenhuma sugestão e nenhum botão Desafiar.
3. Jogador de acesso: sugestões a partir do limite de acesso, com "Se perder, você vai para o último lugar".
4. Jogador sem nenhum jogo: estatísticas com "—", sem sequência, sem gráfico, "Últimos resultados" vazio com texto.
5. Lançar resultado pelo Dashboard: os mesmos tipos de hoje (placar com tiebreak, W.O. de cada lado, W.O. duplo, desistência de cada lado) e o mesmo `POST /api/challenges/<id>/result`.

---

### Task 1: Regra compartilhada de quem pode ser desafiado

**Files:**
- Create: `src/lib/domain/challenge-eligibility.ts`, `src/lib/domain/challenge-eligibility.test.ts`
- Modify: `src/components/ranking/RankingList.tsx` (`activePlayerViews` usa a função)

**Interfaces:**
- Produces:
  - `type ChallengePhase = ChallengeWindowState["phase"]`
  - `type ChallengeViewer = { userId: number; position: number; isBlue: boolean; blueCanChallengeInOpen: boolean; isAccess: boolean; isSuspended: boolean; hasChallenge: boolean; monthLocked: boolean }`
  - `type ChallengeTarget = { userId: number; position: number; isBluePoint: boolean; isSuspended: boolean; hasChallenge: boolean }`
  - `type ChallengeRules = { phase: ChallengePhase; maxUp: number; accessThreshold: number | null }`
  - `challengeTypeAllowed(viewer, phase): boolean` — o `typeAllowed` de hoje.
  - `showChallengeTo(viewer, target, rules): boolean` — o `showChallengeButton` de hoje sem o modo edição (alcance ou acesso, alvo não suspenso, não é o próprio, não é azul contra azul na janela azul, viewer não suspenso).
  - `canChallengeNow(viewer, target, rules): boolean` — o `canChallenge` de hoje (mostra + fase "blue"/"open" + tipo permitido + mês não travado + nenhum dos dois com jogo).
  - `challengeableNow(viewer, targets, rules): ChallengeTarget[]` — os que `canChallengeNow`, em ordem de posição.

- [ ] **Step 1: Testes** (`challenge-eligibility.test.ts`), com `rules = { phase: "open", maxUp: 10, accessThreshold: 30 }` e viewer na 20ª:
  - alcance: 10º e 19º sim; 9º (11 acima), 20º (ele mesmo) e 21º (abaixo) não;
  - acesso: viewer de acesso na 45ª desafia 30º a 44º e não 29º, sem o limite de 10;
  - janela azul (`phase: "blue"`): viewer azul desafia não azul; azul contra azul não; viewer não azul não desafia (`challengeTypeAllowed` falso) mas `showChallengeTo` continua verdadeiro (mostra a contagem como hoje);
  - janela livre: azul que já usou a janela azul (`blueCanChallengeInOpen: false`) não desafia; com `true`, desafia;
  - licença: viewer suspenso não vê nem desafia ninguém; alvo suspenso não aparece;
  - já tem jogo: viewer com jogo não desafia; alvo com jogo não pode ser desafiado (mas aparece);
  - mês salvo: `monthLocked` impede;
  - fases "before", "waiting_open", "after_open", "closed": ninguém desafia agora;
  - `challengeableNow` devolve em ordem de posição.
- [ ] **Step 2:** `npx tsx --test src/lib/domain/challenge-eligibility.test.ts` — Expected: FAIL (módulo não existe).
- [ ] **Step 3:** Implementar copiando as condições de `RankingList.tsx` (`activePlayerViews`, linhas do `typeAllowed` ao `canChallenge`).
- [ ] **Step 4:** Mesmo comando — Expected: PASS.
- [ ] **Step 5:** `RankingList.tsx` passa a chamar `showChallengeTo` e `canChallengeNow` (com `showChallenge` do modo edição e do mês passado por fora). `npm test`, tsc e eslint limpos.
- [ ] **Step 6:** Commit "Regra compartilhada de quem pode ser desafiado (Ranking e sugestões)".

### Task 2: Regras puras do Dashboard

**Files:**
- Create: `src/lib/domain/dashboard-player.ts`, `src/lib/domain/dashboard-player.test.ts`

**Interfaces:**
- Consumes: `GameOutcome` (`player-history.ts`), Task 1 (`ChallengePhase`).
- Produces:
  - `type RoundGame = { id: number; opponentName: string; opponentPosition: number | null; opponentPhone: string | null; scheduledFor: string; dateToBeAgreed: boolean; isChallenger: boolean; outcome: GameOutcome }`
  - `type NextActionInput = { suspended: boolean; monthSaved: boolean; roundMonth: string | null; roundGame: RoundGame | null; phase: ChallengePhase | null; windows: { roundStart: string; blueEnd: string | null; openStart: string; openEnd: string | null; matchesDeadline: string | null } | null; isBlue: boolean; challengeableCount: number }`
  - `type NextAction = { kind: "suspended" } | { kind: "saved"; month: string } | { kind: "game_done"; game: RoundGame; matchesDeadline: string | null } | { kind: "game_pending"; game: RoundGame; matchesDeadline: string | null } | { kind: "before_round"; month: string; opensAt: string; blueUntil: string; openFrom: string } | { kind: "blue_self"; until: string } | { kind: "blue_other"; until: string; openFrom: string } | { kind: "open"; count: number; until: string | null } | { kind: "closed" } | { kind: "no_round" }`
  - `nextAction(input: NextActionInput): NextAction` — o primeiro estado que valer, na ordem da tabela do spec.
  - `type PlayerStats = { year: { wins: number; losses: number; percent: number | null }; total: { wins: number; losses: number; percent: number | null }; asChallenger: { wins: number; losses: number }; asChallenged: { wins: number; losses: number }; walkoversGiven: number; walkoversReceived: number; retirements: number; streak: { kind: "win" | "loss"; count: number } | null }`
  - `playerStats(games: Array<{ month: string; outcome: GameOutcome }>, year: number): PlayerStats` — `games` do mais novo para o mais velho.
  - `streakText(streak): string | null` — "2 vitórias seguidas", "1 vitória", "3 derrotas seguidas", "1 derrota".
  - `type SuggestionInput = { target: ChallengeTarget; name: string; headToHead: { wins: number; losses: number; lastResults: Array<"win" | "loss"> }; recent: Array<"win" | "loss"> }` (`lastResults` e `recent` do mais novo para o mais velho)
  - `type Suggestion = SuggestionInput & { distance: number; reason: string | null; riskText: string }`
  - `pickSuggestions(input: { viewerPosition: number; isAccess: boolean; candidates: SuggestionInput[] }): Suggestion[]` — até 3 com `reason`, depois os outros por posição.

- [ ] **Step 1: Testes** (`dashboard-player.test.ts`):
  - `nextAction`, um caso por linha da tabela do spec, e a ordem: licença vence tudo; mês salvo vence jogo; jogo com resultado vence janela; jogo pendente (desafiante e desafiado); antes da rodada (`phase: "before"` e `"waiting_blue"`); azul na janela azul (`blue_self`) e não azul (`blue_other`); livre com N > 0 (`open`); livre com N = 0 e fases "after_open"/"closed" (`closed`); sem janelas (`no_round`).
  - `playerStats`: 2026 com 7V 4D → 64%; total 15V 10D → 60%; sem jogos → `percent: null`; W.O. dado conta W.O. duplo; desistência; papel separado só no ano; W.O. e desistências só no ano.
  - sequência: V V D → 2 vitórias; D → 1 derrota; W.O. duplo no meio interrompe (V, duplo, V → 1 vitória); pendente não conta; `streakText` no singular e no plural.
  - `pickSuggestions`:
    - critério 1: confronto a favor; "Você venceu os 2 últimos confrontos" (venceu todos os últimos N ≥ 2); "Você venceu 2 de 3 confrontos";
    - critério 2: "Perdeu os últimos 3 jogos" (seguidos), "Perdeu 2 dos últimos 3 jogos";
    - critério 3: só entre confronto empatado ou nenhum: "Maior ganho de posições com retrospecto equilibrado";
    - desempate pelo maior ganho de posições; um motivo por jogador; no máximo 3 com motivo; depois os outros por posição;
    - risco: "Se perder, você cai até o 24º" (posição + distância) e, no acesso, "Se perder, você vai para o último lugar".
- [ ] **Step 2:** `npx tsx --test src/lib/domain/dashboard-player.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mesmo comando — Expected: PASS.
- [ ] **Step 5:** Commit "Dashboard: regras do O que fazer agora, estatísticas, sequência e sugestões".

### Task 3: Carregador e rota do Dashboard

**Files:**
- Create: `src/lib/domain/dashboard-player-loader.ts`
- Modify: `src/lib/domain/player-history-loader.ts` (exportar `gameSelect`, `toGameRow`, `monthOfGame` e a situação), `src/app/api/dashboard/route.ts`

**Interfaces:**
- Consumes: Tasks 1 e 2; `resolveChallengeWindows`, `toWindowState`, `openRoundQuery`, `isMonthSaved`, `getPlayerWalkoverPenaltyHistory`, `chartPoints`/`classifyHistoryMonths` do histórico, `lastMonthChangeFromRow` (já na rota).
- Produces: `loadDashboardPlayer({ rankingId, userId, now }): Promise<DashboardPlayer>` e, na rota, `data.player: DashboardPlayer | null` (null sem categoria):
  - `nextAction: NextAction`
  - `position: { current: number | null; lastMonthChange; rankingUpdatedAt: string | null; chart: Array<{ month: string; position: number }> }` (últimos 6 meses com posição final)
  - `stats: PlayerStats`
  - `suggestions: { canChallenge: boolean; count: number; items: Suggestion[] }` (só com `canChallenge`)
  - `situation: HistorySituation`
  - `lastResults: Array<{ id: number; month: string; outcome: GameOutcome; opponentName: string }>` (3, categoria atual)
  - `rankingId: number`
- Regras de leitura (iguais à rota do Ranking, para nunca sugerir quem o botão recusaria): ponto azul efetivo e "azul pode desafiar na janela livre" como em `players/route.ts`; "tem jogo" = desafio do mês da rodada com status scheduled/accepted/completed; `monthLocked` por `savedMonthBlockReason`; acesso por `accessApplies`.
- A rota deixa de mandar `received`, `licensePlayers`, `inactivePlayers`, `myChallenges`, `recentResults` e os números do clube para quem tem categoria; o admin sem categoria continua com `categories`. O telefone do adversário vai só no jogo da rodada (`roundGame.opponentPhone`, para o WhatsApp, como hoje).

- [ ] **Step 1:** Exportar do histórico o que o carregador reaproveita; `npm test` verde.
- [ ] **Step 2:** Escrever o carregador (consultas em paralelo; jogos do jogador na categoria uma vez só, servindo estatísticas, sequência e últimos resultados; confronto direto e últimos 3 de cada candidato numa consulta só).
- [ ] **Step 3:** Rota usa o carregador; tsc, eslint, `npm test`.
- [ ] **Step 4:** Conferir no app de teste (banco Docker) as respostas da rota para: jogador com jogo pendente, com resultado, sem jogo na janela livre, em licença, de acesso, sem categoria (admin).
- [ ] **Step 5:** Commit "Dashboard: carregador do jogador e rota com os dados de cada cartão".

### Task 4: Formulário de resultado num componente próprio

**Files:**
- Create: `src/components/dashboard/ChallengeResultForm.tsx`
- Modify: `src/components/dashboard/DashboardCards.tsx`

**Interfaces:**
- Produces: `ChallengeResultForm({ challenge: { id: number; scheduledFor: string; challengerName: string; challengedName: string }, onDone: () => void, onCancel: () => void })` — os mesmos campos, validações, textos e chamadas de hoje (`handleSaveSchedule`, `handleSaveResult`).

- [ ] **Step 1:** Mover o formulário e os dois tratadores para o componente, sem mudar texto nem payload.
- [ ] **Step 2:** tsc, eslint, `npm test`.
- [ ] **Step 3:** Commit "Dashboard: formulário de resultado num componente próprio".

### Task 5: Tela nova do Dashboard do jogador

**Files:**
- Modify: `src/components/dashboard/DashboardCards.tsx`

**Interfaces:**
- Consumes: `data.player` (Task 3), `ChallengeResultForm` (Task 4), `PositionChart` (compacto), `PositionChangeExplanation`, `buildWhatsAppUrl`, `scheduledDateLabel`.

- [ ] **Step 1:** Cartões na ordem do spec: O que fazer agora; Minha posição; Minhas estatísticas; Sugestões de desafio (com `id` para o "Ver sugestões" rolar até ele); Situação; Últimos resultados. Textos exatos do spec.
- [ ] **Step 2:** Desafiar pelas sugestões: o mesmo `POST /api/challenges` do Ranking (`ranking_id`, `challenged_id`, `scheduled_for` agora); erro do servidor aparece no cartão; depois recarrega o Dashboard.
- [ ] **Step 3:** Sai: "Bem-vindo de volta", "Rodada do mês" com números do clube, "Jogadores em licença", "Jogadores inativos", "Histórico de desafios recebidos", "Meus desafios", "Resultados recentes" (para quem tem categoria). Admin sem categoria: como hoje.
- [ ] **Step 4:** tsc, eslint, `npm test`.
- [ ] **Step 5:** Commit "Dashboard do jogador: O que fazer agora, posição, estatísticas, sugestões, situação e últimos resultados".

### Task 6: Conferência no app

- [ ] **Step 1:** Build com env falso; app de teste no banco Docker; navegador 390px, claro e escuro, nos estados da Task 3 Step 4. Lançar um resultado (placar com tiebreak) e um W.O. pelo Dashboard. Desafiar pela sugestão.
- [ ] **Step 2:** Conferir que o jogador continua vendo quem está em licença no Ranking.
- [ ] **Step 3:** Banco real, só leitura (se o pool do Supabase estiver livre): montar o bloco `player` de 3 jogadores reais (com jogo, sem jogo, acesso) e comparar vitórias, derrotas e posições finais com o histórico deles.
- [ ] **Step 4:** Fotos de tela para o usuário.
