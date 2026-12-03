# Histórico do jogador — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tela "Meu histórico" (`/historico`) com todo o histórico do jogador por ano, a mesma tela no olhinho do Ranking (com confronto direto), e o "Por que mudou?" novo.

**Architecture:** Funções puras em `src/lib/domain/player-history.ts` decidem meses, resumo, gráfico e confronto direto; um loader lê o banco e uma rota nova devolve um ano. Um componente cliente `PlayerHistory` desenha a tela e é usado na página nova e no olhinho. O texto do "Por que mudou?" muda em `src/lib/ui/position-change-text.ts`, que já é usado pelo Dashboard.

**Tech Stack:** Next.js 16 (app router), React 19, TypeScript, Prisma 6, testes `node:test` via `npm test` (tsx).

**Spec:** `docs/superpowers/specs/2026-12-03-historico-jogador-design.md`

## Global Constraints

- Não mudar o cálculo do ranking nem dados gravados; nenhuma tabela ou coluna nova.
- Português com acentos; datas "04/11/2026 às 08:07" (ano só quando não for o atual); singular e plural certos ("1 jogo", "1 vitória").
- Funciona no modo claro, no escuro e no celular.
- Mês de um jogo = mês do agendamento no horário de Brasília (`resolveChallengeMonthValue`, `challengesInPeriod`).
- Nome e sobrenome nas explicações e no histórico (não o apelido).
- Meses até out/2026 (antes de `CURRENT_RULES_FROM = "2026-11"`): explicação só com fatos e o aviso "Mês calculado pela regra anterior".
- Nunca rodar nada no banco de produção; testes de tela só no banco descartável (Docker `ranking-fluxo-teste`, porta 55432). Build com o env falso.
- O "Ver por quê" do Dashboard (rota antiga `/api/rankings/[id]/players/[userId]/history?month=`) tem que continuar funcionando.

## Review Focus

1. Jogador que mudou de categoria abre "Meu histórico": a aba da categoria antiga abre (sem 404) e a lista para no último mês dele lá.
2. Mês em que o jogador entrou no meio (sem posição de início): aparece com "Entrou no ranking", sem quebrar resumo nem gráfico.
3. Jogo sem vencedor gravado mas com placar (2025): conta como vitória/derrota pelo placar.
4. Desafiante de acesso que perdeu (foi para o último lugar): a explicação não diz "podia cair até o Nº".
5. Outro jogador abre o olhinho de alguém de categoria só para inscritos sem estar inscrito: 403, como hoje.

---

### Task 1: Texto novo do "Por que mudou?"

**Files:**
- Modify: `src/lib/domain/position-change.ts` (OwnGame ganha `retired`; MonthGame ganha `challengerRetired`/`challengedRetired`)
- Modify: `src/lib/ui/position-change-text.ts`
- Modify: `src/lib/domain/position-change-loader.ts` (nome e sobrenome, desistência, mês, último lugar)
- Modify: `src/components/ranking/PositionChangeDetails.tsx` (links de regra, título da lista, aviso de regra anterior)
- Test: `src/lib/ui/position-change-text.test.ts`, `src/lib/domain/position-change.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type RuleRef = "7.1" | "7.3" | "7.4" | "7.6" | "7.7" | "7.8" | "7.9"
  export type ExplanationLine = { text: string; rules: RuleRef[] }
  export type PositionChangeText = {
    summary: string
    delta: number | null
    own: ExplanationLine[]
    passedAhead: { items: string[]; more: number }
    fellBehind: { title: string; items: string[]; more: number }
    passedRule: RuleRef | null   // "7.1" quando alguém passou à frente vencendo (substitui showRule)
    legacy: boolean              // mês antes de CURRENT_RULES_FROM
  }
  export const CURRENT_RULES_FROM = "2026-11"
  export function playerFullName(user: { first_name: string | null; last_name: string | null; nickname: string | null } | undefined, userId: number): string
  export function ruleHref(rule: RuleRef): string   // "/regulamento#item-7-4"
  export function describePositionChange(change: PositionChange, context: {
    nameOf: (userId: number) => string
    penaltyReasons: WalkoverPenaltyReason[]
    month: string          // "2026-11"
    lastPosition: number   // maior posição de fim do mês (último lugar)
  }): PositionChangeText
  ```
  `OwnGame.retired: boolean` = o próprio jogador desistiu.

