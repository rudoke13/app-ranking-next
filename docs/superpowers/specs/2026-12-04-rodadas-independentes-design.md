# Rodadas independentes — desenho

Pedido do usuário em 04/12/2026, depois de achar que um desafio marcado em
dezembro para a rodada de fevereiro (aberta desde dezembro) cai num mês sem
rodada. Decisões dele, nas palavras dele:

- "tratar cada rodada independente... abrir e fechar rodada sem abrir uma
  próxima como é hj";
- "a rodada não necessariamente precisa ser dentro do mês certinho... Eu posso
  abrir uma rodada no dia 28/01 a 28/02 e é a rodada de fevereiro";
- "pode criar tbem uma programação para abrir as rodadas automaticamente";
- se chega a data de abrir e a rodada anterior não foi fechada: "Tem q ser a A"
  (não abre e avisa o admin); "caso queira estender a rodada para mais alguns
  dias faz mais sentido";
- caminho de construção: ligar cada jogo à rodada ("Pode");
- "tratar a rodada como Primeira rodada de 2027 e referenciar ela ao mês
  independente da data de início e fim... Se o admin quiser programar as 10
  rodadas do ano ele pode, e se precisar ajustar as datas, vai precisar ajustar
  das rodadas q vem depois daquela q foi ajustada" — com a proposta de número
  automático, "Programar o ano", empurrar as seguintes e rodada atrasada
  ("Pode seguir").
## Por quê

