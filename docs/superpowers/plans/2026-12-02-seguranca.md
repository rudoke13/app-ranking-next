# Correções de segurança — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar as falhas S1–S9 e D1 da revisão geral sem tocar nas regras do ranking: senha provisória com troca obrigatória, papel lido do banco, limite de tentativas no login, uploads limitados, telefone e pedidos de saída protegidos.

**Architecture:** A decisão de sessão vira uma função pura (`resolveSession`) e um cache testável (`createSessionRecordCache`). `getSessionFromCookies` passa a buscar `{ sessionToken, role, mustResetPassword }` no banco, a cada 5 min no máximo. Um helper único, `issueSession`, emite o token e o cookie para o login e para a troca de senha. As demais correções são locais em cada rota. Toda lógica nova que não depende de banco fica em módulos puros, com teste `node:test`.

**Tech Stack:** Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript, Prisma 6/Postgres, `jose` (JWT), `bcryptjs`, `zod`, `@aws-sdk/client-s3` + presigner, testes com `node:test` via `tsx` (`npm test`).

**Spec:** [docs/superpowers/specs/2026-12-02-seguranca-design.md](../specs/2026-12-02-seguranca-design.md), aprovado. Leia o desenho junto com este plano. Os números de item "§N" abaixo se referem às seções do desenho.

## Global Constraints

- **Nunca rodar nada contra o banco do `.env`**, que é o Supabase de produção. Toda execução que toca banco usa o Postgres descartável da Task 12, com `DATABASE_URL`/`DIRECT_URL` sobrescritos na linha de comando. Não imprimir o conteúdo do `.env`.
- **Não chamar `/api/auth/forgot` na verificação.** Ele envia e-mail real pelo SMTP do `.env`.
- Sem mudança de schema e sem migrations. Usar só as colunas já existentes: `must_reset_password`, `session_token` (`sessionToken` no Prisma), `password_hash`, `password_reset_token`, `password_reset_expires_at`.
- **Não alterar regras do ranking**: desafios, posições, ponto azul, W.O., acesso, licença e rodadas. `removeRankingMembership` é chamado como está hoje. Se algum passo parecer exigir mudança de regra, pare e pergunte.
- Senha: mínimo de **6** caracteres e máximo de 100, contados depois de `normalizePassword` (trim). `player123` é recusada como senha nova em todos os caminhos.
- Senha provisória: **10** caracteres, alfabeto sem `0 O 1 l I`.
- Limite de login, exatos:
  - por e-mail: 5 falhas em 15 min, bloqueio de 15 min;
  - por IP: 30 falhas em 15 min, bloqueio de 15 min;
  - resposta `429` com "Muitas tentativas. Tente novamente em N minutos." (com "1 minuto" no singular).
- Upload de imagem (avatar e branding): máximo de **2 MB** (`2 * 1024 * 1024` bytes).
- Ninguém é deslogado no deploy. JWTs antigos continuam válidos, porque `mustResetPassword` vem do banco.
- Textos: seguir o estilo do arquivo vizinho. O código mistura mensagens com e sem acento; os textos novos de tela usam acento.
- Commits: só locais, no branch `seguranca-2026-12`. Nada de push e nada em `main` sem pedido do usuário. Mensagens de commit terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Padrão de teste: `import assert from "node:assert/strict"` + `import { test } from "node:test"`, como em `src/lib/auth/password.test.ts`. O arquivo `*.test.ts` fica ao lado do módulo.

## Review Focus

1. Pessoa com `must_reset_password = true` abrindo qualquer página ou API: deve cair em `/criar-senha` sem loop, e as APIs devem responder 401. Coberto pelo teste `resolveSession` sem a opção (Task 2) e pelos itens 1 e 4 da Task 12.
2. E-mail com maiúsculas ou espaços nas tentativas de login (`" Fulano@X.com"` × `"fulano@x.com"`): o contador tem de ser o mesmo, senão o limite é burlado. Teste na Task 4.
3. `x-forwarded-for` com vários valores (`"203.0.113.5, 10.0.0.1"`) ou com espaços: o IP usado é o primeiro, aparado. Teste na Task 4.
4. Senha com espaços nas pontas (`"  abc12  "`): conta o tamanho depois do trim e é recusada (5 caracteres). Teste na Task 1.
5. Telefone de teste em formatos diferentes (`"(11) 99999-0000"`, `"11999990000"`, `"+55 11 99999-0000"`): todos são reconhecidos e o WhatsApp não é oferecido. Teste na Task 6.

---

### Task 1: Política de senha

**Files:**
- Create: `src/lib/auth/password-policy.ts`
- Modify: `src/lib/auth/password.ts:25-36` (extrair a checagem de bcrypt)
- Test: `src/lib/auth/password-policy.test.ts`, `src/lib/auth/password.test.ts`

**Interfaces:**
- Produces:
  - `MIN_PASSWORD_LENGTH = 6` e `MAX_PASSWORD_LENGTH = 100`.
  - `TEMPORARY_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"`.
  - `generateTemporaryPassword(length = 10): string`.
  - `isBlockedPassword(value: string): boolean`.
  - `validateNewPassword(raw: string): { ok: true; value: string } | { ok: false; message: string }`.
  - Em `password.ts`: `isBcryptHash(hash: string): boolean`.

- [ ] **Step 0: Criar o branch.** Rode `git checkout -b seguranca-2026-12`. Confira com `git branch --show-current`, que deve mostrar `seguranca-2026-12`.
- [ ] **Step 1: Escrever os testes que falham**

