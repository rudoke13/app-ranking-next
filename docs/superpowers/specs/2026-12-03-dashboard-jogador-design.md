# Dashboard do jogador (bloco 3 do prompt de ajustes)

Aprovado pelo usuário em 03/12/2026 ("pode seguir", depois do desenho de antes
e depois mostrado na conversa). Depende do histórico do jogador (spec
`2026-12-03-historico-jogador-design.md`), que fornece os meses, as posições
finais e as contas de vitórias e derrotas.

## Por que

O Dashboard de hoje mistura números do clube, listas antigas e o fluxo velho de
aceite ("Confirmado"), e não diz ao jogador o que ele tem que fazer. O usuário
quer que a tela comece pela ação do momento e mostre a situação do jogador.

## Objetivos, de cima para baixo (ordem do prompt)

1. **O que fazer agora** (3.1): muda conforme o momento da rodada.
2. **Minha posição** (3.2): posição atual, variação do último mês, mini-gráfico
   dos últimos 6 meses e "Ver por quê".
3. **Minhas estatísticas** (3.3).
4. **Sugestões de desafio** (3.4).
5. **Situação** em uma linha (3.5).
6. **Últimos 3 resultados** (3.6), com link para o histórico.

```
┌ O que fazer agora ─────────────────────────────────────┐
│ Desafio marcado com Pedro Souza (14º)                     │
│ Jogo: 05/02 às 18:00 · prazo dos jogos: 28/02             │
│ [WhatsApp]  [Lançar resultado]                            │
└──────────────────────────────────────────────────────────┘
┌ Minha posição ─────────────────────────────────────────┐
│ 18º   ▲1 em novembro          ╲_╱‾╲_  (últimos 6 meses)  │
│ Ver por quê                                               │
└──────────────────────────────────────────────────────────┘
┌ Minhas estatísticas ───────────────────────────────────┐
│ 2026: 7 vitórias, 4 derrotas (64%) · Total: 15V 10D (60%) │
│ Como desafiante 4V 3D · Como desafiado 3V 1D              │
│ W.O.: deu 1, recebeu 2 · Desistências: 0                  │
│ Sequência: 2 vitórias seguidas · Ver histórico completo → │
└──────────────────────────────────────────────────────────┘
┌ Sugestões de desafio ──────────────────────────────────┐
│ Você pode desafiar 8 jogadores. É sugestão, não previsão. │
│ ★ 12º Carlos Souza · 6 acima                               │
│   Você venceu os 2 últimos confrontos                      │
│   Confronto 2V 0D · Últimos dele: D V D                    │
│   Se perder, você cai até 24º                [Desafiar]    │
│ ★ 15º João Lima · 3 acima · Perdeu os últimos 3 jogos      │
│   10º Marcos Silva · 8 acima · Confronto 0V 1D · V V D     │
└──────────────────────────────────────────────────────────┘
Situação: Ponto azul: não · W.O.: 0/2 seguidos · 0/3 no ano (vale a partir de 2027)
┌ Últimos resultados ────────────────────────────────────┐
│ nov · Vitória 6/4 contra João Lima                        │
│ out · Derrota 4/6 contra Pedro Souza                      │
│ set · Vitória por W.O. contra Ana Costa                   │
│ Ver histórico completo →                                  │
└──────────────────────────────────────────────────────────┘
```

## Fora do escopo

- O Dashboard do admin sem categoria: continua com o quadro "Categorias" (1.1).
- Mudar regra de desafio, cálculo ou dados gravados. Nenhuma tabela nova.

## O que não pode acontecer

- Sugerir alguém que o botão Desafiar recusaria.
- Mostrar número diferente do histórico para a mesma conta (vitórias, derrotas,
  posição de fim).
- Perder o que o jogador faz hoje pelo Dashboard: lançar resultado (com W.O. e
  desistência), abrir o WhatsApp do adversário, ver a explicação do último mês.

## Regras gerais

As do prompt: acentos, datas "04/11/2026 às 08:07" (ano só quando não for o
atual), singular e plural, claro, escuro e celular. Mês de um jogo = mês do
agendamento no horário de Brasília. "A combinar" quando o jogo não tem data
(item 1.3, `scheduledDateLabel`).

