# Explicação da mudança de posição (item 4) — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** mostrar, em cada mês salvo, onde o jogador começou e terminou e por quê. Aparece no histórico (Perfil e janela do Ranking) e no quadro "Sua posição" do Dashboard.

**Architecture:**
- Uma função pura compara as posições de início e de fim do mês e acha quem cruzou o jogador, com o motivo de cada um tirado dos jogos do mês.
- Outra função pura transforma isso em texto.
- Um carregador busca os dados de 3 meses de uma vez e a rota de histórico devolve o texto pronto.
- Um componente desenha o texto no Perfil, na janela do Ranking e no Dashboard.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 6, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-03-explicacao-posicao-design.md`

## Global Constraints

- Não muda cálculo, regra, posição gravada nem banco. Só lê `ranking_snapshots`, `challenges` e `users`.
- O mês do desafio é o mês de `scheduled_for` (`resolveChallengeMonthValue`). Só entram desafios `completed`.
- Quem venceu é lido como no cálculo do mês: `buildMonthEvents` (`src/lib/domain/month-flow.ts`). `challenger_walkover` / `challenged_walkover` = aquele jogador não compareceu.
- "Mês salvo" = existe `snapshot_type = 'end'` do mês naquela categoria.
- O texto não usa "você". Acentos corretos. Nome = apelido, senão nome e sobrenome, como no "Como foi calculado" do admin.
- No máximo 5 nomes por lista; o resto vira "e mais N".

## Review Focus

1. **Categoria sem posição de início gravada naquele mês** (meses antigos, ranking 5): não aparece nada e nada quebra. Teste no Task 1.
2. **Jogador que entrou no mês, ou que estava na posição de fim mas não na de início:** mostra "Entrou no ranking neste mês, em Bº" e nenhuma lista. Testes nos Tasks 1 e 2.
3. **Adversário que depois saiu da categoria:** o nome aparece mesmo assim. O carregador busca os nomes na tabela `users`, não nas inscrições. Conferido no navegador e na produção, Task 3.
4. **Jogador desafiado duas vezes no mês:** os dois jogos aparecem. Teste no Task 2.
5. **Dashboard de um jogador que não estava no último mês salvo:** não mostra variação nem "Ver por quê". Teste no Task 4.

---

### Task 1: quem cruzou o jogador (cálculo puro)

**Files:**
- Create: `src/lib/domain/position-change.ts`
- Test: `src/lib/domain/position-change.test.ts`

**Interfaces:**
- Produces:
```ts
export type MonthGame = {
  challengerId: number
  challengedId: number
  result: "challenger_win" | "challenger_loss" | "double_wo"
  challengerWalkover: boolean // desafiante não compareceu
  challengedWalkover: boolean
}
export type CrossReason =
  | { kind: "won"; opponentId: number; opponentStart: number | null }
  | { kind: "lost_challenge"; opponentId: number }
  | { kind: "lost_defense"; opponentId: number }
  | { kind: "walkover"; opponentId: number }
  | { kind: "double_walkover"; opponentId: number }
  | { kind: "entered" }
  | { kind: "left" }
  | { kind: "other" }
