# Histórico do jogador (itens 2.1, 2.2 e 2.4 do prompt de ajustes)

Aprovado pelo usuário em 03/12/2026 ("pode seguir com a A" e "pode seguir").
Faz parte do bloco 2 do prompt "AJUSTES NO APP DE RANKING TCC". O 2.3
(ranking de meses anteriores) e o bloco 3 (Dashboard) têm desenhos próprios.

## Por que

O usuário pediu a revisão porque a parte dos jogadores está "incompleta, com
falta de informações". Hoje o jogador vê no máximo os últimos 3 meses de
histórico, em duas telas que são cópias uma da outra e já mostram coisas
diferentes (Perfil e olhinho do Ranking). O "Por que mudou?" não diz o limite
de queda, usa apelido (há "Marquinho" e "Marquinhos") e não aponta a regra.

## Objetivos

1. Nova tela **Meu histórico** (`/historico`) com todo o histórico do jogador,
   um ano por vez.
2. O **olhinho** do Ranking abre a mesma tela para o jogador escolhido, com o
   **confronto direto** entre quem está olhando e esse jogador.
3. O **"Por que mudou?"** passa a dizer o limite de queda, por que caiu menos
   que o limite, quem passou à frente, com nome e sobrenome e link para o item
   do regulamento.
4. O Perfil perde os blocos de histórico e ganha o botão "Ver meu histórico".

## Fora do escopo

- Ranking de meses anteriores (2.3) e Dashboard (bloco 3).
- Mudar o cálculo do ranking ou qualquer dado gravado. Nenhuma tabela ou coluna
  nova: a tela só lê o que já existe.
- O "Como foi calculado" do admin continua como está (com apelido).

## O que não pode acontecer

- O histórico mostrar posição, vitória ou derrota diferente do que o cálculo e
  as telas atuais mostram para o mesmo mês.
- Um jogador ver o histórico de categoria em que ele não pode ver o ranking
  (regra atual do `only_for_enrolled_players`).
- O olhinho ficar lento: carrega um ano por vez.

## Regras gerais (do prompt)

- Português com acentos; datas "04/11/2026 às 08:07" (ano só quando não for o
  atual); singular e plural certos ("1 jogo", "1 vitória").
- Funciona no modo claro, no escuro e no celular.
- O mês de um jogo é o mês em que está agendado (`scheduled_for`, horário de
  Brasília), como no cálculo (`challengesInPeriod`, `appMonthOf`).

## Como fazer (abordagens)

- **Escolhida:** uma tela de histórico só (um componente), alimentada por uma
  rota que devolve **um ano** de um jogador numa categoria. Usada em
  `/historico` e no olhinho. As cópias de hoje (tipos e telas em
  `ProfileHistoryTabs.tsx` e no olhinho de `RankingList.tsx`) saem.
- Descartada: manter as duas cópias e só aumentar o limite de meses. As cópias
  já divergem e continuariam divergindo.
- Descartada: carregar todos os anos de uma vez. Quem joga desde 2025 tem mais
  de 15 meses; o olhinho ficaria lento.

## Onde fica (decisão do usuário: opção A)

- O menu de baixo **não muda**.
- O Perfil troca os blocos "Regra de ponto azul", "Regra de W.O." e
  "Histórico de confrontos" por um botão **"Ver meu histórico"**.
- O Dashboard terá o link "Ver histórico completo" (entra com o bloco 3).

## A tela

```
Meu histórico                         [ 2026 ▾ ]
[Masculino Geral] [Master 45+]        (abas só se tem histórico em mais de uma)
Posição atual 18º · Ponto azul: não · W.O.: 0/2 seguidos · 0/3 no ano (vale a partir de 2027)

Resumo de 2026
 12 jogos · 7 vitórias · 4 derrotas · 1 W.O. · 0 desistências
 Melhor posição 15º (out) · Pior 24º (mar)

Posição mês a mês          (1º no topo)
 [gráfico de linha, um ponto por mês com posição de fim]

Novembro/2026        19º → 18º   ▲1    [Ponto azul]
 Desafiado por João Lima (21º) · 6/4 · Vitória
 ▸ Por que mudou?
Outubro/2026         17º → 19º   ▼2
 Desafiou Pedro Souza (14º) · 4/6 · Derrota
 ▸ Por que mudou?
Janeiro/2026         Recesso
```

