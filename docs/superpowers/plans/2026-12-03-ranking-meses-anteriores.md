# Ranking de meses anteriores (item 2.3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O jogador escolhe um mês passado na tela Ranking e vê as posições do fechamento daquele mês, só para consulta, com a variação de cada um no mês.

**Architecture:** Regras puras novas em `src/lib/domain/ranking-past-months.ts` (lista de meses, posições de um mês passado com seta, ponto azul do mês). A rota `GET /api/rankings/[id]/players` passa a devolver a lista de meses para todos e, num mês passado, as posições estimadas, a seta e o ponto azul daquele mês. A tela `RankingList.tsx` mostra o seletor ao jogador, o aviso de "só consulta", as setas e tira o Desafiar dos meses passados.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma 6, `node:test` via tsx.

**Spec:** `docs/superpowers/specs/2026-12-03-ranking-meses-anteriores-design.md`

## Global Constraints

- Textos em português com acentos; mês por extenso como `formatMonthYearPt` ("novembro/2026").
- Mês de referência no formato "2026-11"; chaves de mês no banco são meia-noite UTC do dia 1 (`monthKeyFromValue`, `monthValueUtc`).
- Nada novo gravado no banco; nenhuma mudança no cálculo.
- O servidor continua recusando desafio fora do mês aberto (não mexer em `POST /api/challenges`).
- Claro, escuro e celular (390px).
- Admin e colaborador mantêm o seletor "Mês referência" e as ferramentas de hoje.

## Review Focus

1. Mês de 2025 sem foto de fim (set a nov/2025): abre com as posições do início do mês seguinte que tem foto de início e o aviso "estimado", não com as posições de início do próprio mês.
2. Jogador que saiu da categoria depois do mês: aparece na lista do mês passado com nome (a rota já busca usuários que não são mais membros).
3. Mês passado aberto por admin: sem Desafiar e sem contagem, mas o "Modo edição" continua desligado como hoje.
4. Jogador sem posição no mês escolhido: o botão "Ir para minha posição" some.
5. Troca de categoria com um mês passado escolhido: volta para "Atual" (o `setAdminMonth("")` que já existe na troca de categoria).

---

### Task 1: Regras puras dos meses anteriores

**Files:**
- Create: `src/lib/domain/ranking-past-months.ts`
- Test: `src/lib/domain/ranking-past-months.test.ts`

**Interfaces:**
- Produces:
  - `type PastMonthOption = { value: string; estimated: boolean }`
  - `listPastMonths(input: { endMonths: string[]; startMonths: string[]; openMonth: string | null }): PastMonthOption[]` — meses com foto de fim, mais os meses com foto de início, sem foto de fim, antes do mês aberto e com um mês seguinte que tem foto de início (`estimated: true`); sem o mês aberto; do mais novo para o mais velho.
  - `estimatedSourceMonth(month: string, startMonths: string[]): string | null` — o primeiro mês depois de `month` que tem foto de início.
  - `type PastMonthRow = { userId: number; position: number; startPosition: number | null; delta: number | null; isNew: boolean }`
  - `pastMonthRows(input: { start: Map<number, number>; end: Map<number, number> }): PastMonthRow[]` — uma linha por jogador de `end`, em ordem de posição; `delta = start - end` (positivo = subiu); sem início: `isNew: true`, `delta: null`.
  - `bluePointUsersOfMonth(rows: Array<{ user_id: number; month_key: Date }>, month: string): Set<number>`

- [ ] **Step 1: Escrever os testes**

```ts
test("meses anteriores: fotos de fim, estimados de 2025, sem o mês aberto, do mais novo ao mais velho", () => {
  assert.deepEqual(
    listPastMonths({
      endMonths: ["2026-02", "2026-03", "2026-11", "2027-02"],
      startMonths: ["2025-09", "2025-10", "2025-11", "2026-02", "2026-03", "2026-11", "2027-02"],
      openMonth: "2027-02",
    }),
    [
      { value: "2026-11", estimated: false },
      { value: "2026-03", estimated: false },
      { value: "2026-02", estimated: false },
      { value: "2025-11", estimated: true },
      { value: "2025-10", estimated: true },
      { value: "2025-09", estimated: true },
    ]
  )
  // sem rodada aberta, nada é excluído
  assert.deepEqual(listPastMonths({ endMonths: ["2026-11"], startMonths: ["2026-11"], openMonth: null }), [
    { value: "2026-11", estimated: false },
  ])
})

test("mês estimado: posições do início do próximo mês que tem foto de início (pula o recesso)", () => {
  const starts = ["2025-09", "2025-11", "2026-02"]
  assert.equal(estimatedSourceMonth("2025-09", starts), "2025-11")
  assert.equal(estimatedSourceMonth("2025-11", starts), "2026-02")
  assert.equal(estimatedSourceMonth("2026-02", starts), null)
})

test("seta do mês: início → fim; sem início, novo", () => {
  assert.deepEqual(
    pastMonthRows({
      start: new Map([[1, 3], [2, 1], [3, 2]]),
      end: new Map([[1, 1], [2, 2], [3, 3], [4, 4]]),
    }),
    [
      { userId: 1, position: 1, startPosition: 3, delta: 2, isNew: false },
      { userId: 2, position: 2, startPosition: 1, delta: -1, isNew: false },
      { userId: 3, position: 3, startPosition: 2, delta: -1, isNew: false },
      { userId: 4, position: 4, startPosition: null, delta: null, isNew: true },
    ]
  )
})

test("ponto azul do mês: só quem tem registro naquele mês", () => {
  const rows = [
    { user_id: 7, month_key: new Date(Date.UTC(2026, 10, 1)) },
    { user_id: 8, month_key: new Date(Date.UTC(2026, 9, 1)) },
  ]
  assert.deepEqual([...bluePointUsersOfMonth(rows, "2026-11")], [7])
  assert.equal(bluePointUsersOfMonth(rows, "2026-12").size, 0)
})
```