Hoje o jogo pertence ao **mês da data agendada** (`scheduled_for`, regra de
02/12/2026, `src/lib/domain/challenge-month.ts`), e a rodada é o mês do
calendário. Isso obriga a rodada a caber no mês e deixa buracos: um desafio
marcado fora do mês da rodada cai num mês sem rodada e some do cálculo (já
aconteceu: #776 e #660). O clube quer rodadas com período livre e sem esse
tipo de erro.

## Objetivos

1. Cada rodada tem número no ano e mês ("1ª rodada de 2027 · fevereiro"),
   data de abrir, janelas (ponto azul, livres) e data de encerrar; o período pode
   atravessar meses.
2. Todo jogo pertence a uma rodada, gravada nele (`challenges.round_id`). Tudo
   que hoje pergunta "de que mês é este jogo" passa a perguntar "de que rodada".
3. Fechar uma rodada não abre outra.
4. O admin programa rodadas futuras (uma ou o ano todo); o app abre cada uma
   sozinho na data; ao ajustar datas, o app oferece empurrar as seguintes.
5. Sem rodada aberta, ninguém desafia, e as telas dizem quando abre a próxima.

## Fora do objetivo / o que não pode acontecer

- Nenhuma posição já gravada (fotos de fim de todos os meses passados, nas 4
  categorias) pode mudar. O histórico e o "Por que mudou?" dos meses passados
  ficam iguais.
- Sem mudança de estrutura no banco (tabelas, colunas, enums). Tudo cabe no que
  existe: `rounds_status.draft` (nunca usado) vira "programada";
  `rounds.round_opens_at` e `rounds.matches_deadline` são abertura e
  encerramento; `challenges.round_id` (com índice) liga o jogo.
- Não muda: as regras de queda/subida, o W.O. (2 em rodadas seguidas, 3 no
  ano), o ponto azul, o acesso (6 meses no calendário), Atualizar → Salvar →
  Restaurar, os prazos de 5 min.
- Notificação a jogadores quando a rodada abre: fora (pode vir depois).

## Regras (aprovadas)

R1. Cada categoria tem no máximo **uma rodada aberta** por vez.

R2. O jogo pertence à **rodada que estava aberta na categoria quando o desafio
foi criado** (`round_id`), para sempre. Remarcar não muda a rodada.

R3. A data do jogo fica **dentro do período da rodada** (abertura até
encerramento). O jogador remarca só dentro dele; o admin pode pôr qualquer data
(corrige o que precisar), mas a rodada do jogo não muda com a data.

R4. Estados da rodada: **programada** (`draft`) → **aberta** (`open`) →
**fechada** (`closed`).

R5. **Abrir:** na data de abrir, a rodada programada abre sozinha — se a
categoria não tiver outra aberta. Se tiver, ela **espera** e o admin é avisado;
quando o admin fechar a anterior, ela abre na hora (se a data já passou), **desde
que nenhuma janela dela tenha começado** (início do ponto azul ainda no futuro).
Se já começou, ela fica **atrasada**: não abre sozinha; o admin vê o aviso e o
app sugere empurrar as datas dela (e das seguintes, R12) pelo atraso; ele
confere, salva e abre. O admin pode também "Abrir agora", com a mesma condição
de não haver outra aberta; abrir antes da data mantém as datas programadas.

R6. **Estender:** o admin muda a data de encerrar da rodada aberta. Se passar da
data de abrir da próxima, a próxima espera (R5).

R7. **Fechar rodada** (antes "Fechar mês"): Atualizar → Salvar → Fechar rodada.
Fecha só a rodada; limpa o acesso de quem estava nela (R9 de hoje); em seguida
abre a próxima programada da categoria se a data dela já chegou (R5).

"Fechar todas as categorias" continua valendo para as mesmas categorias de hoje
(Masculino Geral, Feminino A, Master 45+; o Feminino B fecha à parte): fecha a
rodada aberta de cada uma, só se todas estiverem com rodada aberta do mesmo mês
e salva; senão não fecha nenhuma e diz qual falta. Depois abre a próxima de cada
uma (R5).

R8. O **mês da rodada** (`reference_month`) continua sendo a chave das fotos de
posição (`ranking_snapshots.round_month`), do ponto azul (`month_key`), dos
logs e de tudo que se mostra como "mês". Uma categoria não pode ter duas
rodadas com o mesmo mês (o app recusa ao programar).

R9. Sem rodada aberta na categoria: ninguém desafia (nem no fallback de
calendário que existe hoje); o Ranking, o Início e os Desafios mostram
"Próxima: Nª rodada de AAAA · <mês>, abre em <data> às <hora>" ou "Nenhuma
rodada programada".

R10. Os W.O. "3 no ano" contam pelo **ano do mês da rodada** (a rodada de
fevereiro/2027 conta em 2027, mesmo aberta em 28/01). "2 seguidos" já conta
por rodadas (mês sem rodada não quebra a sequência) — continua.

R11. **Nome:** "Nª rodada de AAAA · <mês>". O número sai sozinho: a ordem do mês
da rodada entre as rodadas da categoria naquele ano (rodadas gerais antigas que
a categoria usou contam). Vale também para as rodadas passadas (ex.: novembro
de 2026 vira a "Nª rodada de 2026 · novembro"). O admin não digita o número.

R12. **Ajustar datas:** quando o admin muda as datas de uma rodada aberta ou
programada, o app mostra as rodadas programadas seguintes da categoria e
oferece empurrar todas pelo mesmo número de dias, com as datas novas à vista;
ele aceita ou não antes de salvar. Rodada fechada não muda de data.

R13. **Programar o ano:** o admin escolhe a categoria (ou todas) e os meses
(ex.: fevereiro a novembro); o app monta uma rodada por mês com datas
sugeridas; ele confere, muda o que quiser e salva todas de uma vez. Também dá
para programar uma só. Sugestão de datas: as da rodada anterior empurradas um
mês (como o "Fechar mês" faz hoje); sem rodada anterior, a sugestão do
"Programar datas" de hoje (`scheduleFormDefaults`).

## Abordagens consideradas

1. **Ligar cada jogo à rodada (escolhida).** `round_id` gravado na criação;
   jogos antigos recebem `round_id` uma única vez pela regra de hoje. Uma regra
   só no app inteiro. Custo: muitos pontos do código e uma gravação única em
   produção.
2. Pela data do jogo dentro do período da rodada, sem ligar. Descartada: rodadas
   antigas podem não ter o período completo, e com rodada estendida a mesma data
   cai em duas rodadas.
3. Misto (novos por `round_id`, antigos pela data). Descartada: duas regras para
   sempre em ~20 pontos.

## Como fica

### Dados (sem mudar estrutura)

- `rounds`: `status` draft/open/closed; `round_opens_at` = abertura (passa a
  ser obrigatório para rodadas novas); `matches_deadline` = encerramento;
  janelas como hoje. Rodadas novas são sempre **por categoria**; "todas as
  categorias" cria uma por categoria ativa. As rodadas gerais antigas
  (`ranking_id` null) ficam só para o histórico.
- `challenges.round_id`: preenchido em todo desafio novo; os antigos pela
  migração (abaixo).

### Ponto central do código

Uma função de domínio (nova) resolve a rodada de um jogo e o filtro por rodada:

- `challengesOfRound(roundId)` / `challengesOfRounds(rankingId, meses)` no
  lugar de `challengesInPeriod` (≈20 chamadas, lista no apêndice);
- `roundMonthOf(challenge)` = `reference_month` da rodada do jogo, no lugar de
  `challengeReferenceDate` / `resolveChallengeMonthValue` / `appMonthOf(scheduled_for)`.

Os SQL crus que agrupam por `date_trunc(scheduled_for)` (e por `played_at`)
passam a usar `JOIN rounds ON rounds.id = challenges.round_id`.

Achado no mapa, que some com isto: `walkover-rules.ts:40-46`,
`blue-point-history` e `my-challenges.ts:12` pegam o mês da data em UTC; um
jogo das 21h à meia-noite do último dia conta no mês seguinte. A migração
precisa listar se algum jogo antigo muda de mês por isso (ver Conferência).

### Criar e remarcar desafio

- Jogador (`POST /api/challenges`): exige rodada aberta na categoria (R9); grava
  `round_id` dela; janelas como hoje; "um desafio por rodada" e "confronto não
  se repete" passam a filtrar por `round_id` (dentro da transação com as
  travas de hoje).
