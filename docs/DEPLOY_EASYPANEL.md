# Deploy no EasyPanel (Produção)

Guia de migração do **Coolify → EasyPanel**.

O app já é agnóstico de plataforma: a unidade de deploy é o [`Dockerfile`](../Dockerfile)
(multi-stage, Next `standalone`) e **nenhuma variável específica de painel é lida pelo
código**. Portanto o build não muda em nada. O trabalho real da migração está em três
pontos: **os arquivos do MinIO**, **o domínio público do MinIO** e **o DNS/virada**.

Enquanto a virada não for concluída, o guia válido para produção continua sendo o
[DEPLOY_COOLIFY.md](./DEPLOY_COOLIFY.md).

---

## 0) O que muda e o que não muda

| Item | Muda na migração? |
| --- | --- |
| Dockerfile / build | Não. O EasyPanel usa o mesmo `Dockerfile` da raiz. |
| Banco (Supabase) | Não. É externo — só copiar `DATABASE_URL`/`DIRECT_URL`. |
| SMTP (Mail Baby) | Não, só replicar as vars (mas **revalide a porta**, ver §8). |
| MinIO (avatares/branding) | **Sim** — precisa recriar o serviço, **migrar os arquivos** e rever o domínio. |
| `APP_URL` | **Sim**, se o domínio do app mudar. Alimenta o link do e-mail de reset. |
| `S3_ENDPOINT_INTERNAL` | **Sim** — o hostname interno do MinIO muda de painel para painel. |
| Auto-deploy no `git push` | **Sim** — precisa ser reconfigurado (§9). |

---

## 1) ⚠️ Decida isto primeiro: o domínio público do MinIO