```ts
test("alfabeto da provisória não tem caracteres ambíguos", () => {
  for (const ch of ["0", "O", "1", "l", "I"]) assert.ok(!TEMPORARY_PASSWORD_ALPHABET.includes(ch))
})
test("provisória tem 10 caracteres do alfabeto e varia", () => {
  const values = new Set(Array.from({ length: 50 }, () => generateTemporaryPassword()))
  assert.equal(values.size, 50)
  for (const v of values) {
    assert.equal(v.length, 10)
    assert.ok([...v].every((ch) => TEMPORARY_PASSWORD_ALPHABET.includes(ch)))
    assert.equal(validateNewPassword(v).ok, true)
  }
})
test("player123 é bloqueada em qualquer caixa/espaço", () => {
  for (const v of ["player123", "Player123", " player123 ", "PLAYER123"]) assert.equal(isBlockedPassword(v), true)
  assert.equal(isBlockedPassword("player1234"), false)
})
test("tamanho conta depois do trim", () => {
  assert.deepEqual(validateNewPassword("  abc12  "), { ok: false, message: "A senha deve ter pelo menos 6 caracteres." })
  assert.deepEqual(validateNewPassword(" abc123 "), { ok: true, value: "abc123" })
  assert.equal(validateNewPassword("x".repeat(101)).ok, false)
  assert.deepEqual(validateNewPassword("player123"), { ok: false, message: "Essa senha não pode ser usada. Escolha outra." })
})
```

Em `password.test.ts`, adicione: `isBcryptHash` dá `true` para hashes começando com `$2a$`, `$2b$` e `$2y$`, e `false` para `"player123"` e `""`.

- [ ] **Step 2: Rodar e ver falhar.** Rode `npm test`. Esperado: FAIL, porque os módulos e exports não existem.
- [ ] **Step 3: Implementar.**
  - `generateTemporaryPassword` usa `crypto.randomInt` sobre o alfabeto.
  - `isBlockedPassword` compara `normalizePassword(value).toLowerCase()` com a lista `["player123"]`.
  - `validateNewPassword` normaliza e checa, nesta ordem: mínimo ("A senha deve ter pelo menos 6 caracteres."), máximo ("A senha deve ter no máximo 100 caracteres.") e bloqueada.
  - `verifyPassword` passa a usar `isBcryptHash`.
- [ ] **Step 4: Rodar e ver passar.** Rode `npm test`. Esperado: tudo PASS.
- [ ] **Step 5: Commit.** `git add src/lib/auth && git commit -m "Adiciona politica de senha e gerador de senha provisoria"`

### Task 2: Decisão e cache da sessão (puros)

**Files:**
- Create: `src/lib/auth/session-state.ts`
- Modify: `src/lib/auth/types.ts`. `SessionPayload` ganha `mustResetPassword?: boolean`.
- Test: `src/lib/auth/session-state.test.ts`

**Interfaces:**
- Consumes: `Role` e `SessionPayload` de `types.ts`.
- Produces:
  - `type SessionRecord = { sessionToken: string | null; role: Role; mustResetPassword: boolean }`.
  - `type SessionOptions = { allowPendingPasswordReset?: boolean }`.
  - `resolveSession(payload: SessionPayload, record: SessionRecord | null, options?: SessionOptions): SessionPayload | null`.
  - `createSessionRecordCache(config: { ttlMs: number; maxEntries: number; now?: () => number })`, que devolve:
    - `get(userId: number): SessionRecord | null`;
    - `set(userId: number, record: SessionRecord, generation?: number): void`;
    - `clear(userId: number): void`;
    - `generation(userId: number): number`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
const payload = { userId: "7", name: "A", email: "a@x", role: "admin", sessionToken: "t1" } as const
const rec = (o = {}) => ({ sessionToken: "t1", role: "player", mustResetPassword: false, ...o }) as SessionRecord

test("papel vem do banco, não do cookie", () => {
  assert.deepEqual(resolveSession(payload, rec()), { ...payload, role: "player", mustResetPassword: false })
})
test("token diferente ou registro ausente → null", () => {
  assert.equal(resolveSession(payload, rec({ sessionToken: "t2" })), null)
  assert.equal(resolveSession(payload, rec({ sessionToken: null })), null)
  assert.equal(resolveSession(payload, null), null)
})
test("troca pendente só passa com a opção", () => {
  assert.equal(resolveSession(payload, rec({ mustResetPassword: true })), null)
  assert.equal(resolveSession(payload, rec({ mustResetPassword: true }), { allowPendingPasswordReset: true })?.mustResetPassword, true)
})
test("cache expira no TTL", () => {
  let t = 0; const c = createSessionRecordCache({ ttlMs: 1000, maxEntries: 10, now: () => t })
  c.set(7, rec()); t = 999; assert.ok(c.get(7)); t = 1000; assert.equal(c.get(7), null)
})
test("clear invalida leituras iniciadas antes dele", () => {
  const c = createSessionRecordCache({ ttlMs: 1000, maxEntries: 10 })
  const g = c.generation(7); c.clear(7); c.set(7, rec(), g)
  assert.equal(c.get(7), null)
  c.set(7, rec(), c.generation(7)); assert.ok(c.get(7))
})
test("token nulo não é cacheado", () => { /* set(7, rec({ sessionToken: null })) → get(7) === null */ })
test("ttl 0 desliga o cache", () => { /* ttlMs: 0 → set(7, rec()) → get(7) === null */ })
test("maxEntries descarta o mais antigo", () => { /* maxEntries: 2; set 1, 2, 3 → get(1) === null, get(3) ok */ })
```

- [ ] **Step 2: Rodar e ver falhar.** Rode `npm test`. Esperado: FAIL, módulo inexistente.
- [ ] **Step 3: Implementar `session-state.ts`.**
  - `resolveSession` devolve `{ ...payload, role: record.role, mustResetPassword: record.mustResetPassword }`, ou `null` conforme os testes.
  - `set` com `generation` diferente da atual é ignorado.
  - `clear` remove a entrada e incrementa a geração do usuário.
- [ ] **Step 4: Rodar e ver passar.** Rode `npm test`. Esperado: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Adiciona decisao e cache puros da sessao"`