No olhinho de outro jogador, o título é o nome dele e, no topo, vem:

```
Confronto direto: você 2 × 1 Pedro Souza
 • out/2026 · você desafiou · 4/6 · Derrota
 • jun/2026 · ele desafiou · 6/3 · Vitória
```

### Cabeçalho

- **Mês atual** (decisão minha, depois da revisão): o mês em andamento fica num
  cartão próprio, acima do seletor de ano, sempre visível. Assim, em dez/2026,
  com a rodada de fev/2027 aberta, o jogador vê fev/2027 sem trocar de ano.
- Seletor de ano: os anos em que o jogador tem mês fechado na categoria.
  Padrão: o ano do último mês com posição final.
- Abas por categoria só no **próprio** histórico, quando o jogador tem
  histórico (posição gravada ou jogo) em mais de uma categoria. Hoje são 10
  jogadores, todos que mudaram de categoria; ninguém está em duas ao mesmo
  tempo. Aba padrão: a categoria atual. O olhinho mostra só a categoria do
  ranking em que foi clicado (decisão minha).
- Linha de situação (posição atual, ponto azul, W.O. seguidos e no ano): **só
  no próprio histórico**, como hoje. Usa os mesmos dados que o Perfil já usa
  (`getPlayerWalkoverPenaltyHistory`, ponto azul atual). A regra dos 3 no ano
  vale a partir de 2027: até lá, mostrar "(vale a partir de 2027)".

### Meses do ano

- Vão do primeiro ao último mês em que o jogador aparece na categoria (posição
  gravada ou jogo), cortados pelo ano escolhido. Na categoria atual, o último é
  o mês da rodada aberta. Na categoria de onde saiu, a lista para no último mês
  em que ele aparece (decisão minha). Do mais novo para o mais velho.
- **Recesso:** mês sem rodada da categoria (rodada com `ranking_id` da
  categoria ou global). Ex.: dez/2025, jan/2026, dez/2026, jan/2027. Mostra só
  "Recesso".
- **Em andamento:** o mês da rodada aberta atual (a mais recente,
  `openRoundQuery`) enquanto **não tem foto de fim**. Mostra a posição de
  início e os jogos, sem posição final nem "Por que mudou?". Depois do Salvar
  (foto de fim gravada, rodada ainda aberta) o mês já mostra a posição final e
  o "Por que mudou?", como as telas atuais, com o aviso "aguardando o
  fechamento" (decisão minha).
- **Posição final:** a foto de fim (`snapshot_type = "end"`). Mês sem foto de
  fim que não está em andamento (set a nov/2025, e jan/2026 no Feminino A): usar
  a foto de início do próximo mês que tiver, com o aviso "estimada", e **sem**
  "Por que mudou?".
- Mês em que a categoria teve rodada mas o jogador não tem posição: "Fora do
  ranking neste mês".
- Cada jogo do mês numa linha: papel (desafiou / desafiado por), adversário
  com nome e sobrenome e a posição dele no início do mês, placar ou "W.O." ou
  "Desistência", resultado (Vitória, Derrota, W.O. duplo, Pendente).
  Cancelados não aparecem.
- Selo "Ponto azul" quando o jogador foi ponto azul no mês
  (`blue_point_history`, como hoje).

### Resumo do ano e gráfico

- Contam só os jogos concluídos dos meses do ano escolhido, na categoria.
- Vitória e derrota: pelo vencedor resolvido como nas telas atuais
  (`resolveChallengeWinner`, que usa o placar ou o W.O. quando o campo vencedor
  está vazio, como nos jogos de 2025). W.O. recebido conta como vitória; W.O.
  dado, como derrota; W.O. duplo não conta como vitória nem derrota.
- "W.O.": vezes que o jogador não compareceu (inclui W.O. duplo).
- "Desistências": vezes que o jogador desistiu.
- Melhor e pior posição: entre as posições finais dos meses do ano (incluindo
  as estimadas), com o mês.
- Gráfico de linha feito à mão (o app não tem biblioteca de gráfico): um ponto
  por mês com posição final, 1º no topo, recesso sem ponto. Precisa ser legível
  no celular e nos dois modos.

### Confronto direto (só no olhinho de outro jogador)