export type CrossedPlayer = { userId: number; startPosition: number | null; reason: CrossReason }
export type OwnGame = {
  role: "challenger" | "challenged"
  opponentId: number
  opponentStart: number | null
  outcome: "won" | "lost" | "walkover_given" | "walkover_received" | "double_walkover"
}
export type PositionChange = {
  userId: number
  startPosition: number | null
  endPosition: number
  ownGames: OwnGame[]
  passedAhead: CrossedPlayer[]
  fellBehind: CrossedPlayer[]
}
export function explainPositionChange(input: {
  userId: number
  start: Map<number, number>
  end: Map<number, number>
  games: MonthGame[]
}): PositionChange | null
```

**Regras de `explainPositionChange`:**
- Devolve `null` se `start` está vazio ou se o jogador não está em `end`.
- O jogador não está em `start`: `startPosition: null` e as duas listas vazias.
- Subiu por conta própria: venceu como desafiante.
- Caiu por conta própria: perdeu qualquer jogo, como desafiante ou como desafiado, ou teve W.O. duplo.
- **passedAhead:** X que começou abaixo e terminou acima, ou que não estava em `start` e terminou acima.
  - X entrou no mês: motivo `entered`.
  - X venceu como desafiante: motivo `won`, com o adversário dele.
  - Senão, se o jogador caiu por conta própria: X fica de fora.
  - Senão: motivo `other`.
- **fellBehind:** X que começou acima e terminou abaixo, ou que começou acima e não está em `end`.
  - X saiu do ranking: motivo `left`.
  - X caiu por conta própria: o motivo vem do primeiro jogo em que X perdeu.
    - Deu W.O. sozinho: `walkover`.
    - W.O. duplo: `double_walkover`.
    - Era desafiante: `lost_challenge`.
    - Senão: `lost_defense`.
  - Senão, se o jogador subiu por conta própria: X fica de fora.
  - Senão: motivo `other`.
- Adversário direto do jogador nunca entra nas listas.
- As duas listas são ordenadas por `startPosition` crescente, com `null` no fim.
- **ownGames:** todos os jogos do jogador, na ordem de `games`.
  - `walkover_given`: ele não compareceu e o outro sim.
  - `walkover_received`: o outro não compareceu e ele sim.
  - `double_walkover`: W.O. duplo.
  - Senão: `won` ou `lost`.

- [ ] **Step 1: Write the failing tests**

Fixture: `const ids = (n: number) => new Map(Array.from({ length: n }, (_, i) => [i + 1, i + 1]))` (início: usuário i na posição i). `game(a, b, result, wa = false, wb = false)` monta um `MonthGame`.

- `"não jogou e caiu 2: lista quem passou à frente e quem venceu"`
  - start `ids(8)`, jogos `game(7,2,"challenger_win")` e `game(8,3,"challenger_win")`;
  - end `{1:1, 7:2, 2:3, 8:4, 3:5, 4:6, 5:7, 6:8}`;
  - usuário 4:
    - `startPosition 4`, `endPosition 6`, `ownGames []`;
    - `passedAhead` = `[{userId:7,startPosition:7,reason:{kind:"won",opponentId:2,opponentStart:2}}, {userId:8,startPosition:8,reason:{kind:"won",opponentId:3,opponentStart:3}}]`;
    - `fellBehind []`.
- `"quem venceu não lista quem passou; lista quem caiu por conta própria"`
  - start `ids(8)`, jogos `game(6,3,"challenger_win")` e `game(2,1,"challenger_loss")`;
  - end `{1:1, 6:2, 3:3, 2:4, 4:5, 5:6, 7:7, 8:8}`;
  - usuário 6:
    - `ownGames` = `[{role:"challenger",opponentId:3,opponentStart:3,outcome:"won"}]`;
    - `fellBehind` = `[{userId:2,startPosition:2,reason:{kind:"lost_challenge",opponentId:1}}]`;
    - `passedAhead []`.
- `"desafiado que perdeu e caiu para trás aparece como lost_defense"`
  - start `ids(4)`, jogo `game(4,1,"challenger_win")`;
  - end `{4:1, 2:2, 1:3, 3:4}`;
  - usuário 2:
    - `fellBehind` = `[{userId:1,startPosition:1,reason:{kind:"lost_defense",opponentId:4}}]`;
    - `passedAhead` = `[{userId:4,startPosition:4,reason:{kind:"won",opponentId:1,opponentStart:1}}]`.
- `"W.O. duplo e W.O. de um lado"`
  - start `ids(6)`, jogos `game(3,1,"double_wo",true,true)` e `game(6,4,"challenger_win",false,true)`;
  - end `{2:1, 1:2, 6:3, 4:4, 3:5, 5:6}`;
  - usuário 2: `fellBehind` = `[{userId:1,startPosition:1,reason:{kind:"double_walkover",opponentId:3}}]`;
  - usuário 4:
    - `ownGames` = `[{role:"challenged",opponentId:6,opponentStart:6,outcome:"walkover_given"}]`;
    - `fellBehind` = `[{userId:3,startPosition:3,reason:{kind:"double_walkover",opponentId:1}}]`;
    - `passedAhead []`, porque o 6 é adversário direto;
  - usuário 5:
    - `passedAhead` = `[{userId:6,startPosition:6,reason:{kind:"won",opponentId:4,opponentStart:4}}]`;
    - `fellBehind []`, porque o 3 terminou em 5º, ainda acima.
- `"entrou, saiu e mudança sem jogo"`
  - start `{1:1,2:2,3:3}`, sem jogos;
  - end `{9:1, 2:2, 3:3, 1:4}`;
  - usuário 3 (manteve 3º):
    - `passedAhead` = `[{userId:9,startPosition:null,reason:{kind:"entered"}}]`;
    - `fellBehind` = `[{userId:1,startPosition:1,reason:{kind:"other"}}]`;
  - com end `{2:1, 3:2}`, usuário 3: `fellBehind` = `[{userId:1,startPosition:1,reason:{kind:"left"}}]`;
  - usuário 9 em end `{9:1,...}`: `startPosition null`, listas vazias.
- `"sem posição de início no mês, ou jogador fora do fim: null"`
  - `start` vazio → `null`;
  - jogador fora de `end` → `null`.

- [ ] **Step 2: Run to verify it fails**

Run: `perl -e 'alarm 60; exec @ARGV' npx tsx --test src/lib/domain/position-change.test.ts`
Expected: FAIL com `Cannot find module './position-change'`.

- [ ] **Step 3: Implement `explainPositionChange` in `src/lib/domain/position-change.ts`** pelas regras acima.

- [ ] **Step 4: Run to verify it passes**

Same command. Expected: todos passam.

- [ ] **Step 5: Commit** `Posicao: quem cruzou o jogador no mes (calculo puro)`

### Task 2: o texto da explicação

**Files:**
- Create: `src/lib/ui/position-change-text.ts`
- Test: `src/lib/ui/position-change-text.test.ts`

**Interfaces:**
- Consumes: `PositionChange`, `CrossedPlayer` (Task 1); `WalkoverPenaltyReason` (`src/lib/domain/walkover-rules.ts`); `WALKOVER_PENALTY_POSITIONS`.
- Produces:
```ts
export type PositionChangeText = {
  summary: string
  delta: number | null // > 0 subiu; < 0 caiu; 0 manteve; null entrou
  own: string[]
  passedAhead: { items: string[]; more: number }
  fellBehind: { items: string[]; more: number }
  showRule: boolean
}
export const POSITION_RULE_TEXT =
  "Quem vence como desafiante fica com a posição do desafiado, e quem estava entre os dois desce uma."