### Task 3: Sessão vinda do banco (§1, §2)

**Files:**
- Modify: `src/lib/auth/session.ts` (cache, leitura no banco, `getSessionFromCookies`).
- Create: `src/lib/auth/issue-session.ts`.
- Modify: `src/components/app/SessionGate.tsx:61-69`.
- Create: `src/app/(app)/admin/layout.tsx`.
- Modify: `src/proxy.ts:52-58` (matcher).
- Modify: `src/app/api/auth/logout/route.ts`.
- Modify: `src/app/api/auth/validate/route.ts`.
- Modify: `docs/caching-layers.md`.

**Interfaces:**
- Consumes: tudo da Task 2.
- Produces, em `session.ts`:
  - `getSessionFromCookies(options?: SessionOptions): Promise<SessionPayload | null>`;
  - `primeSessionCache(userId: number, record: SessionRecord): void`, que substitui `primeSessionTokenCache`;
  - `clearSessionTokenCache(userId: number): void`, que agora também descarta a leitura em andamento e incrementa a geração.
- Produces, em `issue-session.ts`:
  - `type SessionUser = { id: number; email: string; role: Role; nickname: string | null; first_name: string; last_name: string; avatarUrl: string | null }`;
  - `issueSession(response: NextResponse, user: SessionUser, options: { mustResetPassword: boolean; extraUserData?: Prisma.usersUpdateInput }): Promise<void>`.
- Regra para revogar (§2): coloque `sessionToken: null` no **mesmo** `update` que muda senha ou papel, e chame `clearSessionTokenCache(userId)` **depois** que a escrita (ou a transação) resolver. Nunca antes: uma leitura concorrente recolocaria o token antigo no cache.

- [ ] **Step 1: Reescrever o cache em `session.ts` sobre `createSessionRecordCache`.**
  - TTL e limite iguais aos de hoje: `SESSION_TOKEN_CACHE_TTL_MS`, 500 entradas.
  - A instância fica guardada em `globalThis`, como hoje.
  - A leitura no banco faz `select { sessionToken, role, must_reset_password }` e mantém o dedupe em andamento.
  - A geração é capturada antes da leitura e passada ao `set`.
  - `getSessionFromCookies` funciona assim:
    1. verifica o JWT;
    2. se o cache tem entrada com o mesmo token, chama `resolveSession` com ela;
    3. senão, lê do banco, grava no cache e chama `resolveSession`.
- [ ] **Step 2: Escrever `issueSession`.** Extraia o comportamento do login:
  - token `randomBytes(32).toString("hex")`;
  - nome exibido = apelido aparado, ou `first_name + last_name`;
  - um único `db.users.update({ data: { sessionToken, ...extraUserData } })`;
  - `primeSessionCache`, `signSession` e `setSessionCookie`.
- [ ] **Step 3: Ligar as páginas.**
  - `SessionGate` chama `getSessionFromCookies({ allowPendingPasswordReset: true })` e faz `redirect("/criar-senha")` quando `session.mustResetPassword`.
  - O novo `admin/layout.tsx` (server component) redireciona para `/dashboard` quando `!hasStaffAccess(await getSessionFromCookies())`. O controle fino do colaborador continua no `proxy.ts`.
  - O matcher do `proxy.ts` ganha `"/criar-senha"`.
  - `logout` e `validate` passam `{ allowPendingPasswordReset: true }`.
- [ ] **Step 4: Atualizar `docs/caching-layers.md`.**
  - O cache de sessão agora guarda papel e marcação.
  - As escritas que mudam token, papel, senha ou marcação limpam o cache.
  - Com mais de uma réplica, a revogação leva até 5 min para valer.
- [ ] **Step 5: Login mínimo.** Na rota de login, troque o bloco token/update/prime/sign/cookie por `issueSession(response, user, { mustResetPassword: user.must_reset_password })`, acrescentando `must_reset_password` ao `select`. O resto da rota fica para a Task 4.
- [ ] **Step 6: Verificar.** Rode `npx tsc --noEmit` e `npm test`. Esperado: sem erros.
- [ ] **Step 7: Commit.** `git commit -m "Le papel e troca de senha pendente do banco na sessao"`

### Task 4: Login com limite de tentativas e senha padrão desativada (§3, §7)

**Files:**
- Create: `src/lib/auth/login-rate-limit.ts`
- Test: `src/lib/auth/login-rate-limit.test.ts`
- Modify: `src/app/api/auth/login/route.ts`, `src/components/auth/LoginCard.tsx:39-61`

**Interfaces:**
- Consumes:
  - `isBlockedPassword` e `isBcryptHash` (Task 1);
  - `issueSession` (Task 3);
  - `hashPassword` e `verifyPassword`.