- [ ] **Step 1: Reescrever os testes de `position-change-text.test.ts` para o texto novo**

  Contexto padrão dos testes: `{ nameOf, penaltyReasons: [], month: "2026-11", lastPosition: 40 }`, nomes "Ana Souza" (1), "Bia Lima" (2), "Carla Dias" (3). Asserções (texto exato):
  ```ts
  // desafiante perdeu, caiu até o limite: 15º desafiou Ana (12º), terminou 18º
  own → [{ text: "Desafiou Ana Souza (12º), 3 posições acima, e perdeu: podia cair até o 18º (limite de queda).", rules: ["7.4"] }]
  // caiu menos que o limite (terminou 17º): mesma linha com rules ["7.4","7.3"]
  fellBehind.title → "Caiu menos que o limite porque ficaram atrás:"
  // sem ter perdido como desafiante: fellBehind.title → "Caíram para trás:"
  // 1 posição acima: "..., 1 posição acima, e perdeu: ..."
  // desistência própria: "Desafiou Ana Souza (12º), 3 posições acima, e perdeu por desistência: podia cair até o 18º (limite de queda)."
  // W.O. dado como desafiante: "Não compareceu contra Ana Souza (12º), 3 posições acima (W.O.): podia cair até o 18º (limite de queda)." rules ["7.4"]
  // terminou 1 abaixo do limite (19º), sem penalidade: linha extra
  { text: "Terminou 1 abaixo do limite: outro jogador que perdeu tinha ranking melhor.", rules: ["7.4"] }
  // acesso: terminou em lastPosition (40º) e acima do limite+1, sem penalidade
  own → [{ text: "Desafiou Ana Souza (12º) num desafio de acesso e perdeu: foi para o último lugar.", rules: ["7.1"] }]
  // perdeu e terminou acima do início (15º → 14º): linha extra
  { text: "Subiu junto com a fila: quem caiu para trás tinha ranking pior e quem venceu não podia passá-lo.", rules: ["7.6"] }
  // W.O. duplo: "W.O. duplo com Ana Souza: podia cair até o 16º." rules ["7.4"]
  // desafiante venceu: "Desafiou Ana Souza (12º) e venceu." rules ["7.1"]
  // desafiado venceu: "Defendeu a posição contra Ana Souza (18º) e venceu." rules []
  // desafiado perdeu: "Defendeu a posição contra Ana Souza (18º) e perdeu: fica atrás de quem o venceu." rules ["7.7"]
  // desafiado deu W.O.: "Não compareceu contra Ana Souza (W.O.): fica atrás de quem o venceu." rules ["7.7"]
  // W.O. recebido como desafiante: "Ana Souza (12º) não compareceu (vitória por W.O.)." rules ["7.1"]; como desafiado: rules []
  // penalidade: { text: "Perdeu 10 posições pela penalidade de W.O. (2 seguidos).", rules: ["7.8"] }
  // sem jogo e mudou: { text: "Mudança sem jogo no mês (licença ou ajuste da administração).", rules: ["7.9"] }
  // não jogou: [{ text: "Não jogou neste mês.", rules: [] }]
  // passou à frente vencendo → passedRule "7.1"; senão null
  // legacy (month "2026-10"): legacy true; linhas simples sem limite e sem extras:
  //   "Desafiou Ana Souza (12º) e perdeu.", rules []; sem linha de penalidade mesmo com penaltyReasons; passedRule null; fellBehind.title "Caíram para trás:"
  // playerFullName: { first_name: "Ana", last_name: "Souza", nickname: "Aninha" } → "Ana Souza"; só apelido → "Aninha"; undefined → "Jogador 3"
  // ruleHref("7.4") → "/regulamento#item-7-4"
  ```
  Distância = início do jogador − início do adversário; limite = início + distância (W.O. duplo: início + 1). O resumo (`summary`, `delta`) não muda; mantenha os testes atuais dele.

- [ ] **Step 2: Rodar e ver falhar**

  Run: `npx tsx --test src/lib/ui/position-change-text.test.ts`
  Expected: FAIL (tipos e textos novos não existem).

- [ ] **Step 3: Implementar em `position-change-text.ts`**

  `shortPlayerName` sai (o loader passa a usar `playerFullName`). Linhas extras (7.4 de 1 abaixo, 7.6) só fora do legacy e só quando o jogador perdeu como desafiante ou teve W.O. duplo. Com penalidade aplicada, não gerar a linha "1 abaixo" nem tratar como acesso (a penalidade explica a queda extra).