## Como fazer (abordagens)

- **Escolhida:** a rota do Dashboard (`/api/dashboard`) devolve os dados já
  prontos para cada cartão, calculados por funções puras testáveis (estado do
  "O que fazer agora", estatísticas, sequência, sugestões). Reaproveita as
  funções do histórico para meses, posições finais e vitórias/derrotas.
- Descartada: o Dashboard chamar a rota do histórico e calcular na tela. Puxa
  um ano inteiro de dados só para 6 pontos de gráfico e 3 resultados.
- **Regra de quem pode ser desafiado:** hoje está escrita duas vezes, na tela
  do Ranking (`RankingList.tsx`, `activePlayerViews`) e no servidor
  (`POST /api/challenges`). Passa a ser uma função pura compartilhada, usada
  pelo Ranking e pelas sugestões. O servidor continua sendo quem decide no
  momento de criar o desafio, e a rota `POST /api/challenges` **não muda**
  (decisão minha depois da revisão: fazê-la usar a função seria mudar a regra
  de desafio). A função copia a regra da tela do Ranking, que é mais restrita
  que o servidor (o servidor não olha licença nem exige alvo acima), então
  nunca sugere alguém que o servidor recusaria. Testes da função cobrem:
  alcance, acesso, ponto azul na janela azul, licença, já tem jogo na rodada,
  mês salvo.

## Cartões

### 1. O que fazer agora

Um estado só, o primeiro que valer, nesta ordem:

| Momento | Texto e ações |
|---|---|
| Em licença | "Você está em licença neste ranking." |
| Mês salvo | "Ranking de <mês> salvo. Aguardando o fechamento." |
| Desafio da rodada com resultado | "<Vitória/Derrota> <placar> contra <nome>. O ranking do mês sai depois do prazo dos jogos (<data>)." |
| Desafio da rodada sem resultado (desafiante ou desafiado) | Adversário com posição, data do jogo ou "A combinar", prazo dos jogos, botões WhatsApp e "Lançar resultado" (o formulário de hoje, com W.O. e desistência). |
| Antes da rodada abrir (ou recesso) | "Rodada de <mês> abre em <data>. Ponto azul até <data>; desafios livres a partir de <data> às <hora>." Sem rodada aberta, vale o que `resolveChallengeWindows` devolve (as janelas automáticas do mês), como no Ranking; "Nenhuma rodada aberta no momento." só quando nenhuma janela abre (decisão minha). |
| Janela do ponto azul, jogador é ponto azul | "Você é ponto azul: pode desafiar até <data> às <hora>." + "Ver sugestões". |
| Janela do ponto azul, jogador não é | "Janela do ponto azul até <data>. Desafios livres a partir de <data> às <hora>." |
| Desafios livres abertos, sem jogo | "Você pode desafiar N jogadores até <data> às <hora>." + "Ver sugestões". |
| Desafios fechados, sem jogo | "Você não tem jogo nesta rodada." |

- N = quantidade de jogadores que a regra compartilhada permite desafiar agora.
- "Ver sugestões" rola até o cartão de sugestões.
- Datas da rodada: as mesmas que o Dashboard já usa
  (`resolveChallengeWindows`, rodada aberta da categoria).

### 2. Minha posição

- Posição atual (`ranking_memberships.position`), variação do último mês
  salvo ("▲1 em novembro", como o `lastMonthChange` de hoje), "Atualizado em"
  (já existe) e "Ver por quê" (o mesmo de hoje, com o texto novo do
  histórico).
- Mini-gráfico: as posições finais dos últimos 6 meses com posição final
  (pula recesso), mesma regra e mesmo desenho do gráfico do histórico, menor.
  Menos de 2 meses: sem gráfico.

### 3. Minhas estatísticas

- Vitórias e derrotas no **ano de hoje** e no **total**, com percentual
  (vitórias ÷ (vitórias + derrotas), arredondado, sem casas). Sem jogos: "—".