- Admin cria desafio: só na rodada aberta da categoria (nunca numa programada:
  a foto de início dela seria tirada antes do resultado da rodada anterior);
  data livre. Sem rodada aberta, nem o admin cria.
- Remarcar (`PATCH /api/challenges/[id]`): jogador só dentro do período da
  rodada do jogo (abertura..encerramento); admin livre; `round_id` nunca muda.
  A trava de "rodada salva" lê a rodada do jogo.
- Desafio "a combinar" (1.3): continua; pertence à rodada em que foi criado.

### Abertura automática

`openDueRounds(now)`: para cada categoria sem rodada aberta, a programada de
menor `round_opens_at` com `round_opens_at <= now` vira `open`, numa transação
com trava por categoria (a mesma técnica de advisory lock já usada na criação
de desafio) e update condicional (`status = 'draft'` e nenhuma aberta), para
duas chamadas ao mesmo tempo não abrirem duas.

Quem chama: (a) um timer de 1 min iniciado em `src/instrumentation.ts` (só no
runtime Node, nunca no build); (b) no começo das leituras que dependem da
rodada (Ranking, Início, Desafios, criar desafio), no máximo 1 vez a cada 30 s
por processo; (c) logo depois do Fechar rodada. Decisão minha: sem serviço
externo de agenda.

"Esperando" = programada com data de abrir já passada e categoria com outra
rodada aberta. "Atrasada" = esperando (ou acabada de liberar) com o início do
ponto azul já passado (R5). O admin vê o aviso (abaixo). Decisão minha: aviso
nas telas do admin, não no sino — o sino precisaria de um tipo novo de
notificação, que é mudança de estrutura no banco.

### Telas

As datas nos desenhos são exemplo.

Admin → Rodadas (hoje: "Nova rodada" + lista crua com status em inglês):

```
ANTES                              DEPOIS
Nova rodada                        ⚠ Masculino Geral: a 1ª rodada de 2027
 Título / Mês / Ranking              (fevereiro) devia abrir em 28/01 07:00,
 [Criar rodada]  (abre na hora)      mas a 10ª de 2026 ainda está aberta.
Rodadas registradas                  [Ir para o Ranking]
 Fev  março de 2027 - Geral teste  ⚠ Master 45+: a 1ª rodada de 2027 está
  open  2027-03                      atrasada (ponto azul era 01/02).
                                     [Ajustar datas e abrir]
                                   [Programar rodadas]
                                   Abertas
                                    Masculino Geral · 10ª de 2026 · novembro
                                    02/11 → 30/11   [Editar datas]
                                   Programadas
                                    Masculino Geral · 1ª de 2027 · fevereiro
                                    abre 28/01 07:00 → 28/02
                                    [Editar datas] [Abrir agora] [Excluir]
                                   Fechadas (últimas 12)
                                    Masculino Geral · 9ª de 2026 · outubro
                                    fechada em 01/11
```

Programar rodadas (R13):

```
Categoria [Masculino Geral ▾ | Todas]   Ano [2027 ▾]
Meses [ ]jan [x]fev [x]mar … [x]nov [ ]dez        [Montar]
1ª · fevereiro  abre 28/01 07:00 · azul 01/02 07:00–23:59 ·
                livres 02/02 07:00–27/02 23:59 · encerra 28/02 23:59  [editar]
2ª · março      abre 28/02 07:00 · …                                  [editar]
…
10ª · novembro  abre 28/10 07:00 · …                encerra 28/11      [editar]
[Salvar as 10 rodadas]
```

Validações: as de hoje (ordem das janelas) + janelas dentro do período + mês
único por categoria + `round_opens_at` obrigatório + uma rodada não pode abrir
antes da anterior da mesma categoria abrir.