- Jogos concluídos entre quem está olhando e o jogador, **em qualquer categoria
  e qualquer ano**, do mais novo para o mais velho. Contagem do ponto de vista
  de quem olha ("você 2 × 1 Pedro Souza").
- Sem jogos: "Vocês ainda não se enfrentaram."
- Não aparece para quem olha sem ser jogador (admin sem categoria).

### "Por que mudou?"

Mantém a base do item 4 (`explainPositionChange`, que só lê as fotos de início
e fim e os jogos; spec `2026-12-03-explicacao-posicao-design.md`). Muda o texto:

- **Nome e sobrenome** de todos os citados (não o apelido).
- Sem "você": a mesma explicação aparece no olhinho de outros jogadores.
- Desafiante que perdeu:
  "Desafiou Marcos Silva (7º), 3 posições acima, e perdeu: podia cair até o
  13º (limite de queda)." Distância e limite contados no ranking de início
  (regulamento 7, 7.4). No W.O. duplo, o limite é início + 1.
- Se caiu menos que o limite: "Caiu menos que o limite porque ficaram atrás:"
  seguido de quem estava à frente no início e terminou atrás, com o motivo.
- "Passaram à frente:" quem estava atrás no início e terminou à frente, com o
  motivo.
- Um link "Regra 7.x" por caso, para o item da página `/regulamento`:
  - desafiante venceu: 7.1;
  - desafiante perdeu: 7.4, e 7.3 quando caiu menos que o limite;
  - desafiado perdeu: 7.7;
  - penalidade de W.O.: 7.8;
  - mudança sem jogo (licença): 7.9.
- Os itens do regulamento já têm âncoras na página (`id` das seções e dos
  blocos em `RegulamentoView.tsx`); usar as que existem.
- Desistência aparece no texto do jogo ("desistiu").
- Exceções do regulamento, quando as posições gravadas mostram (decisão
  minha):
  - terminou 1 abaixo do limite porque outro que perdeu tinha ranking melhor:
    "Terminou 1 abaixo do limite: outro jogador que perdeu tinha ranking
    melhor." Regra 7.4;
  - perdeu e terminou acima do início: "Subiu junto com a fila: quem caiu
    para trás tinha ranking pior e quem venceu não podia passá-lo." Regra 7.6.
- **Meses fechados com a regra antiga** (decisão do usuário, opção A, 03/12):
  até **outubro/2026** a explicação mostra só os fatos (os jogos do mês, quem
  passou à frente e quem caiu para trás, com nome, sobrenome e posição de
  início), com o aviso "Mês calculado pela regra anterior". Nada de limite de
  queda, penalidade de W.O. nem link de regra nesses meses: o gravado nem
  sempre segue a regra atual (mar/2026: 3 penalidades nunca aplicadas;
  out/2026: penalidade em dobro do Lucas Fernandes; quedas além do limite).
  A partir de **novembro/2026** (recalculado com a regra atual) vale o texto
  completo acima. Guardar o mês de corte numa constante com esse comentário.
- Âncoras do regulamento: `item-7-1` … `item-7-9`.
- O "Ver por quê" do Dashboard usa a mesma rota com `?month=`; tem que
  continuar funcionando.

### Quem pode ver

- **Meu histórico:** o próprio jogador, em qualquer categoria em que tenha
  histórico, mesmo que não esteja mais nela (os 10 que mudaram de categoria) e
  mesmo que ela seja só para inscritos: é o histórico dele (decisão minha).
  Hoje a rota exige vínculo atual; para o próprio histórico, basta ter posição
  gravada ou jogo na categoria.
- **Olhinho:** como hoje (jogador listado no ranking; respeita
  `only_for_enrolled_players`).
- Admin e colaborador continuam vendo o olhinho de qualquer jogador.

## Deixado para quem constrói

- Nome da rota nova ou extensão da rota atual
  (`/api/rankings/[id]/players/[userId]/history`), desde que devolva um ano
  e a lista de anos e categorias disponíveis.
- Divisão em componentes, desde que a tela seja uma só para os dois usos.
- Layout fino do gráfico e das linhas, seguindo o visual atual dos cartões.
- Testes: as regras de meses (recesso, em andamento, estimada), o resumo do
  ano, o confronto direto e os textos novos do "Por que mudou?" precisam de
  teste automático, sem banco, como os de `position-change.test.ts`.
