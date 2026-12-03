# Regulamento no app — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** página `/regulamento` com o texto de `docs/REGULAMENTO-RANKING.md` e item "Regras" no menu de baixo.

**Architecture:**
- Um leitor de markdown pequeno e puro (`src/lib/regulamento/parse.ts`) transforma o arquivo em seções e blocos.
- A página (server component) lê o arquivo, filtra as seções pelo papel do usuário e desenha com componentes React, sem HTML cru.
- O build standalone leva o arquivo via `outputFileTracingIncludes`.

**Tech Stack:** Next.js 16 (app router, `output: "standalone"`), React 19, TypeScript, testes com node:test via tsx (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-02-regulamento-no-app-design.md`

## Global Constraints

- Jogador (`player`, `member`) vê as seções 1–7 e 9. `admin` e `collaborator` veem todas, inclusive a 8 e a 10.
- Os números das seções e itens ficam como no documento.
- Item de menu: rótulo "Regras", `href: "/regulamento"`, ícone `BookOpen` (lucide-react), entre "Desafios" e "Perfil".
- Sem dependência nova.
- Sem `dangerouslySetInnerHTML`.
- Arquivo ausente → texto "Regulamento indisponível no momento".

## Review Focus

1. Build publicado sem o `.md`: a página precisa achar o arquivo em `.next/standalone/docs/`. Verificado no Task 3, passo de build.
2. Papel `member` tratado como jogador. Teste no Task 1.
3. Markdown fora do formato previsto (itálico, link, linha solta): aparece como texto e não some. Teste no Task 1.
4. Item numerado com sub-itens e, em seguida, outro item numerado: a estrutura não se perde. Teste no Task 1 (seção 2 real).
5. Negrito dentro de célula de tabela e de item de lista. Teste no Task 1 (`parseInline`).

---

### Task 1: leitor do regulamento

**Files:**
- Create: `src/lib/regulamento/parse.ts`
- Test: `src/lib/regulamento/parse.test.ts`

**Interfaces:**
- Produces:
  - `type InlinePart = { text: string; bold?: boolean; code?: boolean }`
  - `parseInline(text: string): InlinePart[]`
  - `type ListItem = { text: string; children: ListBlock[] }`
  - `type ListBlock = { type: "list"; ordered: boolean; items: ListItem[] }`
  - `type Block = { type: "paragraph"; text: string } | ListBlock | { type: "table"; header: string[]; rows: string[][] } | { type: "subheading"; text: string; id: string }`
  - `type Section = { number: number | null; title: string; id: string; blocks: Block[] }`
  - `type Regulamento = { title: string; intro: Block[]; sections: Section[] }`
  - `parseRegulamento(markdown: string): Regulamento`
  - `ADMIN_ONLY_SECTIONS = [8, 10]`
  - `sectionsForRole(sections: Section[], role: Role): Section[]`
- Ids:
  - seção `## 7. Título` → `id: "secao-7"`, `number: 7`, `title: "Título"`;
  - `### 7.5. Título` → `id: "item-7-5"`.

- [ ] **Step 1: testes**, lendo o arquivo real `docs/REGULAMENTO-RANKING.md`:
  - `"lê as 10 seções do regulamento, com número e título"`: números `[1..10]`; `title` da 1 = `"Categorias e limites"`; título do documento = `"Regulamento do Ranking TCC"`.
  - `"tabela de categorias com 4 linhas"`: seção 1, primeiro bloco `table`, `header[0] === "Categoria"`, 4 `rows`, `rows[3][0] === "Feminino B"`.
  - `"item numerado com sub-itens não quebra a lista"`: seção 2, primeiro bloco é lista ordenada com 3 itens; o item 1 tem 1 filho com 3 itens.
  - `"subitens 7.1 a 7.9 viram subtítulos"`: seção 7 tem 9 `subheading`, ids `item-7-1` … `item-7-9`.
  - `"jogador não vê as seções 8 e 10; admin e colaborador veem tudo"`: `player` e `member` → `[1,2,3,4,5,6,7,9]`; `admin` e `collaborator` → `[1..10]`.
  - `"linha fora do formato vira parágrafo, sem sumir"`: `parseRegulamento("# T\n\n## 1. A\n\nTexto com *itálico* e [link](x).\n")` → seção 1 com um `paragraph` contendo o texto inteiro.
  - `"negrito e código no meio do texto"`: `parseInline("a **b** c \`d\`")` → `[{text:"a "},{text:"b",bold:true},{text:" c "},{text:"d",code:true}]`.
- [ ] **Step 2:** `npx tsx --test src/lib/regulamento/parse.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** implementar `parse.ts`. Linhas consecutivas sem marcação viram um parágrafo. Lista = linhas `- ` ou `N. `. A indentação (≥ 2 espaços) põe o item como filho do item anterior. Tabela = linhas que começam com `|`, descartando a linha `|---|`.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** commit `Regulamento no app: leitor do markdown do regulamento`.

### Task 2: menu e trava de login

**Files:**
- Modify: `src/lib/nav.ts`, `src/proxy.ts` (matcher: `"/regulamento/:path*"` logo depois de `"/ranking/:path*"`, para não encostar na mudança do branch de segurança)
- Test: `src/lib/nav.test.ts`

- [ ] **Step 1:** teste `"menu tem Regras entre Desafios e Perfil, para jogador e admin"`:
  - `getNavItems("player").map(i => i.label)` → `["Geral","Ranking","Desafios","Regras","Perfil"]`;
  - `getNavItems("admin")` termina com `"Admin"`;
  - o item "Regras" tem `href === "/regulamento"`.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** acrescentar o item e o matcher.
- [ ] **Step 4:** rodar → PASS.
- [ ] **Step 5:** commit `Regulamento no app: item Regras no menu`.

### Task 3: página e build

**Files:**
- Create: `src/lib/regulamento/source.ts`, com `readRegulamentoMarkdown(): Promise<string | null>`. Lê `path.join(process.cwd(), "docs", "REGULAMENTO-RANKING.md")`; em erro, registra no console e devolve `null`.
- Create: `src/components/regulamento/RegulamentoView.tsx`, server component `RegulamentoView({ regulamento, sections })`. Mostra:
  - o sumário com links `#secao-N`;
  - uma seção por `Card`;
  - a tabela com rolagem horizontal no celular;
  - as listas `ol`/`ul` aninhadas.
- Create: `src/app/(app)/regulamento/page.tsx`. Usa `SectionTitle` com título "Regulamento" e subtítulo "Regras do ranking". A sessão vem de `getSessionFromCookies()`; sem sessão, papel `player`.
- Modify: `next.config.ts` → `outputFileTracingIncludes: { "/regulamento": ["./docs/REGULAMENTO-RANKING.md"] }`.
- Modify: `docs/REGULAMENTO-RANKING.md`, os ajustes de redação do spec:
  - a abertura deixa de citar a seção 10, e uma frase de abertura entra na seção 10;
  - o título da 9 vira "Depois que o admin salva o resultado do mês".

- [ ] **Step 1:** `npx tsc --noEmit -p .` e `npx eslint` nos arquivos novos → sem erro.
- [ ] **Step 2:** `npm test` → tudo passa; os testes do Task 1 continuam passando com o texto ajustado.
- [ ] **Step 3:** `npm run build` → ok, e `ls .next/standalone/docs/REGULAMENTO-RANKING.md` existe.
- [ ] **Step 4:** abrir `/regulamento` no app local (login de jogador e de admin), conferir o sumário, a tabela, as seções escondidas e o item ativo no menu.
- [ ] **Step 5:** commit `Regulamento no app: pagina /regulamento`.
