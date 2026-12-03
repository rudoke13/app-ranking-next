# Correções de segurança — desenho

**Data:** 02/12/2026 · **Status:** aprovado pelo usuário em 02/12/2026 (abordagem 1 + senha provisória A + as 8 decisões listadas na conversa) · **Origem:** [revisão geral](../../REVISAO-2026-12-02.md), seções 1 (S1–S9) e 2 (D1).

## Por quê

A revisão geral encontrou falhas que permitem **tomar a conta de um jogador** (senha padrão conhecida, colaborador trocando senha de jogador de outro ranking) e **manter um acesso que o admin já retirou** (papel lido do cookie de 1 ano). Nenhuma delas depende de regra do ranking, por isso é a primeira frente. As regras do ranking (desafios, posições, ponto azul, W.O.) **não são tocadas** aqui.

## Objetivos

1. Nenhuma conta fica com senha conhecida. Toda senha definida por outra pessoa (admin/colaborador) é **provisória** e precisa ser trocada no primeiro acesso.
2. Papel e "precisa trocar a senha" passam a vir **do banco** em toda verificação de sessão. Mudanças feitas pelo admin valem na próxima ação da pessoa.
3. Fechar as demais brechas: colaborador fora do escopo (S2), telefone exposto (S4), troca de senha/e-mail sem senha atual (S5), cache de sessão após reset (S6), login sem limite e que revela e-mails (S7), upload sem limite (S8), corrida no pedido de saída (S9), dados de teste no Perfil (D1).

## Não-objetivos