Editar datas (R6 e R12; hoje "Programar datas", `/admin/config`):

```
1ª rodada de 2027 · fevereiro (programada)
Abre em [03/02 07:00]  (era 28/01)          … demais campos
Rodadas seguintes:
 [x] Empurrar também a 2ª até a 10ª em +6 dias
     2ª · março: abre 06/03 07:00 → encerra 03/04
     …
[Salvar]
```

Painel do admin no Ranking (hoje: "Mês referência", "Abrir rodada em",
"Fechar todas", Atualizar / Fechar mês / Restaurar):

```
ANTES                                  DEPOIS
Mês referência [fevereiro/2027 ▾]      Rodada [1ª de 2027 · fevereiro (aberta) ▾]
Abrir rodada em [março/2027 ▾]         Próxima: 2ª de 2027 · março, abre 28/02 07:00
[ ] Fechar todas as categorias         [ ] Fechar todas as categorias
[Atualizar] [Fechar mês] [Restaurar]   [Atualizar] [Fechar rodada] [Restaurar]
                                       (sem programada: "Nenhuma rodada
                                        programada · Programar")
```

Jogador sem rodada aberta (Ranking, Início, Desafios):

```
Ranking — Masculino Geral
┌ Sem rodada aberta ─────────────────────────────┐
│ Próxima: 1ª rodada de 2027 · fevereiro          │
│ abre em 28/01 às 07:00                          │
└─────────────────────────────────────────────────┘
#1 Pedro … (posições de hoje, sem botão Desafiar)
```

Onde hoje aparece só o mês da rodada (seletor "Mês" do Ranking, Início,
histórico, Desafios), passa a aparecer "1ª rodada de 2027 · fevereiro" (ou
curto, "1ª/2027 · fev", onde não couber). Desafios: o padrão continua a rodada
aberta das categorias dele; sem rodada aberta, a última rodada com jogo dele. O
filtro lista as rodadas; um jogo de 29/01 da 1ª rodada de 2027 (fevereiro)
aparece nela.

### Regulamento

`docs/REGULAMENTO-RANKING.md` e a página `/regulamento`: seção 2 ("A rodada (o
mês)") passa a dizer que a rodada tem período próprio e que o jogo pertence à
rodada em que foi criado (troca o item 2.2 e o 2.4); as rodadas são numeradas
no ano ("1ª rodada de 2027 · fevereiro") e o admin pode programar o ano;
"Fechar mês" vira "Fechar rodada" e não abre a próxima; W.O. "3 no mesmo ano" pelo mês da rodada.
Texto final mostrado ao usuário antes.

### Migração em produção (com backup e ok do usuário em cada passo)

