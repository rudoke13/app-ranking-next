# Superpower — Camadas de cache

O app usa **caches em memória de processo** para reduzir carga no banco em pontos quentes. Todos têm TTL configurável por env e são **por instância** (não compartilhados entre réplicas) — por isso há revalidação no banco onde a correção importa.

## Resumo

| Cache | Arquivo | Chave → valor | TTL (env, padrão) | Revalida no DB? |
|-------|---------|---------------|-------------------|-----------------|
| Verificação de JWT | `lib/auth/jwt.ts` | token → payload | `JWT_VERIFY_CACHE_TTL_MS` (10s) | — (assinatura) |
| Registro de sessão | `lib/auth/session.ts` | userId → token, papel, troca pendente | `SESSION_TOKEN_CACHE_TTL_MS` (5min) | **sim**, ao divergir |
| Rankings de colaborador | `lib/domain/collaborator-access.ts` | userId → rankingIds | `COLLABORATOR_RANKING_IDS_CACHE_TTL_MS` (60s) | — |
| Janelas de rodada | `lib/domain/challenges.ts` | rankingId → rounds | 5s (constante) | — |
| Branding | `lib/branding.ts` | global | 60s (Next cache) | — |

## 1. Verificação de JWT (`jwt.ts`)
Cache `token → SessionPayload|null`, TTL 10s, máx. 500 entradas. Evita reverificar a mesma assinatura em rajada de requests. Cacheia inclusive falhas (`null`).

## 2. Registro de sessão (`session.ts` + `session-state.ts`)
Cache `userId → { sessionToken, role, mustResetPassword }` (TTL 5min) + de-dupe de leituras in-flight. A lógica pura (cache e decisão) fica em `session-state.ts`, com testes.

Fluxo em `getSessionFromCookies(options?)`:
1. Verifica JWT → extrai `userId` e `sessionToken` esperado.
2. Se há registro em cache com token **igual** ao esperado → decide com ele (sem ir ao banco).
3. Senão → **lê o banco** (`session_token`, `role`, `must_reset_password`) e guarda no cache.
4. `resolveSession`: token diferente/ausente → nega; **papel vem do banco** (o do cookie é ignorado); `must_reset_password` → nega, exceto com `allowPendingPasswordReset` (logout, validate, troca de senha, `/criar-senha`).

`primeSessionCache` (login/troca de senha, via `issueSession`) e `clearSessionTokenCache` mantêm coerência. **Toda escrita que muda token, papel, senha ou marcação de troca chama `clearSessionTokenCache` depois de efetivada.** O `clear` incrementa uma geração por usuário, e uma leitura do banco iniciada antes dele não regrava o cache (evita recolocar o token antigo). Limite de 500 entradas com poda FIFO.

**Mais de uma réplica:** o `clear` só vale no processo que fez a escrita; nas outras réplicas a revogação/mudança de papel leva até o TTL (5 min) para valer.

> **Por que importa:** é o que permite caches longos sem "prender" sessões revogadas — a divergência sempre cai para a verdade do banco antes de negar.

## 3. Rankings de colaborador (`collaborator-access.ts`)
Cache `userId → number[]` (rankings gerenciáveis), TTL 60s, máx. 300 entradas, de-dupe in-flight. Reduz consultas a `collaborator_rankings` nas rotas admin. Guardado em `globalThis` para sobreviver a hot-reload em dev.

## 4. Janelas de rodada (`challenges.ts`)
Cache `rankingId → { openRankingRound, openGlobalRound }`, TTL **5s**. As janelas são lidas com altíssima frequência (toda checagem de "posso desafiar"); 5s evita martelar o banco sem perceptível desatualização.

## 5. Branding (`branding.ts`)
`getAppBranding()` usa cache do Next (60s) sobre `app_settings`. Ver [branding-pwa-maintenance](./branding-pwa-maintenance.md).

## Implicações em múltiplas réplicas

- Caches são **locais ao processo**. Com N réplicas, uma mudança (ex.: logout, troca de permissão de colaborador, edição de branding) pode levar até o TTL para refletir em todas.
- Pontos sensíveis à correção (sessão) **revalidam no banco** ao divergir — então a inconsistência é de *performance*, não de *segurança*.
- Branding/janelas/colaborador toleram alguns segundos de atraso por design.

## Ao mexer aqui

- Ajuste TTLs por env, sem alterar código.
- Se mudar para cache distribuído (Redis), preserve o padrão "cache otimista + revalidação no banco para sessão".
- Não cacheie dados de autorização **sem** caminho de revalidação.