- Produces:
  - `createLoginRateLimiter(config?: { maxPerEmail?: number; maxPerIp?: number; windowMs?: number; blockMs?: number; maxEntries?: number; now?: () => number })`. Os padrões são 5, 30, 15 min, 15 min e 5000. Devolve um objeto com:
    - `check({ email, ip }): { allowed: true } | { allowed: false; retryAfterMs: number }`;
    - `recordFailure({ email, ip }): void`;
    - `recordSuccess({ email }): void`.
  - `loginRateLimiter`: instância única guardada em `globalThis`.
  - `getClientIp(headers: Headers): string`.
  - `formatRetryMessage(retryAfterMs: number): string`.
  - Resposta do login:
    - sucesso: `{ ok: true, user: { name, role }, mustResetPassword: boolean }`;
    - senha padrão: `{ ok: false, code: "default_password_disabled", message }`.

- [ ] **Step 1: Escrever os testes que falham.** Use um relógio falso `now`.
  - "5 falhas no e-mail bloqueiam por 15 min": depois de 5 `recordFailure`, `check` devolve `allowed: false` com `retryAfterMs === 15 * 60_000`. Com `t += 15 * 60_000`, volta a `allowed: true`.
  - "falhas espaçadas além da janela não somam": 4 falhas, depois `t += 15 * 60_000 + 1`, depois mais 1 falha. Resultado: `allowed: true`.
  - "sucesso zera o e-mail mas não o IP": ver a nota abaixo.
  - "e-mail normalizado": falhas com `" Fulano@X.com"` e `"fulano@x.com"` somam no mesmo contador.
  - "30 falhas do mesmo IP com e-mails diferentes bloqueiam o IP".
  - "maxEntries descarta entradas antigas": com `maxEntries: 3`, o mapa não passa de 3 chaves.
  - `getClientIp`:
    - `x-forwarded-for: " 203.0.113.5 , 10.0.0.1"` dá `"203.0.113.5"`;
    - só `x-real-ip: "198.51.100.2"` dá esse valor;
    - nenhum header dá `"unknown"`.
  - `formatRetryMessage`:
    - `60_000` dá `"Muitas tentativas. Tente novamente em 1 minuto."`;
    - `14 * 60_000 + 1` dá `"... em 15 minutos."`.

  Nota sobre o teste do sucesso, tudo do mesmo IP: 25 falhas com e-mails variados, mais 4 no e-mail X (total 29), e então `recordSuccess(X)`. Em seguida 1 falha em X. Resultado: `check` de X vindo de outro IP fica liberado; `check` de qualquer e-mail vindo desse IP fica bloqueado, porque o IP chegou a 30.
- [ ] **Step 2: Rodar e ver falhar.** Rode `npm test`. Esperado: FAIL.
- [ ] **Step 3: Implementar o limitador.** A janela fixa começa na primeira falha. Ao atingir o máximo, `blockedUntil = now + blockMs`. Entradas vencidas são limpas a cada `recordFailure`.
- [ ] **Step 4: Rodar e ver passar.** Rode `npm test`. Esperado: PASS.
- [ ] **Step 5: Reescrever a rota de login, nesta ordem.**
  1. Parse com zod. Normalizar o e-mail e obter o IP.
  2. `check`. Se bloqueado: `429 { ok: false, message: formatRetryMessage(...) }`.
  3. Se `isBlockedPassword(password)`: `recordFailure`, depois `401 { ok: false, code: "default_password_disabled", message: "A senha padrão foi desativada. Use “Esqueci minha senha” ou peça uma senha provisória ao administrador." }`. Isso vem antes de buscar a conta.
  4. Buscar o usuário, agora também com `must_reset_password`. Se não existir:
     - `await verifyPassword(password, DUMMY_BCRYPT_HASH)`;
     - `recordFailure`;
     - `401 "Credenciais inválidas"`.
     A constante `DUMMY_BCRYPT_HASH` é gerada uma vez com `bcryptjs.hashSync(<aleatório>, 10)` e colada como literal.
  5. Se a senha estiver errada: `recordFailure` e `401`.
  6. Se der certo:
     - `recordSuccess`;
     - `extraUserData = !isBcryptHash(hash) ? { password_hash: await hashPassword(password) } : undefined`;
     - `issueSession(response, user, { mustResetPassword: user.must_reset_password, extraUserData })`;
     - `mustResetPassword` vai no JSON de resposta.
  7. Remover `Server-Timing` e `performance.now()`.
- [ ] **Step 6: `LoginCard`.**
  - Em caso de sucesso: `router.push(data.mustResetPassword ? "/criar-senha" : "/dashboard")`, seguido de `router.refresh()`.
  - Quando `data.code === "default_password_disabled"`: abaixo da mensagem, mostrar o link "Esqueci minha senha" para `/forgot-password`.
- [ ] **Step 7: Verificar.** Rode `npx tsc --noEmit` e `npm test`. Esperado: limpo.
- [ ] **Step 8: Commit.** `git commit -m "Limita tentativas de login e desativa a senha padrao"`

### Task 5: Troca de senha e tela "Crie sua senha" (§3)

**Files:**
- Create: `src/app/api/auth/change-password/route.ts`
- Create: `src/app/(public)/criar-senha/page.tsx`
- Create: `src/components/auth/CreatePasswordForm.tsx`, espelhando o layout de `ResetPasswordForm.tsx`
- Modify: `src/app/api/auth/forgot/route.ts:60-70`
- Modify: `src/app/api/auth/reset/route.ts`