- [ ] **Step 4: Desistência no domínio**

  Em `position-change.ts`, `MonthGame` ganha `challengerRetired: boolean` e `challengedRetired: boolean`; `OwnGame.retired` = o próprio jogador desistiu. Teste em `position-change.test.ts`: jogo com `challengerRetired: true` → `ownGames[0].retired === true` para o desafiante e `false` para o desafiado. Rodar `npx tsx --test src/lib/domain/position-change.test.ts` (FAIL, depois PASS).

- [ ] **Step 5: Loader**

  `position-change-loader.ts`: selecionar `challenger_retired`/`challenged_retired`; `nameOf` usa `playerFullName`; passar `month` e `lastPosition` (maior posição de fim do mês) para `describePositionChange`.

- [ ] **Step 6: Tela da explicação**

  `PositionChangeDetails.tsx`: cada linha própria mostra o texto e, para cada regra, um link "Regra 7.x →" (`ruleHref`); a lista de quem caiu usa `fellBehind.title`; com `passedRule`, link no fim de "Passaram à frente"; com `legacy`, a frase "Mês calculado pela regra anterior." no fim. Remover `POSITION_RULE_TEXT`.

- [ ] **Step 7: Verificar**

  Run: `npm test 2>&1 | tail -5 && npx tsc --noEmit -p . 2>&1 | grep -v "^.next/" | head && npx eslint src`
  Expected: todos os testes passam; sem erros de tipo fora de `.next/`; eslint limpo.

- [ ] **Step 8: Commit** — `git commit -m "Por que mudou: limite de queda, nome e sobrenome, links das regras e meses da regra anterior"`

---

### Task 2: Regras puras do histórico

**Files:**
- Create: `src/lib/domain/player-history.ts`
- Test: `src/lib/domain/player-history.test.ts`

**Interfaces:**
- Consumes: `resolveChallengeWinner` (`src/lib/challenges/result.ts`).
- Produces:
  ```ts
  export type HistoryMonthKind = "recess" | "in_progress" | "closed" | "out"
  export type HistoryMonthPositions = {
    month: string; kind: HistoryMonthKind
    startPosition: number | null; endPosition: number | null
    endEstimated: boolean; awaitingClose: boolean
  }
  export type GameRow = {
    id: number; challengerId: number; challengedId: number
    status: string; winner: "challenger" | "challenged" | null
    challengerGames: number | null; challengedGames: number | null
    challengerTiebreak: number | null; challengedTiebreak: number | null
    challengerWalkover: boolean; challengedWalkover: boolean
    challengerRetired: boolean; challengedRetired: boolean
  }
  export type GameOutcome = {
    role: "challenger" | "challenged"; opponentId: number
    result: "win" | "loss" | "double_wo" | "pending"
    score: string | null          // do ponto de vista do jogador: "6/4", "7/6 (7/5)"; null em W.O. ou sem placar
    walkoverGiven: boolean; walkoverReceived: boolean; retired: boolean
  }
  export function monthRange(first: string, last: string): string[]                 // inclusivo, crescente
  export function classifyHistoryMonths(input: {
    months: string[]; roundMonths: Set<string>; openMonth: string | null
    starts: Map<string, number>; ends: Map<string, number>   // posições do jogador por mês
    nextStartOf: (month: string) => number | null             // posição de início do jogador no próximo mês com foto de início
    gameMonths: Set<string>
  }): HistoryMonthPositions[]
  export function gameOutcomeFor(userId: number, row: GameRow): GameOutcome
  export type YearSummary = {
    games: number; wins: number; losses: number; walkovers: number; retirements: number
    best: { position: number; month: string } | null; worst: { position: number; month: string } | null
  }
  export function summarizeYear(months: HistoryMonthPositions[], outcomes: GameOutcome[]): YearSummary
  export function chartPoints(months: HistoryMonthPositions[]): Array<{ month: string; position: number }>
  export type HeadToHead = { wins: number; losses: number; items: Array<{ month: string; viewerRole: "challenger" | "challenged"; result: GameOutcome["result"]; score: string | null; walkover: boolean; retired: boolean }> }
  export function headToHead(viewerId: number, rows: Array<GameRow & { month: string }>): HeadToHead
  export function defaultYear(months: HistoryMonthPositions[], todayYear: number): number
  export function availableYears(months: HistoryMonthPositions[]): number[]           // decrescente
  ```