export function describePositionChange(
  change: PositionChange,
  context: { nameOf: (userId: number) => string; penaltyReasons: WalkoverPenaltyReason[] }
): PositionChangeText
```

**Textos.** São exatos; `${p}` é a posição. Quando a posição é `null`, sai o trecho entre parênteses.

**`summary`:**
- `Começou em 15º e terminou em 17º (caiu 2)`;
- `Começou em 20º e terminou em 14º (subiu 6)`;
- `Manteve a posição: 15º`;
- `Entrou no ranking neste mês, em 40º`.

**`own`:** uma linha por jogo, depois a penalidade.

| papel | resultado | texto |
|---|---|---|
| desafiante | `won` | `Desafiou X (14º) e venceu.` |
| desafiante | `lost` | `Desafiou X (14º) e perdeu.` |
| desafiado | `won` | `Defendeu a posição contra X (19º) e venceu.` |
| desafiado | `lost` | `Defendeu a posição contra X (19º) e perdeu.` |
| qualquer | `walkover_given` | `Não compareceu contra X (W.O.).` |
| qualquer | `walkover_received` | `X (7º) não compareceu (vitória por W.O.).` |
| qualquer | `double_walkover` | `W.O. duplo com X.` |

- Sem jogos e sem penalidade: `["Não jogou neste mês."]`.
- Sem jogos e com penalidade: só a linha da penalidade.
- Penalidade:
  - `Perdeu 10 posições pela penalidade de W.O. (2 seguidos).`
  - `(3 no ano)`;
  - as duas regras: `(2 seguidos e 3 no ano)`.

**Itens das listas:**

| motivo | texto |
|---|---|
| `won` | `Ana (era 19º) venceu Bia (14º)` |
| `lost_challenge` | `Ana (era 12º) desafiou Bia e perdeu` |
| `lost_defense` | `Ana (era 12º) perdeu a posição para Bia` |
| `walkover` | `Ana (era 12º) não compareceu (W.O.)` |
| `double_walkover` | `Ana (era 12º) teve W.O. duplo` |
| `entered` | `Ana entrou no ranking` |
| `left` | `Ana (era 12º) saiu do ranking` |
| `other` | `Ana (era 12º): sem jogo no mês (licença ou ajuste da administração)` |

- No máximo 5 itens; `more` = o resto.
- `showRule` = `passedAhead` tem algum motivo `won`.

- [ ] **Step 1: Write the failing tests**

Usam `nameOf = (id) => ({1:"Ana",2:"Bia",3:"Carla",4:"Duda"} as Record<number,string>)[id] ?? \`J${id}\``:
- `"resumo: caiu, subiu, manteve e entrou"`: os 4 textos de `summary` acima, mais `delta` -2 / 6 / 0 / null.
- `"não jogou: uma linha só"`: `own` deep-equals `["Não jogou neste mês."]`.
- `"jogos próprios: um texto por caso, inclusive dois jogos no mês"`: com 2 `ownGames`, ambos como desafiado (`won` vs 3 com `opponentStart` 19; `walkover_received` vs 4), `own` deep-equals:
  - `"Defendeu a posição contra Carla (19º) e venceu."`
  - `"Duda não compareceu (vitória por W.O.)."`
