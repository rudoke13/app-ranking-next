# Bloco 4 do prompt de ajustes (Desafios e Ranking) — desenho curto

Aprovado pelo usuário em 03/12/2026 ("Pode fazer os 3 sim"), depois de ver o
antes e depois no app de teste (Desafios em novembro e agosto/2026; Ranking
tocando no Fabio), no escuro, a 390px. Os itens 4.2 (corrida das 07:00) e 4.3
(acentos) já estavam feitos.

## Por quê

- 4.1: os cartões de resumo dos Desafios mostram o clube inteiro, e com nomes
  errados ("Vitórias" = vitórias do desafiante; "Derrotas" = vitórias do
  desafiado). O jogador quer ver os próprios números e os próprios jogos.
- 4.2: no Ranking, quem não pode ser desafiado não diz por quê.

## 4.1 Desafios

- Jogador: os 4 cartões mostram os números dele, no mês e na categoria do filtro:
  - "Meus jogos" (concluídos, "Seus jogos concluídos");
  - "Pendentes" (marcados, "Seus desafios marcados");
  - "Vitórias" e "Derrotas" ("Seus resultados").
  Vitória e derrota contam como no Meu histórico: o W.O. duplo conta como jogo,
  não como derrota.
- Jogador: um botão de duas partes, **Só os meus (n) | Todos (m)**, abaixo do
  Filtro, que começa em "Só os meus". Ele só filtra a lista; os cartões são
  sempre do jogador.
- Sem desafio dele no mês, em "Só os meus": "Você não tem desafio em <mês>" e
  "Toque em "Todos" para ver os jogos da sua categoria."
- Decisão minha: admin (e colaborador) não vê o botão e vê o clube, com nomes
  que dizem o que é: "Jogos", "Pendentes", "Desafiante venceu", "Desafiado
  venceu".
- Mês que abre por padrão, para o jogador: o da rodada aberta das categorias
  dele (ou de uma rodada geral), e os meses com jogo também só das categorias
  dele. Decisão minha: a regra de hoje continua (abre no mês da rodada aberta se
  tem jogo; senão no último mês com jogo), só que olhando as categorias do
  jogador. Para o admin, nada muda.

## 4.2 Ranking: motivo de não poder desafiar

Ao tocar na linha de um jogador que não dá para desafiar (ou no botão Desafiar
apagado), aparece dentro da linha: "**Por que não dá para desafiar:** <motivo>".
Tocar de novo esconde. Só no mês aberto, fora do modo edição, para quem está
na lista da categoria. O avatar continua abrindo o histórico de confrontos.

Motivos (o primeiro que valer), só das regras que o app já aplica:

1. "Você está em licença neste ranking."
2. Jogador abaixo (ou na mesma posição): "Você só pode desafiar quem está
   acima de você."
   - Acesso: "No desafio de acesso, você desafia da posição N em diante."
3. "Pedro está 12 posições acima; você pode desafiar até 10."
4. "Fabio já tem desafio nesta rodada."
5. "Na janela do ponto azul, ponto azul não desafia outro ponto azul."
6. "O ranking deste mês já foi atualizado pelo admin."
7. "Os desafios deste mês já encerraram."
8. "Você já tem desafio nesta rodada."
9. "Agora só ponto azul desafia. <quando abrem os livres>"
10. "Você já desafiou na janela do ponto azul: não desafia de novo na janela
    livre."
11. "<quando abrem os desafios>" (ou "Os desafios ainda não abriram.")

Decisão minha: o nome vai sem artigo ("Fabio", não "o Fabio"), para servir
também nas categorias femininas ("Ana já tem desafio nesta rodada.").

Garantia: aparece motivo se, e só se, o botão Desafiar não está liberado para
aquele jogador.

## Abordagens

- **Escolhida:** o resumo e o filtro "Só os meus" no próprio navegador, com os
  desafios que a tela já recebe (cada um já diz se é do jogador e em que papel);
  o motivo calculado pela mesma regra do botão (challenge-eligibility.ts).
- Descartada: pedir ao servidor os números do jogador — uma chamada a mais para
  dados que a tela já tem.
- Descartada para o 4.2: um aviso que some sozinho (toast) — o app não tem, e o
  texto dentro da linha fica junto do jogador.

## Fora do escopo

Regras de desafio (nada muda), a regra 7.1 do regulamento (desafiar e ser
desafiado na mesma rodada) e o painel do admin.