- [ ] **Step 1: Testes que falham** (`player-history.test.ts`)
  ```ts
  monthRange("2025-11", "2026-02") → ["2025-11","2025-12","2026-01","2026-02"]
  // classifyHistoryMonths, rodadas em 2025-11, 2026-02, 2026-11, 2027-02; openMonth "2027-02"
  "2025-12" → kind "recess"
  "2025-11" sem foto de fim, nextStartOf → 20 → { kind: "closed", endPosition: 20, endEstimated: true }
  "2026-11" com início 19 e fim 18 → { kind: "closed", startPosition: 19, endPosition: 18, endEstimated: false, awaitingClose: false }
  "2027-02" com início 18 e sem fim → { kind: "in_progress", endPosition: null }
  "2027-02" com início e fim → { kind: "closed", awaitingClose: true }
  mês com rodada, sem posição e sem jogo → kind "out"
  mês com rodada, sem início mas com fim (entrou no meio) → kind "closed", startPosition null
  // gameOutcomeFor
  winner null, 6x4 para o desafiante, olhando o desafiado → { role: "challenged", result: "loss", score: "4/6" }
  W.O. do desafiado, olhando o desafiante → { result: "win", walkoverReceived: true, score: null }
  W.O. dos dois → result "double_wo", walkoverGiven true
  desafiado desistiu, olhando o desafiado → { result: "loss", retired: true }
  status "scheduled" sem placar → result "pending"
  // summarizeYear: 2 vitórias (1 por W.O. recebido), 1 derrota (W.O. dado), 1 W.O. duplo, 1 pendente
  → { games: 4, wins: 2, losses: 1, walkovers: 2, retirements: 0 } (pendente não conta em games)
  best/worst pelas posições finais (inclui estimadas), com o mês; sem posição final → null
  // chartPoints: só meses com endPosition, em ordem crescente de mês; recesso fora
  // headToHead(viewer=1): 2 vitórias de 1, 1 derrota → { wins: 2, losses: 1 }, items do mais novo para o mais velho; W.O. duplo não conta
  // defaultYear: último mês com endPosition em 2026 → 2026; nenhum mês com fim → ano do último mês; vazio → todayYear
  // availableYears: [2027, 2026, 2025] (anos com algum mês que não é recesso)
  ```
- [ ] **Step 2:** `npx tsx --test src/lib/domain/player-history.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar. Placar com tiebreak: "7/6 (7/5)" quando os dois tiebreaks existem. `result` usa `resolveChallengeWinner`; jogo cancelado nunca chega aqui (o loader filtra).
- [ ] **Step 4:** Rodar de novo → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Histórico: regras puras de meses, resumo, gráfico e confronto direto"`

---

### Task 3: Loader e rota do histórico por ano

**Files:**
- Create: `src/lib/domain/player-history-loader.ts`
- Create: `src/app/api/players/[userId]/history/route.ts`
- Modify: `src/lib/domain/player-history.ts` (função de acesso)
- Test: `src/lib/domain/player-history.test.ts`

**Interfaces:**
- Consumes: Task 1 (`loadPositionChanges`, `playerFullName`), Task 2 (todas), `getPlayerWalkoverPenaltyHistory`, `openRoundQuery`, `canManageRanking`.
- Produces:
  ```ts
  export function canViewHistory(input: {
    isSelf: boolean; canManage: boolean; hasHistory: boolean
    targetIsMember: boolean; onlyEnrolled: boolean; viewerIsMember: boolean; rankingActive: boolean
  }): "ok" | "forbidden" | "not_found"
  export type HistoryGameView = GameOutcome & { id: number; opponentName: string; opponentStart: number | null; dateLabel: string | null }
  export type HistoryMonthView = HistoryMonthPositions & {
    label: string; bluePoint: boolean; games: HistoryGameView[]; positionChange: PositionChangeText | null
  }
  export type PlayerHistoryPayload = {
    player: { userId: number; name: string; avatarUrl: string | null }
    ranking: { id: number; name: string }
    categories: Array<{ id: number; name: string }>   // só no próprio histórico; senão []
    years: number[]; year: number
    situation: { position: number | null; bluePoint: boolean; consecutive: number; consecutiveTrigger: number; yearCount: number | null; yearTrigger: number; yearRuleStart: string } | null
    currentMonth: HistoryMonthView | null              // mês da rodada aberta, fora da lista do ano
    summary: YearSummary
    chart: Array<{ month: string; position: number }>
    months: HistoryMonthView[]                          // do ano, mais novo primeiro, sem o currentMonth
    headToHead: (HeadToHead & { items: Array<HeadToHead["items"][number] & { rankingName: string }> }) | null
  }
  export async function loadPlayerHistory(input: { rankingId: number; userId: number; viewerId: number; year: number | null; now: Date }): Promise<PlayerHistoryPayload>
  ```
  Rota: `GET /api/players/[userId]/history?ranking=<id>&year=<yyyy>` → `{ ok: true, data: PlayerHistoryPayload }`; 401 sem sessão; 400 parâmetros inválidos; 403/404 por `canViewHistory`. Sem `ranking`: a categoria atual do jogador (primeira por id), senão a primeira de `categories`.