- Um caso de cada linha da tabela de `own`.
- `"penalidade: 2 seguidos, 3 no ano e as duas"`: as 3 frases. Sem jogos, `own` é só a frase da penalidade.
- `"itens das listas: um texto por motivo"`: os 8 textos da tabela.
- `"lista longa: 5 nomes e mais N"`: 7 em `passedAhead` → `items.length 5`, `more 2`.
- `"regra só quando alguém passou à frente vencendo"`: `showRule` true com um `won` em `passedAhead`; false com só `lost_challenge` em `fellBehind`.

- [ ] **Step 2: Run to verify it fails**

Run: `perl -e 'alarm 60; exec @ARGV' npx tsx --test src/lib/ui/position-change-text.test.ts`
Expected: FAIL com `Cannot find module './position-change-text'`.

- [ ] **Step 3: Implement `describePositionChange` and `POSITION_RULE_TEXT`.**

- [ ] **Step 4: Run to verify it passes.** Expected: todos passam.

- [ ] **Step 5: Commit** `Posicao: texto da explicacao`

### Task 3: carregador, rota de histórico, Perfil e janela do Ranking

**Files:**
- Create: `src/lib/domain/position-change-loader.ts`
- Create: `src/components/ranking/PositionChangeDetails.tsx`
- Modify: `src/app/api/rankings/[id]/players/[userId]/history/route.ts`, `src/components/profile/ProfileHistoryTabs.tsx`, `src/components/ranking/RankingList.tsx` (janela "Histórico de confrontos")

**Interfaces:**
- Consumes: Tasks 1 e 2; `buildMonthEvents` (month-flow); `resolveChallengeMonthValue`, `getPlayerWalkoverPenaltyHistory` (walkover-penalty); `monthKeyFromValue`, `shiftMonthValue` (`@/lib/date`).
- Produces:
```ts
// position-change-loader.ts
export type MonthPositionChange = { monthSaved: boolean; positionChange: PositionChangeText | null }
export async function loadPositionChanges(input: {
  rankingId: number
  userId: number
  months: string[] // "YYYY-MM"
  penaltyReasonsByMonth: Map<string, WalkoverPenaltyReason[]>
}): Promise<Map<string, MonthPositionChange>>
```
```tsx
// PositionChangeDetails.tsx ("use client")
export function PositionChangeExplanation(props: { change: PositionChangeText }): JSX.Element
export function PositionChangeSummary(props: MonthPositionChange): JSX.Element | null
```
- Rota de histórico: cada item de `months` ganha `monthSaved: boolean` e `positionChange: PositionChangeText | null`.

**Carregador.** São 3 consultas no total, não uma por mês:
1. `ranking_snapshots` da categoria nos meses pedidos: start e end.
2. `challenges` `completed` da categoria entre o 1º dia do mês mais antigo e o 1º dia depois do mais recente, por `scheduled_for`. Agrupados por `resolveChallengeMonthValue`. O `result` vem de `buildMonthEvents(rows, { accessByUser: new Map(), accessLimit: null, adminCreatedIds: new Set() })`. Os W.O. vêm das colunas.
3. `users` dos ids que aparecem no resultado (o jogador, adversários e quem cruzou).

Nome: apelido, senão nome e sobrenome, senão `Jogador <id>`.

Na rota, `penaltyReasonsByMonth` vem de `walkoverPenalty.months`, só com `penaltyStatus === "applied"`.

**Componente:**
- `PositionChangeSummary`:
  - `monthSaved` false → `<p>` "O ranking deste mês ainda não foi atualizado.";
  - `positionChange` null → nada;
  - senão, mostra o `summary`. Verde se subiu, vermelho se caiu, neutro se manteve ou entrou.
  - Quando `delta` não é 0 nem null, vem um `<details>` com `<summary>` "Por que mudou?" e o `PositionChangeExplanation`.
- `PositionChangeExplanation`, em ordem:
  1. as linhas de `own`;
  2. "Passaram à frente:" com a lista;
  3. "Caíram para trás:" com a lista;
  4. "e mais N" quando `more > 0`;
  5. com `showRule`, `POSITION_RULE_TEXT` e o link "Regras completas: item 7", que vai para `/regulamento`.

