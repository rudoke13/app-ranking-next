# Explicação da mudança de posição (item 4) — design curto

Opção B escolhida pelo usuário em 03/12/2026 ("pode seguir com a B"). Nenhuma regra do ranking muda, nem o cálculo, nem o banco.

## Por quê

A análise das telas pediu: "Explicação da mudança de posição depois do fechamento do mês" e "Sua posição #18 poderia mostrar a variação do último mês". O jogador precisa entender sozinho por que subiu ou caiu, sem perguntar ao admin. O caso que mais confunde é mudar sem jogar. Em novembro de 2026, no Masculino Geral, 78 dos 100 jogadores mudaram de posição, e 33 deles não jogaram.

## O que muda

1. **Histórico do jogador** (Perfil e janela que abre ao tocar num nome no Ranking): cada mês salvo ganha a linha "Começou em 15º e terminou em 17º (caiu 2)" e, logo abaixo, "Por que mudou?", que abre a explicação.
2. **Dashboard**, no quadro "Sua posição": "caiu 2 em novembro" e o botão "Ver por quê", que abre a mesma explicação ali mesmo, sem trocar de tela.

Mês ainda não salvo: "O ranking deste mês ainda não foi atualizado." Mês sem posição de início gravada: nada aparece.

## Como a explicação é montada

Só com o que já está gravado:
- a posição de início e a de fim do mês (`ranking_snapshots`, start e end);
- os desafios concluídos do mês, que é o mês do agendamento (regulamento 2.2).

Quem venceu e quem deu W.O. são lidos do mesmo jeito que no cálculo do mês.

A explicação olha quem cruzou o jogador:
- **Passaram à frente:** começou abaixo e terminou acima.
- **Caíram para trás:** começou acima e terminou abaixo.

Cada pessoa da lista leva o motivo, tirado do jogo dela no mês:
- venceu como desafiante;
- desafiou e perdeu;
- perdeu jogando como desafiado;
- não compareceu (W.O.);
- W.O. duplo.

Quem cruzou só por causa do jogo do próprio jogador (o adversário dele, ou quem ele passou ao vencer) não entra na lista: o jogo dele já explica.

Testado nos dados de produção, só lendo, em setembro, outubro e novembro de 2026, nas 4 categorias: todas as mudanças foram explicadas por um jogo do mês.

## Textos

O texto não usa "você", porque a janela do Ranking mostra outros jogadores. Exemplos com nomes inventados:

```
Começou em 15º e terminou em 17º (caiu 2)
Não jogou neste mês.
Passaram à frente:
• Ana Souza (era 19º) venceu Bia Lima (14º)
• Carla Dias (era 22º) venceu Duda Reis (12º)
Quem vence como desafiante fica com a posição do desafiado,
e quem estava entre os dois desce uma. Regras completas: item 7.
```

```
Começou em 20º e terminou em 14º (subiu 6)
Desafiou Bia Lima (15º) e venceu.
Caíram para trás:
• Eva Melo (era 12º) desafiou Fábio Rocha (8º) e perdeu
```

Os jogos do próprio jogador:
- "Desafiou X (Nº) e venceu." / "e perdeu."
- "Defendeu a posição contra X (Nº) e venceu." / "e perdeu."
- "Não compareceu contra X (W.O.)."
- "X (Nº) não compareceu (vitória por W.O.)." A posição entrou a pedido do usuário em 03/12/2026, porque explica saltos grandes, como do 17º para o 7º.
- "W.O. duplo com X."

Penalidade: "Perdeu 10 posições pela penalidade de W.O. (2 seguidos)." Ou "(3 no ano)". Ela vem do mesmo cálculo que o card de W.O. do Perfil já usa.

Os motivos de quem cruzou:
- "venceu X (Nº)";
- "desafiou X e perdeu";
- "perdeu a posição para X";
- "não compareceu (W.O.)";
- "teve W.O. duplo".

O header:
- "Começou em Aº e terminou em Bº (subiu N)", ou "(caiu N)";
- "Manteve a posição: Aº.";
- "Entrou no ranking neste mês, em Bº."

## Decisões minhas

- **Listas longas:** no máximo 5 nomes em cada lista, depois "e mais N".
- **Mudança que nenhum jogo explica:** licença, saída ou ajuste do admin depois do Salvar. A pessoa aparece com "sem jogo no mês (licença ou ajuste da administração)". Quem entrou ou saiu do ranking leva "entrou no ranking" ou "saiu do ranking". O app não guarda quando cada licença começou, por isso o texto é genérico.
- **O próprio jogador mudou sem jogo** (entrou ou voltou de licença, ou foi ajustado pelo admin), achado na revisão final: a explicação diz "Mudança sem jogo no mês (licença ou ajuste da administração)." e as listas ficam vazias, para não culpar quem passou. Entre quem não jogou no mês, a ordem só muda por licença ou ajuste. Por isso, se o jogador sem jogo saiu dessa ordem, foi ele quem se mexeu. Se foi outra pessoa, ela aparece na lista com "sem jogo no mês". Nos dados reais de setembro a novembro de 2026 (597 explicações), nenhum caso assim.
- **Dashboard sem posição de início gravada no último mês salvo:** nada aparece (antes diria "entrou no ranking" para todos).
- **Desafio de acesso que perdeu:** o texto é o mesmo de "desafiou e perdeu". O header já mostra a posição final.
- **"Mês salvo":** existe a posição de fim do mês, ou seja, depois do Salvar. É a mesma referência que o card de W.O. do Perfil usa.
- **Dashboard:** usa o último mês salvo da categoria que está na tela. O "Ver por quê" busca o histórico daquele mês só quando alguém clica, para não deixar a abertura do Dashboard mais lenta.
- **Pedidos ao banco:** a explicação é calculada no servidor, na rota de histórico que já existe. Ela pede as posições, os desafios dos 3 meses e os nomes, sem uma consulta por jogador.

## Abordagens consideradas

- **A. Só no histórico.** Fica fora do lugar que o jogador mais olha.
- **B. Histórico + Dashboard.** Escolhida.
- **C. B + setinhas ▲/▼ em toda a lista do Ranking.** Pesa a lista de 100 nomes; fica para depois.
- **Refazer o cálculo passo a passo para cada jogador.** Descartada. Mexe no código mais delicado do app, não bate com meses antigos (feitos por outro sistema ou ajustados à mão) e não explica melhor o caso de quem não jogou.
- **Usar o "Como foi calculado" do admin.** Descartada. Só fala dos jogos, e os registros de outubro e novembro têm 2 ou 3 linhas do sistema antigo.

## Não é

- Não muda cálculo, regra, posição gravada nem banco.
- Não mostra as setinhas na lista do Ranking (opção C).