**O banco guarda a URL absoluta das imagens, não a key.** O avatar é salvo em
`users.avatar_path` já como URL completa ([users/me/avatar/route.ts:44-47](../src/app/api/users/me/avatar/route.ts#L44-L47)),
montada a partir de `S3_PUBLIC_BASE_URL` ([s3.ts:159-174](../src/lib/storage/s3.ts#L159-L174)).
O mesmo vale para o branding em `app_settings` (`logo_url`, `favicon_url`, `pwa_icon_url`).

Consequência: **se o domínio do MinIO mudar, todas as imagens já existentes quebram**
(ficam apontando para o servidor antigo). Há dois caminhos:

**Opção A — manter o mesmo subdomínio (recomendado).**
Reaproveite o subdomínio atual do MinIO (ex.: `s3.seudominio.com`) e, na virada, aponte
o DNS dele para o servidor do EasyPanel. `S3_PUBLIC_BASE_URL` fica idêntico e **nenhum
UPDATE no banco é necessário**.

**Opção B — domínio novo.**
Depois de migrar os arquivos, reescreva os prefixos no banco (schema `public`):

```sql
-- Confira o impacto ANTES de atualizar:
SELECT count(*) FROM users WHERE avatar_path LIKE 'https://s3.ANTIGO/%';

UPDATE users
   SET avatar_path = replace(avatar_path, 'https://s3.ANTIGO', 'https://s3.NOVO')
 WHERE avatar_path LIKE 'https://s3.ANTIGO/%';

UPDATE app_settings
   SET logo_url     = replace(logo_url,     'https://s3.ANTIGO', 'https://s3.NOVO'),
       favicon_url  = replace(favicon_url,  'https://s3.ANTIGO', 'https://s3.NOVO'),
       pwa_icon_url = replace(pwa_icon_url, 'https://s3.ANTIGO', 'https://s3.NOVO');
```

Faça isso **com backup do banco** e só depois de confirmar que os arquivos já estão
servindo no domínio novo.

---

## 2) Criar o projeto e o App Service

1. Crie o projeto no EasyPanel (ex.: `ranking-tcc`).
2. `+ Service` → **App**.
3. Aba **Source**: GitHub → repositório `rudoke13/app-ranking-next`, branch `main`.
4. Aba **Build**: Builder = **Dockerfile**, path `./Dockerfile`.

O EasyPanel usa o Dockerfile automaticamente quando ele existe na raiz; selecionar
explicitamente evita cair no buildpack.

---

## 3) Domínio, porta e healthcheck

- **Port**: `3000` (o Dockerfile define `PORT=3000` e `HOSTNAME=0.0.0.0`).
- **Domains**: adicione o domínio do app e ative SSL (Let's Encrypt).
- **Healthcheck**: `/api/health` — rota simples que devolve `{ ok: true }`
  ([health/route.ts](../src/app/api/health/route.ts)). O `Dockerfile` já traz um
  `HEALTHCHECK` interno via `curl`; configurar no painel é opcional, mas ajuda o
  rolling update a não derrubar o serviço antes da hora.

---

## 4) Variáveis de ambiente

> **Copie os valores atuais do painel do Coolify, não do `.env.example`.** O exemplo
> usa `schema=ranking_tcc`, mas a produção roda no schema **`public`**, via *session
> pooler* do Supabase na **porta 5432**.

> ⚠️ **Exporte TODAS as envs do Coolify para um arquivo local ANTES de destruir ou
> resetar o servidor antigo.** Os arquivos do MinIO têm backup (§6) e o banco é externo,
> mas os *valores* das variáveis existem só no painel. O `JWT_SECRET` é o caso crítico:
> não dá para recuperar e, se ele mudar, **todas as sessões ativas caem** e os tokens de
> reset de senha em aberto param de validar. `DATABASE_URL`, `SMTP_PASS` e as chaves do
> S3 também só existem lá.
>
> Note que o `.env` local **não serve** como fonte de verdade: `S3_PUBLIC_ENDPOINT` nele
> aponta para `http://localhost:9000`, valor que quebraria o upload de avatar em produção
> (ele entra na assinatura do presign, [s3.ts:144-149](../src/lib/storage/s3.ts#L144-L149)).

### Obrigatórias

| Variável | Observação |
| --- | --- |
| `DATABASE_URL` | Supabase (pooler). Copiar exatamente do Coolify. |
| `DIRECT_URL` | Conexão direta (migration/introspection). |
| `JWT_SECRET` | **Mesmo valor de hoje** — trocar invalida todas as sessões ativas. |
| `APP_URL` | URL pública final do app. Usada no link do e-mail de reset. |
| `S3_ENDPOINT_INTERNAL` | Hostname interno do MinIO (§5). |
| `S3_ENDPOINT` | Endpoint público do MinIO. |
| `S3_PUBLIC_ENDPOINT` | Endpoint que o **navegador** usa no upload presignado. |
| `S3_PUBLIC_BASE_URL` | Base das URLs salvas no banco (ver §1). |
| `S3_REGION` | `us-east-1` |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Credenciais do MinIO. |
| `S3_BUCKET` | `tcc-avatars` |
| `S3_FORCE_PATH_STYLE` | `true` (obrigatório no MinIO). |
| `NEXT_PUBLIC_APP_NAME` | `Ranking Tenis TCC` |
| `APP_TIMEZONE` | `America/Sao_Paulo` |
| `ADMIN_LOGO_EMAIL` | E-mail do admin dono do branding. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | Ver §8. |

### Dispensáveis

- `NODE_ENV` — já vem `production` do Dockerfile.
- `INTERNAL_APP_URL` — **não é lida por nenhum código** em `src/`; sobrou do
  `docker-compose.yaml`. Pode ser omitida.

### Por que três variáveis de endpoint S3

São três caminhos de rede diferentes ([s3.ts:21-26](../src/lib/storage/s3.ts#L21-L26) e
[s3.ts:144-149](../src/lib/storage/s3.ts#L144-L149)):

- `S3_ENDPOINT_INTERNAL` → o **container do app** falando com o MinIO pela rede interna.
- `S3_PUBLIC_ENDPOINT` → entra na **assinatura da URL presignada**; é o host para onde o
  navegador vai dar `PUT`. Se estiver errado, o upload falha com assinatura inválida.
- `S3_PUBLIC_BASE_URL` → o prefixo gravado no banco e usado no `<img>`.

---

## 5) MinIO

1. `+ Service` → template **MinIO** (ou App Service com a imagem `minio/minio` e o
   comando `server /data --address ":9000" --console-address ":9001"`, espelhando o
   [docker-compose.yaml:55-66](../docker-compose.yaml#L55-L66)).
2. Nomeie o serviço `minio`.
3. **Mounts**: volume montado em `/data`. No host, o EasyPanel materializa isso em
   `/etc/easypanel/projects/<projeto>/minio/volumes/<volume>` — é esse diretório que
   você vai usar no plano B da migração de arquivos.
4. **Domains**: publique a API (porta 9000) em `s3.seudominio.com` com SSL. O console
   (9001) é opcional; se publicar, use outro subdomínio.
5. Credenciais: defina `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` e use os mesmos valores
   em `S3_ACCESS_KEY`/`S3_SECRET_KEY`.

**Hostname interno**: dentro do mesmo projeto, os serviços se enxergam pelo nome — ou
seja, `S3_ENDPOINT_INTERNAL=http://minio:9000`. Confirme o hostname exato na aba de
credenciais/rede do serviço antes de dar deploy.

**Policy e CORS só são aplicados quando o próprio app cria o bucket.** Se o bucket não
existe, `ensureBucketExists()` cria e tenta aplicar policy public-read e CORS (origem =
`APP_URL`, ou `*` sem `APP_URL`), **engolindo erros silenciosamente**
([s3.ts](../src/lib/storage/s3.ts)). Se o bucket **já existe** — inclusive quando foi
criado pela migração da seção 6 (`mc mirror`) —, o app **não mexe** na policy nem no
CORS (antes ele reaplicava a cada upload). Nesse caso, configure à mão no console do
MinIO: leitura pública (`s3:GetObject`) e CORS com `GET`/`PUT` para a origem do app.
Sintomas de configuração faltando: imagens voltando 403 (policy) ou upload falhando no
navegador por CORS — o app não vai reclamar.

---

## 6) Migrar os arquivos do MinIO

Os avatares e o branding estão no volume do MinIO antigo. **Sem esta etapa, todas as
fotos somem.**

### 6.1) Backup local verificado (faça isto primeiro)

Independente do plano de migração, tire uma cópia fora dos dois servidores. Executado em
28/07/2026 — 76 objetos, 47 MiB:

```bash
brew install minio-mc

mc alias set tccprod https://s3.taubatecountryclub.com.br ACCESS_KEY SECRET_KEY
mc ls --recursive --summarize tccprod/tcc-avatars | tail -5

DEST=~/Backups/minio/tcc-avatars-$(date +%Y%m%d-%H%M)
mkdir -p "$DEST"
mc mirror --preserve tccprod/tcc-avatars "$DEST"

# Paridade — é isto que valida o backup:
echo "remoto: $(mc ls --recursive tccprod/tcc-avatars | wc -l)"
echo "local:  $(find "$DEST" -type f | wc -l)"

# A policy do bucket NÃO vem no mirror; sem ela as imagens voltam 403 no restore:
mc anonymous get-json tccprod/tcc-avatars > ~/Backups/minio/policy-tcc-avatars.json

tar -czf "$DEST.tar.gz" -C "$(dirname "$DEST")" "$(basename "$DEST")"
gzip -t "$DEST.tar.gz" && echo "tar OK"
```

A policy esperada é `PublicRead` com `s3:GetObject` em `tcc-avatars/*`. Restore:
`mc mirror --overwrite "$DEST" ALIAS/tcc-avatars`.

> **Troque as credenciais na virada.** Hoje o MinIO de produção roda com o usuário root
> default (`minioadmin`), autenticável pela internet no endpoint público — isso dá
> permissão de escrita e exclusão no bucket, não só leitura. Defina
> `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` novos no EasyPanel e reflita em
> `S3_ACCESS_KEY`/`S3_SECRET_KEY`.

### 6.2) Servidor → servidor

**Plano A — `mc mirror` (recomendado; funciona pelos domínios públicos, sem SSH):**

```bash
mc alias set antigo https://s3.ANTIGO  ACCESS_KEY SECRET_KEY
mc alias set novo   https://s3.NOVO    ACCESS_KEY SECRET_KEY

mc mirror --overwrite antigo/tcc-avatars novo/tcc-avatars

# Confirme a paridade antes de virar o DNS:
mc ls --recursive antigo/tcc-avatars | wc -l
mc ls --recursive novo/tcc-avatars   | wc -l
```

**Plano B — cópia do diretório de dados (exige acesso aos dois hosts):** pare os dois
MinIO, `rsync` do data dir antigo para
`/etc/easypanel/projects/<projeto>/minio/volumes/<volume>/`, ajuste o dono dos arquivos
e suba de novo. Copiar com o MinIO rodando pode gerar estado inconsistente.

---

## 7) Supabase

Não há migração de banco: o Supabase é externo e continua o mesmo. Só copie
`DATABASE_URL` e `DIRECT_URL`.

Vale conferir se o Supabase tem restrição de IP/rede configurada — nesse caso, libere o
IP do servidor novo **antes** da virada.

---

## 8) SMTP (recuperação de senha)

Replique `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` e `SMTP_PORT`.

- Hoje roda em **465 (SSL)** porque o host do Coolify **bloqueava a saída na 587**. O
  código trata 465 como `secure` automaticamente ([mailer.ts:14](../src/lib/email/mailer.ts#L14)).
  No servidor novo, a 587 pode estar liberada — mas **465 continua sendo a escolha
  segura**; só mude se tiver motivo.
- `SMTP_USER` é o login do Mail Baby (`mbXXXXX`), **não** o e-mail.
- `SMTP_FROM` precisa ser uma **caixa real e existente** no domínio, senão o relay
  rejeita com `550 Sender verify failed`.
- `APP_URL` precisa estar no domínio final **antes** de testar o reset, senão o link do
  e-mail sai apontando para o lugar errado ([mailer.ts:39-61](../src/lib/email/mailer.ts#L39-L61)).

Diagnóstico: `/api/auth/forgot` sempre responde sucesso (anti-enumeração). O resultado
real sai no log de runtime com o prefixo `[forgot-password]`, incluindo `accepted`/
`rejected` do servidor SMTP.

---

## 9) Auto-deploy

No Coolify o deploy disparava sozinho no `git push origin main`. No EasyPanel:

- **Service → Deploy → Auto Deploy**: o EasyPanel registra o webhook no GitHub e cada
  push passa a disparar build + rolling update.
- Alternativa: usar a URL de webhook do serviço (`POST /api/deploy/<TOKEN>`) a partir de
  um GitHub Action.

Enquanto isso não for ligado, **o deploy é manual pelo botão do painel** — não confie no
push.

---

## 10) Prisma

- **Não existe pasta `prisma/migrations/`.** O que há em [`prisma/`](../prisma/) são
  scripts `.sql` avulsos aplicados manualmente (`notifications.sql`,
  `removal_requests.sql`, `performance_indexes_supabase.sql`, etc.). Ou seja,
  `prisma migrate deploy` não tem o que aplicar — não inclua isso no fluxo de deploy.
- `prisma generate` roda dentro do build (Dockerfile) e no `start:prod`.
- **Nunca** rode o seed em produção (`prisma/seed.ts`) — ele é para ambiente limpo.

---

## 11) Ordem da virada

1. Subir MinIO no EasyPanel e **espelhar os arquivos** (§6), com o Coolify ainda no ar.
2. Subir o App Service com as envs, **usando um domínio temporário** do EasyPanel.
3. Rodar o checklist funcional (§12) no domínio temporário.
4. Baixar o TTL do DNS algumas horas antes da virada.
5. Rodar um `mc mirror` final (pega o que subiu no meio do caminho).
6. Apontar o DNS do app e do `s3.` para o servidor novo; emitir SSL.
7. Ajustar `APP_URL` (e `S3_*`, se mudou de domínio) e redeployar.
8. Se for o caso, rodar o UPDATE de prefixo do §1.
9. Manter o Coolify **parado, mas não destruído**, por alguns dias.

---

## 12) Checklist de teste

- Login admin e player (inclusive no celular — os campos de senha têm
  `autocapitalize/autocorrect` desligados).
- **Recuperação de senha ponta a ponta**: recebe o e-mail, o link abre no domínio certo,
  a nova senha funciona.
- **Avatares antigos aparecem** (valida o §1 + §6).
- **Upload de avatar novo** (valida presign, CORS e policy).
- Listar rankings/jogadores; criar desafio e registrar resultado.
- Páginas `/admin` e branding (logo/favicon/PWA).
- Revalidação de página estática sem `EACCES` no log (o `--chown` do
  [Dockerfile:55-56](../Dockerfile#L55-L56) cobre isso).

---

## 13) Rollback

Enquanto o DNS antigo ainda resolver, o caminho de volta é apontar o DNS de volta para o
Coolify — por isso o item 9 do §11.

**Se o servidor antigo for resetado** (Coolify destruído em vez de apenas parado), esse
rollback deixa de existir: não há para onde apontar o DNS de volta. Nesse cenário o
seguro é ter, antes do reset, (a) as envs exportadas (§4), (b) o backup do MinIO
verificado (§6.1) e (c) o Supabase intacto — com os três, o app é reconstruível do zero
pelo `Dockerfile`, mas o caminho é *reinstalar*, não *voltar*. Depois de rodar o UPDATE do §1 (Opção B), o rollback
exige desfazer o UPDATE também; guarde o `SELECT` de contagem e um dump do banco.

No EasyPanel, cada deploy gera uma imagem — dá para voltar para um deploy anterior pelo
histórico do serviço.

---

## 14) Notas de build e limites

- **RAM do build**: o `Dockerfile` fixa `NODE_OPTIONS=--max-old-space-size=1536`
  ([Dockerfile:41](../Dockerfile#L41)) porque o passo "Running TypeScript" era
  **OOM-killed silenciosamente** (exit 255, sem mensagem). Se o servidor novo tiver menos
  RAM e o build morrer sem erro, baixe para `1024` ou adicione swap.
- **Uma réplica só.** Os caches são em memória de processo e não são compartilhados entre
  instâncias (ver `docs/superpowers/caching-layers.md`). Escalar para 2+ réplicas gera
  leitura inconsistente entre elas.
- **Cache ISR**: o `--chown=nextjs:nodejs` nas cópias de `.next/standalone` e
  `.next/static` é obrigatório — sem ele, o runtime não escreve em `.next/server/app` e
  a revalidação quebra com `EACCES`.
- `sharp` em Alpine: se aparecer erro, instalar as libs no Alpine ou trocar a base para
  Debian.