- Separado por papel: como desafiante e como desafiado.
- W.O.: deu (não compareceu, inclui W.O. duplo) e recebeu (o adversário não
  compareceu). Desistências: vezes que o jogador desistiu. W.O., desistências
  e a divisão por papel contam **o ano de hoje**, como o resumo do histórico
  (decisão minha).
- Sequência atual: resultados iguais seguidos a partir do mais recente
  ("2 vitórias seguidas", "1 derrota"). W.O. duplo interrompe e não conta.
- Contas iguais às do histórico: jogos concluídos, vencedor por
  `resolveChallengeWinner`, W.O. recebido = vitória, W.O. dado = derrota, W.O.
  duplo fora de vitória e derrota. Categoria: a atual do jogador.
- Link "Ver histórico completo" → `/historico`.

### 4. Sugestões de desafio

- Aparece **só quando o jogador pode desafiar agora** (janela dele aberta, sem
  jogo na rodada, não está em licença, mês não salvo).
- Lista **todos** que a regra compartilhada permite desafiar agora. Primeiro as
  até 3 marcadas "Sugestão", depois os outros por posição.
- Para cada um: posição e distância ("6 acima"), confronto direto comigo
  ("2V 0D", ou "nenhum"; em qualquer categoria, como no histórico), os
  últimos 3 resultados dele (V/D, do mais novo para o mais velho, qualquer
  adversário, na categoria) e o risco: "Se perder, você cai até <posição atual
  + distância>º". Desafio de acesso: "Se perder, você vai para o último lugar"
  (regulamento 7.1). Botão "Desafiar" que usa o mesmo fluxo do Ranking.
- Escolha das "Sugestão", na ordem:
  1. confronto direto a favor (mais vitórias que derrotas contra ele). Motivo:
     "Você venceu os N últimos confrontos" quando venceu todos os últimos N
     (N ≥ 2), senão "Você venceu X de Y confrontos";
  2. adversário em má fase: perdeu pelo menos 2 dos últimos 3 jogos. Motivo:
     "Perdeu os últimos N jogos" (seguidos) ou "Perdeu 2 dos últimos 3 jogos";
  3. maior ganho de posições, só entre quem tem confronto empatado ou nenhum.
     Motivo: "Maior ganho de posições com retrospecto equilibrado".
  Dentro de cada critério, desempate pelo maior ganho de posições. Um jogador
  só recebe um motivo (o do primeiro critério em que entrou).
- Texto fixo no topo: "Você pode desafiar N jogadores. É sugestão, não
  previsão."

### 5. Situação

Uma linha: "Ponto azul: sim/não · W.O.: X/2 seguidos · Y/3 no ano". Até
dez/2026, "(vale a partir de 2027)" depois do "no ano". Mesmos dados da linha
de situação do histórico.

### 6. Últimos resultados

Os 3 últimos jogos concluídos do jogador **na categoria atual**, como as
estatísticas (decisão minha) (mês, Vitória/Derrota/W.O. duplo,
placar ou "W.O."/"desistência", adversário com nome e sobrenome) e o link "Ver
histórico completo".

## Sai do Dashboard do jogador

- "Bem-vindo de volta".
- O cartão "Rodada do mês" com os números do clube ("Jogadores ativos",
  "Desafios do mês"). As datas da rodada vão para o "O que fazer agora".
- "Jogadores em licença": o Ranking já lista quem está em licença com o selo
  (conferir que continua aparecendo para o jogador).
- "Histórico de desafios recebidos" e o selo "Confirmado".
- A lista "Meus desafios" com os 10 últimos: o desafio da rodada fica no "O que
  fazer agora"; os antigos, no histórico.
- "Resultados recentes" com 9: vira "Últimos resultados" com 3.

## Deixado para quem constrói

- Nomes e divisão das funções e componentes.
- Como a tela rola até as sugestões.
- Layout fino, seguindo o visual atual dos cartões.
- Testes sem banco para: a escolha do estado do "O que fazer agora", as
  estatísticas e a sequência, a regra compartilhada de quem pode ser
  desafiado, e a escolha e os motivos das sugestões.