- [ ] **Step 1: Testes de `canViewHistory`** (casos do spec)
  ```ts
  próprio, sem vínculo atual, com histórico → "ok" (mesmo onlyEnrolled e ranking inativo)
  próprio, sem histórico → "not_found"
  outro jogador, alvo é membro, categoria aberta → "ok"
  outro, onlyEnrolled e quem olha não é membro → "forbidden"
  outro, alvo não é membro → "not_found"
  admin/colaborador (canManage) → "ok" se alvo é membro ou tem histórico
  ranking inativo e não é o próprio nem canManage → "not_found"
  ```
- [ ] **Step 2:** `npx tsx --test src/lib/domain/player-history.test.ts` → FAIL; implementar `canViewHistory`; PASS.
- [ ] **Step 3: Loader** — consultas:
  1. vínculo atual do alvo e de quem olha, ranking (nome, ativo, `only_for_enrolled_players`);
  2. meses com rodada da categoria (`rounds` com `ranking_id` da categoria ou `null`);
  3. rodada aberta atual (`openRoundQuery(rankingId)`, senão global);
  4. fotos da categoria (`ranking_snapshots`, início e fim, todos os jogadores) de janeiro do ano até março do ano seguinte — servem para as posições do jogador, a posição de início dos adversários e o início estimado;
  5. desafios do jogador na categoria, não cancelados (todos os meses, para saber primeiro e último mês; o ano usa os do ano);
  6. `blue_point_history` do jogador no ano;
  7. `loadPositionChanges` para os meses fechados do ano com foto de fim (passando as razões de penalidade de `getPlayerWalkoverPenaltyHistory(rankingId, userId, <último mês do ano>, 12)` com `penaltyStatus === "applied"`);
  8. só no próprio histórico: categorias com histórico (rankings em que o jogador tem foto ou desafio) e a situação (`getPlayerWalkoverPenaltyHistory` com o mês de hoje; ponto azul = `is_blue_point` do vínculo atual);
  9. só quando quem olha ≠ alvo e quem olha é jogador: desafios concluídos entre os dois em qualquer categoria (com o nome da categoria).
  Primeiro mês = menor entre a primeira foto do jogador na categoria e o primeiro jogo; último = mês da rodada aberta se ele é membro atual, senão o último mês com foto ou jogo. Nomes com `playerFullName`. `dateLabel` com `scheduledDateLabel` e o formato de data do app. Selo de ponto azul do mês = `blue_point_history`; no mês da rodada aberta, também `is_blue_point` atual (como hoje).
- [ ] **Step 4: Rota** — fina: sessão, parâmetros (zod: `ranking` inteiro positivo opcional, `year` 2000–2100 opcional), `canViewHistory`, `loadPlayerHistory`, cabeçalhos `no-store` como a rota antiga.
- [ ] **Step 5: Verificar** — `npm test 2>&1 | tail -5`, `npx tsc --noEmit -p . 2>&1 | grep -v "^.next/" | head`, `npx eslint src` → limpos.
- [ ] **Step 6: Commit** — `git commit -m "Histórico: rota por ano com meses, resumo, explicação e confronto direto"`

---

### Task 4: Tela "Meu histórico" e botão no Perfil

**Files:**
- Create: `src/components/history/PlayerHistory.tsx` (cliente; recebe `userId`, `rankingId?`, `isSelf`; busca a rota da Task 3)
- Create: `src/components/history/PositionChart.tsx` (SVG à mão)
- Create: `src/app/(app)/historico/page.tsx`
- Modify: `src/app/(app)/perfil/page.tsx` (tira `ProfileHistoryTabs`, põe o botão "Ver meu histórico" → `/historico`)
- Delete: `src/components/profile/ProfileHistoryTabs.tsx` (se nada mais usar)