- [ ] **Step 2:** `npx tsx --test src/lib/domain/ranking-past-months.test.ts` — Expected: FAIL (módulo não existe).
- [ ] **Step 3:** Implementar as quatro funções em `src/lib/domain/ranking-past-months.ts`.
- [ ] **Step 4:** Rodar o mesmo comando — Expected: PASS, 4 testes.
- [ ] **Step 5:** Commit "Ranking de meses anteriores: regras de meses, seta e ponto azul do mês".

### Task 2: Rota devolve meses, estimado, seta e ponto azul do mês

**Files:**
- Modify: `src/app/api/rankings/[id]/players/route.ts`

**Interfaces:**
- Consumes: Task 1 (todas as funções).
- Produces (payload, campos novos ou mudados):
  - `months: string[]` — para quem não é admin/colaborador: `[mês aberto, ...listPastMonths(...).map(value)]`; para admin/colaborador, a lista de hoje.
  - `month: { value; label; saved; isPast: boolean; estimated: boolean }` — `isPast` quando há mês aberto e o pedido é diferente dele (o mesmo `shouldUseSnapshot`).
  - em cada jogador do mês passado: `monthChange: { startPosition: number | null; delta: number | null; isNew: boolean } | null` (null no mês atual).

- [ ] **Step 1:** Buscar, junto do que a rota já busca, os meses com foto por tipo: `db.ranking_snapshots.findMany({ where: { ranking_id }, distinct: ["round_month", "snapshot_type"], select: { round_month: true, snapshot_type: true } })`, convertidos com `monthValueUtc`.
- [ ] **Step 2:** Mês passado sem foto de fim: usar as posições da foto de início de `estimatedSourceMonth(...)` (segunda busca em `ranking_snapshots`); sem esse mês, cai no comportamento de hoje (início do próprio mês). Marcar `month.estimated`.
- [ ] **Step 3:** Mês passado: montar `monthChange` por `pastMonthRows` (início = foto de início do mês pedido; fim = a foto usada na lista) e o selo de ponto azul por `bluePointUsersOfMonth` (busca `blue_point_history` do ranking naquele `month_key`), no lugar de `hasEffectiveBluePoint`. O selo "Acesso" (`isAccessChallenge`) vai `false` no mês passado (é o de hoje, não o do mês).
- [ ] **Step 4:** `months` para jogador como na Interfaces.
- [ ] **Step 5:** `npx tsc --noEmit -p .` e `npx eslint src` limpos; `npm test` verde.
- [ ] **Step 6:** Conferir no app de teste (banco Docker), como jogador: `GET /api/rankings/<id>/players` traz a lista de meses; `?month=2026-11` traz `isPast: true` e `monthChange`; `?month=2025-10` traz `estimated: true` com as posições do início de nov/2025.
- [ ] **Step 7:** Commit "Ranking de meses anteriores: rota com lista de meses, estimado, seta e ponto azul do mês".

### Task 3: Tela Ranking com seletor, aviso, setas e sem Desafiar no passado

**Files:**
- Modify: `src/components/ranking/RankingList.tsx`

**Interfaces:**
- Consumes: Task 2 (payload).

- [ ] **Step 1:** Jogador (não `canManage`): seletor de mês acima da lista, usando o `adminMonth` que já existe (a troca recarrega e a troca de categoria já zera). Primeira opção "Atual (<mês aberto por extenso>)", depois `months` sem o aberto, "(estimado)" nos estimados.
- [ ] **Step 2:** Mês passado (`month.isPast`), para todos: aviso "Ranking de <mês>/<ano> · posições do fechamento · só consulta"; estimado: "Ranking de <mês>/<ano> · estimado: posições do início do mês seguinte · só consulta". Sem Desafiar e sem contagem (`showChallenge` falso), sem a linha de situação de desafio (já só aparece no mês aberto).
- [ ] **Step 3:** Seta em cada linha no mês passado: "▲2" (verde), "▼1" (vermelho), "novo"; sem variação, nada. Com `aria-label` ("subiu 2", "caiu 1", "entrou no mês").
- [ ] **Step 4:** "Ir para minha posição": além de rolar, destaca a linha do jogador por 2 segundos (anel na cor primária). Aparece em qualquer mês em que o jogador está na lista.
- [ ] **Step 5:** tsc, eslint, `npm test`.
- [ ] **Step 6:** Build com env falso, app de teste no banco Docker, navegador a 390px, claro e escuro: jogador troca para nov/2026, vê aviso e setas, não vê Desafiar; volta para Atual e vê Desafiar; admin no mês passado vê aviso e setas. Fotos de tela para o usuário.
- [ ] **Step 7:** Commit "Ranking de meses anteriores: seletor para o jogador, aviso de só consulta e setas".