- Regras do ranking e telas do jogador (frentes 2 e 3).
- Infra: credenciais root do MinIO (`minioadmin`), troca do `JWT_SECRET`, migração para o EasyPanel.
- Convite por e-mail, 2FA, login social.
- Mudar o comportamento atual de **uma sessão por usuário** (cada login gera um `session_token` novo e derruba o aparelho anterior — [login/route.ts:97-102](../../../src/app/api/auth/login/route.ts#L97-L102)). Mantido.
- Mudar a validade do cookie (1 ano). Mantida.
- Alterar o schema do banco.

## Anti-objetivos (seria um fracasso mesmo "funcionando")

- Deslogar todo mundo no deploy, ou forçar troca de senha em quem já tem senha própria e nunca pediu reset.
- Jogador preso em loop entre `/login` e `/criar-senha`.
- Admin perder o próprio acesso (ex.: ser obrigado a trocar uma senha que ele mesmo definiu para si).
- Qualquer teste rodado contra o banco de produção.
- Mudança visível para o jogador comum além de: a tela "Crie sua senha" (só quando aplicável), o campo "Senha atual" no Perfil e a mensagem de limite de tentativas no login.

## Restrições

- **Sem migrations**: o projeto não tem `prisma/migrations/`; mudanças de schema exigem SQL manual em produção. Por isso este desenho usa só colunas que já existem: `users.must_reset_password`, `users.session_token`, `users.password_hash`, `users.password_reset_*`.
- **Uma réplica**: caches são em memória de processo ([caching-layers](../caching-layers.md)). Limitador de tentativas e cache de sessão em memória são aceitáveis. Com mais de uma réplica, a revogação vale em até 5 min (TTL do cache) — documentar.
- **O `.env` local aponta para o Supabase de produção.** Toda verificação roda em um Postgres descartável local (Docker), com `DATABASE_URL`/`DIRECT_URL` sobrescritos na linha de comando.
- Regra do usuário: confirmar regra antes de mexer. Nada aqui muda regra do ranking; mudanças de permissão estão descritas abaixo e foram aprovadas na conversa.

## Abordagens consideradas

**Como a sessão sabe o papel e a marcação de troca de senha**

| | Abordagem | Troca | Decisão |
|---|---|---|---|
| 1 | **A sessão consulta o banco.** A consulta que `getSessionFromCookies` já faz (a cada 5 min por usuário) passa a trazer também `role` e `must_reset_password`. O papel do cookie deixa de valer. | Banco é a fonte da verdade, inclusive para edições diretas/scripts; custo de banco igual ao de hoje. Mudança num ponto central (41 arquivos dependem dele). | **Escolhida** |
| 2 | Reemitir o cookie: papel e marcação dentro do JWT; toda mudança força novo login; bloqueio no `proxy.ts`. | Menos pontos tocados, mas depende de lembrar de forçar novo login em todo lugar que muda papel/senha; se esquecer, volta o problema de hoje. | Descartada |

**Como a conta nova recebe a senha**

| | Abordagem | Decisão |
|---|---|---|
| A | **Senha provisória**: admin digita ou o sistema sorteia; aparece uma vez; o admin manda por WhatsApp; troca obrigatória no primeiro acesso. | **Escolhida pelo usuário** |
| B | Convite por e-mail com link "crie sua senha". | Descartada (depende de e-mail real e lido) |
| C | As duas, admin escolhe. | Descartada |

## Desenho

### 1. Sessão vinda do banco (S3)

- `getSessionFromCookies(options?: { allowPendingPasswordReset?: boolean })` em [session.ts](../../../src/lib/auth/session.ts):
  - verifica o JWT como hoje;
  - obtém do cache ou do banco, **na mesma consulta**, `{ sessionToken, role, mustResetPassword }`;
  - se o token divergir → `null` (como hoje);
  - devolve o payload com `role` **substituído pelo valor do banco** e um campo novo `mustResetPassword: boolean`;
  - se `mustResetPassword` for `true` e a opção `allowPendingPasswordReset` não for passada → devolve `null`.
- Cache: a entrada passa a guardar `{ sessionToken, role, mustResetPassword, expiresAt }`. `primeSessionTokenCache` recebe os três valores. `clearSessionTokenCache(userId)` é chamado em toda escrita que muda token, papel, senha ou marcação.
- Usam `allowPendingPasswordReset: true`: `POST /api/auth/logout`, `GET /api/auth/validate`, `POST /api/auth/change-password` (nova) e a página `/criar-senha`.
- `SessionGate`: chama com `allowPendingPasswordReset: true`; se `mustResetPassword` → `redirect("/criar-senha")`. Header e navegação usam o papel do banco.
- `proxy.ts`: continua só com o JWT (filtro grosso, sem banco). Adicionar `/criar-senha` ao `matcher` (exige cookie).
- Tipo `SessionPayload` ganha `mustResetPassword?: boolean`. JWTs antigos continuam válidos (o campo vem do banco), então **ninguém é deslogado no deploy**.

### 2. Revogação e rotação de sessão

- Utilitário `revokeUserSessions(client, userId)`: grava `session_token = null` e limpa o cache do usuário.
- Chamado quando: (a) admin/colaborador define senha para **outro** usuário; (b) admin muda o papel de alguém; (c) reset por e-mail concluído (hoje já zera o token, mas não limpa o cache — S6).
- Quando o **próprio** usuário troca a senha (Perfil ou `/criar-senha`): gerar novo `session_token`, gravar, limpar cache e **reemitir o cookie na mesma resposta** — ele continua logado no aparelho atual.

### 3. Senha provisória e primeiro acesso (S1)

- **Remover** `DEFAULT_PASSWORD = "player123"` ([admin/users/route.ts:11](../../../src/app/api/admin/users/route.ts#L11)) e o texto "Se deixar em branco, usamos player123." ([admin/usuarios/page.tsx:1116](../../../src/app/(app)/admin/usuarios/page.tsx#L1116)).
- Gerador `generateTemporaryPassword()` (servidor, `crypto`): 10 caracteres de um alfabeto sem ambíguos (sem `0 O 1 l I`).
- **Criar usuário** (`POST /api/admin/users`): senha opcional. Se vazia → o servidor gera a provisória e a devolve em `temporaryPassword` **só nessa resposta**. Toda conta criada por admin/colaborador nasce com `must_reset_password = true`, digitada ou gerada.
- **Editar usuário** (`PATCH /api/admin/users/[id]`): ao definir `password` (ou com `generate_temporary_password: true`, que gera no servidor e devolve `temporaryPassword`): grava o hash, `must_reset_password = true` e revoga as sessões do alvo. **Se o alvo é o próprio usuário logado**, a rota recusa troca de senha e de e-mail ("Para alterar sua própria senha ou e-mail, use a tela Perfil.") — o Perfil pede a senha atual, a tela de admin não; sem isso a conta mais valiosa (admin) ficaria sem a proteção do item 6. A tela de admin desabilita esses campos ao editar a si mesmo. *(decisão do construtor, após a revisão)*
- Mínimo de 6 caracteres em todos os caminhos (hoje o admin aceita 4).
- **Tela do admin** (`/admin/usuarios`): após criar ou gerar, um diálogo "Senha provisória de *Fulano*: `XXXX`" com **Copiar** e **Enviar no WhatsApp** (link `wa.me` com o telefone do jogador e a mensagem: e-mail de acesso, senha provisória, aviso de que no primeiro acesso ele cria a própria senha, e o endereço do app). Sem telefone → só Copiar. Telefone de teste `(11) 99999-0000` (gravado por engano pelo Perfil, ver item 10) → só Copiar, com aviso para corrigir o cadastro: senão a senha iria para um estranho. Aviso: "Esta senha não será mostrada de novo." Botão "Gerar senha provisória" também na edição.
- **Senha `player123` desativada** *(recomendação; confirmar com o usuário)*: o login recusa `player123` antes de procurar a conta (mesma resposta exista ou não a conta) com "A senha padrão foi desativada. Use “Esqueci minha senha” ou peça uma senha provisória ao administrador."; e nenhum caminho aceita `player123` como senha nova. Motivo: marcar troca obrigatória nessas contas não basta — em `/criar-senha` não se pede a senha atual, então quem soubesse o e-mail entraria com `player123` e definiria a senha do sócio. Não grava nada no banco. Quem já está logado continua logado.
- **Login**: a resposta inclui `mustResetPassword`; `LoginCard` vai para `/criar-senha` quando `true`, senão `/dashboard`.
- **Página `/criar-senha`**: fora do `SessionGate` (sem menu), layout simples com o logo do branding. Campos "Nova senha" e "Confirmar" (mín. 6, com `autocapitalize`/`autocorrect` desligados como nos outros campos de senha), botão Salvar e link Sair. Servidor: sem sessão → `/login`; sessão sem `mustResetPassword` → `/dashboard`.
- **`POST /api/auth/change-password`** `{ currentPassword?, newPassword }`:
  - com `mustResetPassword`: `currentPassword` não é exigida (a pessoa acabou de entrar com a provisória);
  - sem `mustResetPassword`: `currentPassword` é exigida e conferida;
  - a nova senha não pode ser igual à atual (impede reaproveitar a provisória);
  - grava hash, `must_reset_password = false`, limpa `password_reset_*`, rotaciona a sessão (item 2) e reemite o cookie.
- **`/api/auth/forgot`**: deixa de gravar `must_reset_password = true` ([forgot/route.ts:66](../../../src/app/api/auth/forgot/route.ts#L66)) — quem pediu reset e lembrou a senha não é forçado a trocar.
- **Senhas legadas em texto puro** ([password.ts:34-36](../../../src/lib/auth/password.ts#L34-L36)): no login bem-sucedido com hash não-bcrypt, regravar a senha como bcrypt (migração transparente, sem forçar troca).

### 4. Colaborador (S2)

- `PATCH /api/admin/users/[id]`: para colaborador, exigir **sempre** que o alvo tenha vínculo em um ranking do colaborador — remover a exceção `&& !parsed.data.membership` ([users/[id]/route.ts:250](../../../src/app/api/admin/users/[id]/route.ts#L250)). A lista de usuários do colaborador já só mostra jogadores dos rankings dele, então a tela não perde nenhuma função.
- O colaborador continua podendo definir senha provisória para jogadores dos rankings dele (mesmo fluxo do item 3).

### 5. Telefone (S4)

- `GET /api/challenges` ([route.ts:381-400, 561-572](../../../src/app/api/challenges/route.ts#L381-L400)): para quem não é staff, `phone` só vem preenchido para o **adversário** nos desafios em que o jogador participa; nos demais, `null`. Admin e colaborador continuam recebendo. A tela não muda (ela já só usa o telefone do adversário).

### 6. Perfil: senha atual (S5)

- `POST /api/users/me`: deixa de trocar senha (passa para `/api/auth/change-password`). Mudar o e-mail passa a exigir `currentPassword` correto.
- `ProfileForm`: seção Senha com "Senha atual", "Nova senha", "Confirmar", chamando `change-password`. Se o e-mail foi alterado, "Senha atual" aparece e é obrigatória.

### 7. Login (S7)

- Limitador em memória (`src/lib/auth/login-rate-limit.ts`):
  - por e-mail: 5 falhas em 15 min → bloqueia por 15 min;
  - por IP: 30 falhas em 15 min → bloqueia por 15 min;
  - login bem-sucedido zera o contador do e-mail;
  - mapa com tamanho máximo e limpeza das entradas vencidas.
  - *(revisão final)* a tentativa é contada na entrada, antes de conferir a senha, e um acerto a devolve: senão pedidos simultâneos passam todos enquanto o bcrypt roda. A senha atual pedida no Perfil (trocar e-mail ou senha) usa o mesmo limite, pela conta. Chaves cortadas em 254 (e-mail) e 64 (IP) caracteres.
- Resposta `429` com "Muitas tentativas. Tente novamente em N minutos." (o `LoginCard` mostra a mensagem do servidor).
- IP: primeiro valor de `x-forwarded-for`, senão `x-real-ip`, senão `"unknown"`. Premissa: o app fica atrás só do Traefik (Coolify hoje, EasyPanel depois), sem CDN na frente — nada no repositório indica Cloudflare. Se houver CDN, o limite por IP somaria as falhas de muita gente e precisa ser revisto.
- E-mail inexistente: rodar bcrypt contra um hash fictício fixo, para o tempo de resposta ser igual ao de senha errada.
- Remover o header `Server-Timing` da rota de login.

### 8. Fotos (S8)

- Presign de avatar e de branding: o corpo passa a exigir `size` (bytes). Recusar acima do limite que o cliente já anuncia (avatar: 2 MB, [AvatarUploader.tsx:64-65](../../../src/components/profile/AvatarUploader.tsx#L64-L65); branding: usar o limite do uploader de branding, ou 2 MB se não houver).
- Assinar o `PutObject` com `ContentLength = size`, para o storage recusar arquivo de tamanho diferente.
- `POST /api/users/me/avatar`: aceitar só a URL exatamente igual a `getPublicObjectUrl(base, bucket, key)` com `key` começando por `avatars/<id do próprio usuário>/`.
- `ensureBucketExists` ([s3.ts:59-131](../../../src/lib/storage/s3.ts#L59-L131)): aplicar policy e CORS **só quando o bucket acabou de ser criado**; memorizar em processo que o bucket existe (sem `HeadBucket` a cada presign). Na criação, CORS `AllowedOrigins` = origem de `APP_URL` quando definida, senão `*`. Atualizar a nota correspondente em [DEPLOY_EASYPANEL.md §5](../../DEPLOY_EASYPANEL.md).
- `AvatarUploader` (e o uploader de branding) enviam `size` no presign.

### 9. Pedido de saída (S9)

- Aprovar/recusar ([removal-requests.ts:158-221](../../../src/lib/domain/removal-requests.ts#L158-L221)): dentro de uma transação, `updateMany({ where: { id, status: "pending" } })`; se nenhuma linha mudou → `not_pending`. Aprovar remove o vínculo **na mesma transação, depois** dessa atualização. Notificação só depois da transação efetivada.
- Criar pedido: dentro de transação com `pg_advisory_xact_lock` sobre (usuário, ranking) e checagem de pendente existente. Sem índice novo (evita SQL manual).

### 10. Dados de teste no Perfil (D1)

- [perfil/page.tsx:108-117](../../../src/app/(app)/perfil/page.tsx#L108-L117): remover os valores fictícios ("Rodolfo Lelis", "Rodo", "rodolfo@tcc.com.br", "(11) 99999-0000", "12/07/1994"). Exibição mostra "Não informado"; o formulário inicia com os campos vazios. Data de nascimento formatada em UTC (é data sem hora, evita mostrar o dia anterior).

## Verificação

- **Testes unitários** (`npm test`, `node:test` via `tsx`), para funções puras: gerador de senha provisória; limitador de tentativas; validação da URL do avatar; a decisão da sessão (dado JWT + registro do banco → sessão, `null` ou pendente).
- **Fluxos de ponta a ponta** num Postgres descartável (`docker run postgres:16`), com `DATABASE_URL`/`DIRECT_URL` sobrescritos na linha de comando, `prisma db push` e o `seed`. **Nunca** com o `.env` de produção. Checklist:
  1. criar jogador sem senha → diálogo mostra a provisória → login → `/criar-senha` → não sai de lá sem trocar → dashboard;
  2. tentar reusar a provisória como nova senha → recusado;
  3. admin rebaixa um admin para jogador → na ação seguinte ele perde o acesso admin;
  4. admin define senha de um jogador logado → o jogador é deslogado e, ao entrar, cai em `/criar-senha`;
  5. admin tenta trocar a própria senha ou o próprio e-mail pela tela de admin → recusado, com indicação do Perfil; pelo Perfil, com a senha atual, funciona e ele não é forçado a trocar;
  6. 6 senhas erradas no mesmo e-mail → 429; senha certa depois do bloqueio continua bloqueada até expirar;
  7. Perfil: trocar senha sem a atual → recusado; trocar e-mail sem a atual → recusado;
  8. colaborador tenta editar jogador de outro ranking (inclusive mandando `membership`) → 403;
  9. jogador lista desafios → só vê o telefone do próprio adversário;
  10. upload de avatar > 2 MB → recusado; salvar URL de avatar de outro usuário → recusado;
  11. aprovar e recusar o mesmo pedido em paralelo → só um efetiva;
  12. Perfil de jogador sem apelido/telefone → campos vazios, salvar não grava valores fictícios;
  13. sessões existentes antes do deploy continuam válidas;
  14. login com `player123` (conta existente ou não) → recusado com a mensagem da senha padrão; ninguém consegue definir `player123` como senha;
  15. diálogo de senha provisória de jogador com telefone `(11) 99999-0000` → sem botão de WhatsApp, com aviso.
- `npx tsc --noEmit` e `npx eslint src` limpos.

## Implantação

1. **Com autorização explícita do usuário**, rodar em produção um script **somente leitura** (`scripts/audit-passwords.ts`) que conta e lista (id, nome, papel — nunca senha, hash, e-mail ou telefone) as contas com: hash não-bcrypt; hash que confere com `player123` (essas pessoas não conseguirão entrar depois do deploy até pedir reset ou senha provisória — avisar o admin antes); `must_reset_password = true`; telefone `(11) 99999-0000`; apelido "Rodo" (valores de teste gravados pelo Perfil — item 10; atenção: "Rodo" pode ser apelido real de alguém).
2. Decidir com o usuário o que fazer com o resultado (ex.: limpar a marcação de quem só pediu "esqueci a senha" e nunca concluiu; apagar telefone/apelido de teste). Qualquer escrita é um segundo passo, com nova autorização.
3. Contas criadas antes com senha digitada pelo admin ficam com `must_reset_password = false` e não há como identificá-las sem mudar o schema: aceito — essa senha só o admin conhecia, ao contrário de `player123`, que era pública na tela.
4. Deploy. Ninguém é deslogado; quem estiver com `must_reset_password = true` cai em `/criar-senha` no próximo acesso.

## Revisão do construtor (02/12/2026)

Um revisor leu este desenho como quem vai construir. Resultado:

| Pergunta | Tratamento |
|---|---|
| Contas com `player123`: marcar troca obrigatória não fecha a brecha (`/criar-senha` não pede a senha atual) | Recomendação acima ("Senha `player123` desativada") — **aguardando o usuário** |
| O Perfil já gravou "Rodo" e "(11) 99999-0000" em contas reais | Auditoria passa a contar; limpeza é escrita com autorização à parte; WhatsApp do diálogo bloqueado para esse telefone |
| Admin trocando a própria senha/e-mail na tela de admin sem senha atual | Recusado ali; usa o Perfil (item 3) |
| `x-forwarded-for` atrás de CDN somaria falhas de todos | Premissa registrada no item 7: só Traefik, sem CDN |

## Deixado para quem constrói

- Nomes de arquivos e funções internas; textos exatos (seguir o estilo do arquivo vizinho — o código mistura mensagens com e sem acento); layout da `/criar-senha` e do diálogo de senha provisória (usar os componentes existentes: `Card`, `Dialog`, `Button`, `Input`).
- Organização dos commits.
- Se algum detalhe do código contradisser este desenho de um jeito que mude o comportamento descrito, parar e perguntar.