**Interfaces:**
- Consumes:
  - `validateNewPassword` (Task 1);
  - `getSessionFromCookies({ allowPendingPasswordReset: true })`, `issueSession` e `clearSessionTokenCache` (Task 3).
- Produces: `POST /api/auth/change-password`. Corpo: `{ currentPassword?: string; newPassword: string }`. Respostas: `{ ok: true }`, ou `{ ok: false, message }` com 400 ou 401.

- [ ] **Step 1: Rota `change-password`.**
  - Sem sessão: 401.
  - `validateNewPassword` falhou: 400 com a mensagem.
  - Se `!session.mustResetPassword`, a senha atual é obrigatória e precisa conferir. Caso contrário: 400 "Senha atual incorreta.".
  - Se a nova senha conferir com o hash atual: 400 "A nova senha precisa ser diferente da atual.".
  - Gravação, num único `update`, via `issueSession(response, user, { mustResetPassword: false, extraUserData: { password_hash, must_reset_password: false, password_reset_token: null, password_reset_expires_at: null } })`. A pessoa continua logada neste aparelho.
- [ ] **Step 2: Página e formulário.**
  - Página (server):
    - sem sessão (com `allowPendingPasswordReset`): `redirect("/login")`;
    - sessão sem `mustResetPassword`: `redirect("/dashboard")`.
  - Formulário:
    - "Crie sua senha", com campos "Nova senha" e "Confirmar senha" (`autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`);
    - valida localmente que os dois campos são iguais e têm 6 ou mais caracteres;
    - em caso de sucesso: `router.replace("/dashboard"); router.refresh()`;
    - link "Sair": `POST /api/auth/logout`, depois `router.replace("/login")`.
- [ ] **Step 3: `forgot` e `reset`.**
  - `forgot`: remover `must_reset_password: true` do update.
  - `reset`: usar `validateNewPassword` e chamar `clearSessionTokenCache(user.id)` depois do update.
- [ ] **Step 4: Verificar.** Rode `npx tsc --noEmit`. Esperado: limpo. O fluxo é verificado na Task 12, itens 1 e 2.
- [ ] **Step 5: Commit.** `git commit -m "Adiciona troca de senha obrigatoria no primeiro acesso"`

### Task 6: Contas criadas e editadas pela equipe (§3, §4)

**Files:**
- Create: `src/lib/auth/temporary-password-message.ts`, `src/components/admin/TemporaryPasswordDialog.tsx`
- Modify: `src/lib/whatsapp.ts` (adicionar `isPlaceholderPhone`)
- Test: `src/lib/auth/temporary-password-message.test.ts`, `src/lib/whatsapp.test.ts`
- Modify: `src/app/api/admin/users/route.ts`. Mudanças:
  - linha 11 (`DEFAULT_PASSWORD`);
  - linha 37 (schema);
  - linhas 75-79;
  - resposta do POST;
  - `viewer.id` no GET.
- Modify: `src/app/api/admin/users/[id]/route.ts`. Mudanças:
  - schema na linha 40;
  - linha 250;
  - linhas 362-369;
  - as duas saídas de escrita, em ~477 e na transação.
- Modify: `src/app/(app)/admin/usuarios/page.tsx`. Mudanças:
  - `handleCreate` em ~295-380;
  - edição em ~480-530;
  - linhas 1095 e 1116.

**Interfaces:**
- Consumes:
  - `generateTemporaryPassword` e `validateNewPassword` (Task 1);
  - `clearSessionTokenCache` (Task 3);
  - `buildWhatsAppUrl`.
- Produces:
  - `buildTemporaryPasswordMessage(input: { firstName: string; email: string; password: string; appUrl: string }): string`;
  - `isPlaceholderPhone(phone: string | null | undefined): boolean`;
  - `<TemporaryPasswordDialog open onClose user={{ firstName, email, phone }} password />`.
  - API de criação:
    - POST devolve `data.temporaryPassword: string`, sempre;
    - PATCH aceita `generate_temporary_password: true` e devolve `data.temporaryPassword` quando define senha;
    - GET devolve `viewer.id: number`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