1. **Ligar os jogos antigos:** para cada desafio, `round_id` = rodada da
   categoria com `reference_month` = mês de `scheduled_for` (Brasília); sem ela,
   a rodada geral desse mês. Assim cada jogo de rodada já salva fica onde conta
   hoje. Jogo cujo mês não tem rodada: se foi criado enquanto a categoria tinha
   uma rodada aberta e ainda não salva, vai para ela (R2; é o caso de um jogo
   criado em dezembro para fevereiro); senão fica vazio e entra numa lista para
   o usuário decidir (hoje esses jogos já não contam em mês nenhum; ex.: #776,
   #660). Roda de novo logo depois do deploy, para pegar os jogos criados no
   meio.
2. **Rodadas de fevereiro/2027** (abertas desde dezembro, 4 categorias): se não
   tiverem nenhum jogo, viram programadas, abrindo na `round_opens_at` delas
   (conferir o valor; se vazio ou estranho, perguntar a data ao usuário). A foto
   de início que elas já têm fica. Se alguma já tiver jogo, levar ao usuário
   antes. Do deploy até fevereiro abrir, ninguém desafia (o que o usuário quer:
   "dezembro e janeiro não mexemos pq não haverá jogos").
3. Categoria "Teste" (id 5) com rodada de março/2026 aberta: perguntar ao
   usuário.

### Conferência (antes de pedir o envio)

- Banco descartável (Docker): rodada de 28/01 a 28/02 — jogo de 29/01 conta em
  fevereiro; abertura automática; abertura bloqueada com janeiro aberto e
  liberada ao fechar; estender; sem rodada aberta ninguém desafia; Ranking,
  Início, Desafios e Admin nas duas cores, a 390px.
- Produção, só leitura, com o código novo e o `round_id` simulado em memória:
  o recálculo de todos os meses dá o mesmo resultado com o código de hoje e com
  o novo (os meses antes de novembro/2026 foram salvos por regras antigas e não
  batem com as fotos de qualquer jeito); novembro bate com as fotos nas 4
  categorias; contagem de W.O. por mês igual à de hoje, exceto os jogos das
  21h–24h do último dia (listar); histórico/"Por que mudou?" iguais.

## Decisões minhas (para o usuário conferir)

1. Rodadas novas sempre por categoria; "todas" cria uma por categoria.
2. Aviso de rodada atrasada nas telas do admin, não no sino (o sino exigiria
   mudar o banco).
3. Abertura automática feita pelo próprio app (timer + ao abrir telas).
4. Admin cria desafio só na rodada aberta; mudar a data não muda a rodada.
5. A foto de posições de início continua sendo tirada como hoje (no primeiro
   jogo da rodada ou no Salvar), pelo mês da rodada.
6. Sem aviso aos jogadores quando a rodada abre.
7. "Fechar todas as categorias": mesmas categorias de hoje, só com todas no
   mesmo mês e salvas, tudo ou nada.
8. "Abrir agora" antes da data: a rodada abre com as datas programadas; o
   período dela começa na abertura real.
9. Jogo criado em mês sem rodada, com a categoria tendo rodada aberta e não
   salva, vai para essa rodada (R2); jogos de rodadas salvas ficam onde contam
   hoje.

## Respondido pelo usuário depois do builder check

Rodada atrasada (pergunta do builder check): o usuário trocou a pergunta pelo
modelo de rodadas numeradas (R11), com programação do ano (R13) e ajuste que
empurra as seguintes (R12); a rodada cuja janela já começou não abre sozinha e
o admin ajusta as datas antes de abrir (R5). "Pode seguir", 04/12/2026.

## Deixado para quem constrói

Nomes de funções e arquivos, divisão em tarefas, como guardar o "atrasada"
(calculado na leitura, sem coluna), o intervalo exato do "no máximo 1 vez a
cada 30 s", e a forma do SQL dos `JOIN`.

## Apêndice — pontos que hoje decidem o mês pela data

Mapa completo levantado em 04/12/2026 (arquivo:linha no `main` 1c8edaa):
`challenge-month.ts` (helpers); `walkover-penalty.ts:73, 86-120, 180-197,
268-281`; `walkover-rules.ts:40-46`; `my-challenges.ts:12`;
`dashboard-round.ts:18`; `api/challenges/route.ts:233-237, 351-352, 518-546,
583-586, 829-848, 926-1120`; `api/challenges/[id]/route.ts:141-250, 342-348`;
`api/challenges/[id]/result/route.ts:101-105, 151`;
`api/challenges/months/route.ts:87-111`; `api/rankings/[id]/players/route.ts:
109-142, 514-580`; `.../players/[userId]/history/route.ts:104, 206-258, 354`;
`api/admin/users/[id]/challenge-lock/route.ts:41-125, 319-338`;
`api/admin/blue-point-history/route.ts:100-178`; `round-actions.ts:340-346,
715-745`; `blue-point.ts:205-262, 322-397`; `position-change-loader.ts:58-117`;
`dashboard-player-loader.ts:183-229, 297-397`;
`dashboard-categories-loader.ts:16-31`; `player-history-loader.ts:137-472`;
`DashboardCards.tsx:358-389, 646-651`; `DesafiosClient.tsx:252-535`.

Leitores da rodada aberta e o que fazem sem ela (precisam seguir R9):
`challenges.ts:72-203 resolveChallengeWindows` (hoje inventa uma janela do
mês do calendário), `players/route.ts:330-376`, `dashboard-player-loader:
122-191`, `dashboard-categories-loader:16`, `dashboard/route.ts:71` (só rodada
geral), `player-history-loader:277-291`, `round-actions.ts:256-277`
(`isOpenMonth` devolve verdadeiro para qualquer mês sem rodada aberta),
`months/route.ts:101-126`, `blue-point-history:100-123`, `admin/config`
GET/PATCH, `RankingList.tsx:1010`.

Criação/alteração de rodadas: `api/admin/rounds/route.ts:114-128` (cria aberta,
sem checar duplicata), `admin/config` PATCH `:346-379` (cria ou altera),
`round-actions.ts:126-231 rolloverRound` (fecha e abre/reabre a próxima).
Nada impede hoje duas rodadas da mesma categoria no mesmo mês.

Nenhuma rota ou loader tem teste; só as funções puras.