**Interfaces:**
- Consumes: `PlayerHistoryPayload` (Task 3), `PositionChangeSummary`/`PositionChangeExplanation` (Task 1), `formatMonthYearPt`.
- Produces: `export default function PlayerHistory(props: { userId: number; rankingId?: number; isSelf: boolean }): JSX.Element` e `export function PositionChart(props: { points: Array<{ month: string; position: number }>; compact?: boolean }): JSX.Element | null` (o Dashboard usa `compact`).

- [ ] **Step 1:** `PositionChart`: linha com 1º no topo (eixo invertido), rótulos de mês curtos ("fev", "mar"), menor e maior posição no eixo; menos de 2 pontos → `null`. Cores por classes do tema (`text-primary`, `stroke-current`) para funcionar no claro e no escuro; `viewBox` com largura fluida.
- [ ] **Step 2:** `PlayerHistory`, na ordem do spec:
  - cabeçalho (nome no olhinho; "Meu histórico" no próprio);
  - abas de categoria (só com 2+ em `categories`);
  - linha de situação (só `situation`; "(vale a partir de 2027)" quando `yearCount === null`);
  - confronto direto (só `headToHead`; "Vocês ainda não se enfrentaram." sem itens; "você 2 × 1 <nome>");
  - cartão do mês atual (`currentMonth`): "Em andamento" ou, com `awaitingClose`, posição final e "aguardando o fechamento";
  - seletor de ano (`years`);
  - resumo do ano (singular/plural: "1 jogo", "1 vitória", "1 derrota", "1 desistência");
  - gráfico;
  - meses:
    - recesso: "Recesso";
    - out: "Fora do ranking neste mês";
    - estimada: "(estimada)" e sem "Por que mudou?";
    - jogos: "Desafiou <nome> (<pos>º)" ou "Desafiado por <nome> (<pos>º)", depois placar ou "W.O." ou "Desistência", depois Vitória/Derrota/W.O. duplo/Pendente.
  - Trocar ano ou aba refaz a busca.
- [ ] **Step 3:** Página `/historico`: usa a sessão como os outros (`src/app/(app)/perfil/page.tsx` de modelo), renderiza `PlayerHistory` com `isSelf`. Perfil: botão "Ver meu histórico".
- [ ] **Step 4: Verificar** — `npx tsc --noEmit -p . 2>&1 | grep -v "^.next/" | head` e `npx eslint src` limpos; `npm test` passa.
- [ ] **Step 5: Commit** — `git commit -m "Tela Meu histórico e botão no Perfil"`

---

### Task 5: Olhinho do Ranking com a mesma tela

**Files:**
- Modify: `src/components/ranking/RankingList.tsx` (o conteúdo do overlay do olhinho passa a ser `<PlayerHistory userId rankingId isSelf={false ou true se for o próprio} />`; sai o efeito que busca a rota antiga e os tipos e helpers duplicados que ficarem sem uso)

**Interfaces:**
- Consumes: `PlayerHistory` (Task 4).

- [ ] **Step 1:** Trocar o conteúdo do overlay (mantém o contêiner, o fechar com Esc/clique fora e o foco). Clicar no próprio nome abre com `isSelf`.
- [ ] **Step 2:** Remover o que ficou sem uso (o eslint aponta).
- [ ] **Step 3: Verificar** — tsc, eslint, `npm test`.
- [ ] **Step 4: Commit** — `git commit -m "Olhinho do Ranking usa a tela de histórico, com confronto direto"`

---

### Task 6: Conferência no app

- [ ] **Step 1:** Build com o env falso (memória `build-local-sem-banco-real`) e subir a cópia standalone na porta 3100 contra o banco descartável (`ranking-fluxo-teste`), sem `.env`.
- [ ] **Step 2:** No banco descartável, montar dados: 1 categoria com rodadas fechadas (com fotos de início e fim), um mês de recesso, um mês só com foto de início (estimado), rodada aberta, jogadores com vitória, derrota, W.O. e desistência, e um jogador com histórico em 2 categorias.
- [ ] **Step 3:** Conferir no navegador (celular 390px, claro e escuro):
  - Meu histórico: abas, ano, resumo, gráfico, recesso, estimada e mês atual;
  - olhinho com confronto direto;
  - "Por que mudou?" com links;
  - Perfil com o botão;
  - "Ver por quê" do Dashboard funcionando.
- [ ] **Step 4:** `npm test`, tsc, eslint, build; tudo limpo.
- [ ] **Step 5:** Produção, só leitura: rodar o loader de um jogador real (sem imprimir e-mail ou telefone) e conferir que nov/2026 mostra posição de início e fim iguais ao Perfil de hoje e que out/2026 vem com `legacy`.