test("mensagem da provisória", () => {
  assert.equal(
    buildTemporaryPasswordMessage({ firstName: "Ana", email: "ana@x.com", password: "AbC234xyzK", appUrl: "https://app.exemplo" }),
    "Olá, Ana! Seu acesso ao ranking:\nE-mail: ana@x.com\nSenha provisória: AbC234xyzK\nNo primeiro acesso você vai criar a sua própria senha.\nhttps://app.exemplo/login"
  )
})
test("telefone de teste em qualquer formato", () => {
  for (const p of ["(11) 99999-0000", "11999990000", "+55 11 99999-0000", "5511999990000"]) assert.equal(isPlaceholderPhone(p), true)
  for (const p of ["(12) 99999-0000", null, "", undefined]) assert.equal(isPlaceholderPhone(p), false)
})
```

- [ ] **Step 2: Rodar e ver falhar.** Rode `npm test`. Esperado: FAIL.
- [ ] **Step 3: Implementar as duas funções.**
  - `isPlaceholderPhone` compara `normalizeWhatsAppPhone(phone) === "5511999990000"`.
  - Para o caso `appUrl` com `/` no fim, remover a barra final.
- [ ] **Step 4: Rodar e ver passar.** Rode `npm test`. Esperado: PASS.
- [ ] **Step 5: `POST /api/admin/users`.**
  - Apagar `DEFAULT_PASSWORD`.
  - Schema: `password: z.string().max(100).optional()`.
  - Se a senha veio: `validateNewPassword`, com 400 se falhar. Se não veio: `generateTemporaryPassword()`.
  - `must_reset_password: true` sempre.
  - A resposta inclui `temporaryPassword`.
- [ ] **Step 6: `PATCH /api/admin/users/[id]`.**
  - Schema:
    - `password: z.string().max(100).optional()`;
    - `generate_temporary_password: z.literal(true).optional()`.
  - `isSelf = userId === Number(session.userId)`. Se `isSelf` e (senha, ou gerar, ou e-mail normalizado diferente de `existing.email`): 400 "Para alterar sua própria senha ou e-mail, use a tela Perfil.".
  - Colaborador: trocar a linha 250 por `if (!hasAllowedMembership)`.
  - Senha de outro usuário (digitada e validada, ou gerada):
    - `updates.password_hash`;
    - `updates.must_reset_password = true`;
    - `updates.sessionToken = null`.
  - Papel diferente do atual: `updates.sessionToken = null`.
  - Nas duas saídas de escrita, depois do sucesso: se `updates.sessionToken === null`, chamar `clearSessionTokenCache(userId)`. A resposta inclui `temporaryPassword` quando uma senha foi definida.
  - No GET de `route.ts`: incluir `viewer.id`.
- [ ] **Step 7: Diálogo e tela.**
  - `TemporaryPasswordDialog`, montado com os componentes `Dialog`, `Button` e `Input` existentes:
    - título "Senha provisória de {firstName}";
    - a senha em fonte mono;
    - "Copiar", via `navigator.clipboard`;
    - "Enviar no WhatsApp", via `buildWhatsAppUrl(phone, buildTemporaryPasswordMessage({ ..., appUrl: window.location.origin }))`. O botão é escondido sem telefone válido e quando `isPlaceholderPhone(phone)`. No segundo caso aparece o texto "O telefone do cadastro parece ser de teste. Corrija antes de enviar.";
    - aviso: "Esta senha não será mostrada de novo.".
  - Tela, na criação:
    - placeholder "Deixe em branco para gerar";
    - dica "Se deixar em branco, o sistema gera uma senha provisória.";
    - abrir o diálogo com `data.temporaryPassword`.
  - Tela, na edição:
    - botão "Gerar senha provisória", que envia `{ generate_temporary_password: true }` e abre o diálogo;
    - senha digitada também abre o diálogo com o retorno;
    - quando `user.id === viewer.id`: desabilitar senha e e-mail, esconder "Gerar", e mostrar a dica "Para alterar sua própria senha ou e-mail, use a tela Perfil.".
- [ ] **Step 8: Verificar.** Rode `npx tsc --noEmit`, `npx eslint src` e `npm test`. Esperado: limpo.
- [ ] **Step 9: Commit.** `git commit -m "Senha provisoria para contas criadas pela equipe e escopo do colaborador"`

### Task 7: Perfil — senha atual e fim dos dados de teste (§6, §10)

**Files:**
- Modify: `src/app/api/users/me/route.ts:14-23`, mais o trecho que troca a senha
- Modify: `src/components/profile/ProfileForm.tsx`
- Modify: `src/app/(app)/perfil/page.tsx:20-24` e `108-117`

**Interfaces:**
- Consumes: `POST /api/auth/change-password` (Task 5) e `verifyPassword`.
- Produces: `POST /api/users/me`, que aceita `currentPassword?: string` e não aceita mais `password`.

- [ ] **Step 1: API.**
  - Remover `password` do schema e da lógica.
  - Adicionar `currentPassword: z.string().max(100).optional()`.
  - Se `email` vier e o valor normalizado for diferente do atual, `currentPassword` é obrigatória e precisa conferir:
    - ausente: 400 "Informe sua senha atual para alterar o e-mail.";
    - errada: 400 "Senha atual incorreta.".
- [ ] **Step 2: `ProfileForm`.**
  - O salvar dos dados não envia mais senha.
  - Quando o e-mail digitado difere do inicial, aparece "Senha atual" (obrigatória), enviada como `currentPassword`.
  - Seção separada "Alterar senha", com "Senha atual", "Nova senha" e "Confirmar", chamando `/api/auth/change-password`.
  - Placeholders novos: "Nome", "Sobrenome", "Apelido", "seu@email.com" e "DDD + número".
- [ ] **Step 3: `perfil/page.tsx`.**
  - Sem nenhum valor fictício:
    - nome cai para `session?.name ?? ""`;
    - `nickname`, `email` e `phone` caem para `""`, e o e-mail usa `session?.email` antes do vazio.
  - Exibição: "Não informado" para valor vazio.
  - `formatDateDisplay(null)` devolve "Não informado"; com data, usa `toLocaleDateString("pt-BR", { timeZone: "UTC" })`.
  - O `ProfileForm` recebe os vazios. A API já grava `""` como `null` (linhas 79-100).
- [ ] **Step 4: Verificar.** Rode `npx tsc --noEmit`. Esperado: limpo.
- [ ] **Step 5: Commit.** `git commit -m "Exige senha atual no Perfil e remove dados de teste"`

### Task 8: Telefone só para o adversário (§5)

**Files:**
- Create: `src/lib/domain/challenge-phone.ts`
- Test: `src/lib/domain/challenge-phone.test.ts`
- Modify: `src/app/api/challenges/route.ts:561-572`

**Interfaces:**
- Produces: `canSeeParticipantPhone(input: { viewerId: number; isStaff: boolean; participantId: number; challengerId: number; challengedId: number }): boolean`.

- [ ] **Step 1: Testes que falham.**
  - Staff vê os dois telefones.
  - O desafiante vê o do desafiado e não o próprio.
  - O desafiado vê o do desafiante.
  - Um terceiro não vê nenhum.
- [ ] **Step 2: Rodar e ver falhar.** Rode `npm test`. Esperado: FAIL.
- [ ] **Step 3: Implementar e aplicar na rota.** Fazer `phone: canSee... ? x.phone ?? null : null` para os dois lados, com `isStaff = hasStaffAccess(session)`.
- [ ] **Step 4: Rodar e ver passar.** Rode `npm test` e `npx tsc --noEmit`. Esperado: PASS e limpo.
- [ ] **Step 5: Commit.** `git commit -m "Mostra telefone so do proprio adversario na lista de desafios"`

### Task 9: Uploads limitados (§8)

**Files:**
- Create: `src/lib/storage/upload-limits.ts`
- Modify: `src/lib/storage/avatar.ts`
- Test: `src/lib/storage/avatar.test.ts`
- Modify:
  - `src/app/api/storage/avatar/presign/route.ts`;
  - `src/app/api/storage/branding/presign/route.ts`;
  - `src/lib/storage/s3.ts:59-158`;
  - `src/app/api/users/me/avatar/route.ts`;
  - `src/components/profile/AvatarUploader.tsx:64`;
  - `src/app/(app)/admin/configuracoes/page.tsx:42` e `210-240`;
  - `docs/DEPLOY_EASYPANEL.md` §5.

**Interfaces:**
- Produces:
  - `MAX_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024`;
  - `isOwnAvatarUrl(input: { url: string; userPrefixUrl: string }): boolean`. Quem chama monta `userPrefixUrl = getPublicObjectUrl({ baseUrl, bucket, key: `avatars/${userId}/` })`;
  - `createPresignedPutUrl({ bucket, key, contentType, contentLength, expiresIn = 60 })`, com `contentLength: number` obrigatório;
  - corpo do presign: `{ contentType, size: number }`, e no branding também `kind`.

- [ ] **Step 1: Testes que falham, com prefixo `P = "https://s3.x/bucket/avatars/1/"`.**
  - `P + "1733150000000.png"`: `true`, valendo também para `.jpg`, `.jpeg` e `.webp`.
  - `"https://s3.x/bucket/avatars/12/1.png"`: `false` (prefixo de outro usuário).
  - `P + "../2/1.png"`: `false`.
  - `P + "1.png?x=1"`: `false`.
  - `P + "1.gif"`: `false`.
  - `"https://evil.x/bucket/avatars/1/1.png"`: `false`.
- [ ] **Step 2: Rodar e ver falhar.** Rode `npm test`. Esperado: FAIL.
- [ ] **Step 3: Implementar `isOwnAvatarUrl`.** O resto depois do prefixo tem de casar com `/^\d+\.(jpg|jpeg|png|webp)$/`, o mesmo formato de `buildAvatarKey`.
- [ ] **Step 4: Rodar e ver passar.** Rode `npm test`. Esperado: PASS.
- [ ] **Step 5: Servidor.**
  - Presigns:
    - `size: z.number().int().positive()`;
    - acima do limite: 400 "A imagem deve ter no máximo 2 MB.";
    - repassar `contentLength: size`.
  - `createPresignedPutUrl` põe `ContentLength` no `PutObjectCommand`.
  - `ensureBucketExists`:
    - `Set` de buckets conhecidos, em `globalThis`;
    - se o `HeadBucket` acha o bucket, marca como conhecido e não toca policy nem CORS;
    - só no `CreateBucket` aplica a policy atual e o CORS, com `AllowedOrigins = [new URL(process.env.APP_URL).origin]` quando há `APP_URL`, senão `["*"]`.
  - `users/me/avatar`: trocar o `startsWith(baseUrl)` por `isOwnAvatarUrl`; inválido dá 400 "Imagem inválida.".
- [ ] **Step 6: Clientes e doc.**
  - `AvatarUploader` e `configuracoes` usam `MAX_IMAGE_UPLOAD_BYTES` e enviam `size: file.size` no presign.
  - Em `DEPLOY_EASYPANEL.md` §5, registrar: o app não reaplica mais policy/CORS a cada upload, só ao criar o bucket. Bucket já existente mantém a configuração atual; se for recriado à mão, configurar leitura pública e CORS com a origem do app.
- [ ] **Step 7: Verificar.** Rode `npx tsc --noEmit` e `npm test`. Esperado: limpo.
- [ ] **Step 8: Commit.** `git commit -m "Limita tamanho e dono das imagens enviadas"`

### Task 10: Pedido de saída sem corrida (§9)

**Files:**
- Modify: `src/lib/domain/removal-requests.ts`, em `createRemovalRequest` (linha 50), `approveRemovalRequest` (154) e `rejectRemovalRequest` (197)

**Interfaces:**
- Produces: as mesmas assinaturas e códigos de `RemovalRequestResult` de hoje, sem mudança para quem chama.

- [ ] **Step 1: Aprovar e recusar.**
  - Ler o pedido antes, como hoje, para obter usuário, ranking e nome.
  - Dentro de `db.$transaction`, o primeiro comando é `tx.ranking_removal_requests.updateMany({ where: { id: requestId, status: "pending" }, data: { status, resolved_by, resolved_at } })`. Com `count === 0`, devolver `{ ok: false, code: "not_pending" }` sem fazer mais nada.
  - Aprovar: chamar `removeRankingMembership(tx, ...)` na mesma transação, **depois** do `updateMany`.
  - A notificação só sai depois que a transação resolver com sucesso.
- [ ] **Step 2: Criar.**
  - O check de pendente e o `create` vão para dentro de `db.$transaction`, precedidos de ``tx.$executeRaw`SELECT pg_advisory_xact_lock(CAST(${REMOVAL_REQUEST_LOCK_NAMESPACE} AS integer), CAST(${userId} AS integer))` ``.
  - Usar `REMOVAL_REQUEST_LOCK_NAMESPACE = 2000000001`, um valor que não colide com os de `challenges/route.ts`, que usam `rankingId` e `-rankingId`.
  - A notificação dos admins só sai depois da transação.
- [ ] **Step 3: Verificar.** Rode `npx tsc --noEmit`. Esperado: limpo. A corrida é verificada na Task 12, item 11.
- [ ] **Step 4: Commit.** `git commit -m "Evita aprovar e recusar o mesmo pedido de saida ao mesmo tempo"`

### Task 11: Script de auditoria, somente leitura (Implantação)

**Files:**
- Create: `scripts/audit-passwords.ts`

**Interfaces:**
- Consumes:
  - `isBcryptHash` e `verifyPassword` (Task 1);
  - `isPlaceholderPhone` (Task 6).
- Execução: `npx tsx scripts/audit-passwords.ts`. A primeira linha impressa é o host do banco (só `new URL(DATABASE_URL).host`), para quem roda saber onde está.

- [ ] **Step 1: Escrever o script.**
  - Uma única consulta, `db.users.findMany({ select: { id, first_name, last_name, role, password_hash, must_reset_password, phone, nickname } })`.
  - Categorias, cada uma com contagem e lista `id · nome · papel`:
    - hash não-bcrypt;
    - confere com `player123`;
    - `must_reset_password = true`;
    - telefone de teste;
    - apelido "Rodo" (comparação sem caixa).
  - Nunca imprimir hash, e-mail ou telefone.
  - O arquivo não pode conter `update`, `create`, `delete`, `upsert` nem `$execute`. Confira com `grep -nE 'update|create|delete|upsert|\$execute' scripts/audit-passwords.ts`. Esperado: nenhuma linha.
- [ ] **Step 2: Rodar no Postgres descartável (Task 12, Setup).** Esperado: as contas do seed aparecem nas categorias certas. Não rodar contra produção: isso exige autorização explícita do usuário, fora deste plano.
- [ ] **Step 3: Commit.** `git commit -m "Adiciona auditoria somente leitura de senhas e dados de teste"`

### Task 12: Verificação de ponta a ponta

**Files:** nenhum arquivo do app. Registrar o resultado na mensagem final ao usuário.

- [ ] **Step 1: Setup do Postgres descartável.**

```bash
docker run -d --name tcc-sec-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=tcc -p 55432:5432 postgres:16
export LOCAL_DB=postgresql://postgres:postgres@localhost:55432/tcc
DATABASE_URL=$LOCAL_DB DIRECT_URL=$LOCAL_DB npx prisma db push --skip-generate
DATABASE_URL=$LOCAL_DB DIRECT_URL=$LOCAL_DB npx tsx prisma/seed.ts
DATABASE_URL=$LOCAL_DB DIRECT_URL=$LOCAL_DB npm run dev
```

O `dotenv` e o Next.js não sobrescrevem variáveis já definidas, então o banco usado é o local. Antes de qualquer teste, confirme que a primeira linha do script da Task 11 mostra `localhost:55432`.

Para o item 10, que envolve upload, suba um MinIO descartável:

```bash
docker run -d --name tcc-sec-minio -p 59000:9000 minio/minio server /data
```

Rode o app com `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_ACCESS_KEY=minioadmin`, `S3_SECRET_KEY=minioadmin` e `S3_BUCKET` sobrescritos da mesma forma.

O seed já cria `player@tcc.com` com `player123` (serve ao item 14) e `admin@tcc.com` com `admin123`. Monte com SQL no banco local os dados que o seed não cria:
- um ranking com dois jogadores e um desafio entre eles;
- um terceiro jogador;
- um colaborador ligado a outro ranking;
- um pedido de saída pendente;
- um jogador com telefone `(11) 99999-0000`.

- [ ] **Step 2: Executar os itens 1 a 15 do checklist do desenho (§Verificação)**, usando o navegador e `curl` com cookie. Para cada item, anotar OK ou FALHOU com o que se viu. No item 11, dispare aprovar e recusar em paralelo com `curl ... & curl ... & wait`: exatamente uma resposta deve ser `ok: true`, e a outra `not_pending`.
- [ ] **Step 3: Verificações estáticas.** Rode `npm test`, `npx tsc --noEmit` e `npx eslint src`. Esperado: tudo limpo. Avisos de lint que já existiam antes deste branch devem ser listados à parte, e não corrigidos.
- [ ] **Step 4: Limpar.** Rode `docker rm -f tcc-sec-pg tcc-sec-minio`.
- [ ] **Step 5: Relatar ao usuário** o checklist com o resultado de cada item. Lembrar que o deploy depende de dois passos:
  - a auditoria em produção, somente leitura e com autorização explícita;
  - qualquer limpeza de dados, com uma segunda autorização.