No Perfil e na janela do Ranking, `PositionChangeSummary` entra logo abaixo do título de cada mês.

- [ ] **Step 1: Implement o carregador, a rota, o componente e as duas telas.**

- [ ] **Step 2: Verify:** `npx tsc --noEmit -p .`, `npx eslint` nos arquivos tocados e `npm test`.
Expected: sem erros; todos os testes passam.

- [ ] **Step 3: Conferir na produção, só lendo.**
  - Script no scratchpad, com `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY` e conferência do `transaction_read_only`.
  - Chama `loadPositionChanges` para 5 jogadores do Masculino Geral (ranking 1) em novembro de 2026. Dois deles não jogaram e caíram.
  - Expected: o `summary` bate com as posições de início e de fim do banco. Ninguém aparece com "sem jogo no mês".

- [ ] **Step 4: Commit** `Posicao: explicacao no historico (Perfil e janela do Ranking)`

### Task 4: Dashboard

**Files:**
- Create: `src/lib/ui/position-change-label.ts`
- Test: `src/lib/ui/position-change-label.test.ts`
- Modify: `src/app/api/dashboard/route.ts`, `src/components/dashboard/DashboardCards.tsx`

**Interfaces:**
- Consumes: `PositionChangeExplanation`, `MonthPositionChange` (Task 3); a rota de histórico com `?month=`.
- Produces:
```ts
export type LastMonthChange = { month: string; startPosition: number | null; endPosition: number }
export function lastMonthChangeLabel(
  change: LastMonthChange | null
): { text: string; tone: "success" | "danger" | "neutral"; canExplain: boolean } | null
```
- O Dashboard ganha `stats.lastMonthChange: LastMonthChange | null`.
  - Vem do último mês salvo da categoria do Dashboard: o maior `round_month` com `end`.
  - Usa as posições de início e de fim do jogador nesse mês.
  - Fica `null` se não há mês salvo ou se o jogador não está no `end`.

- [ ] **Step 1: Write the failing tests**
  - `{month:"2026-11",startPosition:15,endPosition:17}` → `{text:"caiu 2 em novembro",tone:"danger",canExplain:true}`
  - `{month:"2026-10",startPosition:20,endPosition:17}` → `{text:"subiu 3 em outubro",tone:"success",canExplain:true}`
  - mesma posição → `{text:"manteve a posição em novembro",tone:"neutral",canExplain:false}`
  - `startPosition null` → `{text:"entrou no ranking em novembro",tone:"neutral",canExplain:false}`
  - `null` → `null`

- [ ] **Step 2: Run to verify it fails**

Run: `perl -e 'alarm 60; exec @ARGV' npx tsx --test src/lib/ui/position-change-label.test.ts`
Expected: FAIL com `Cannot find module`.

- [ ] **Step 3: Implement `lastMonthChangeLabel`.** O nome do mês sai minúsculo, sem o ano.

- [ ] **Step 4: Run to verify it passes.**

- [ ] **Step 5: API e tela.**
  - No `statsPromise` da rota entra uma consulta só: o último `round_month` com `end` da categoria, mais as posições `start` e `end` do jogador nesse mês.
  - No quadro "Sua posição":
    - a pílula com `text` e `tone`, antes de "Atualizado em";
    - com `canExplain`, o botão "Ver por quê";
    - o clique busca `/api/rankings/${defaultRanking.id}/players/${viewerId}/history?month=${month}` e mostra o `PositionChangeExplanation` daquele mês, ali no quadro.
  - Enquanto carrega: "Carregando…". Se der erro: "Não foi possível carregar a explicação."
  - Um segundo clique fecha.

- [ ] **Step 6: Verify:** tsc, eslint, `npm test`. Expected: sem erros; todos passam.

- [ ] **Step 7: Commit** `Posicao: variacao do ultimo mes e 'Ver por que' no Dashboard`

### Task 5: conferência no navegador

- [ ] Build com as variáveis falsas do Dockerfile. Servidor em `TZ=UTC`, ligado ao Postgres descartável.
- [ ] No banco descartável, conferir que existe um mês salvo com jogos. Se não houver, salvar um mês pelo próprio app, como admin.
- [ ] Conferir:
  - Perfil: o resumo e o "Por que mudou?" abertos;
  - a janela de um nome no Ranking;
  - Dashboard: a pílula e o "Ver por quê";
  - um mês não salvo.
- [ ] Limpar: o servidor, o arquivo com a URL do banco e `.playwright-mcp/`.
