# Clareza das telas do jogador (item 3) — design curto

Aprovado pelo usuário em 03/12/2026 ("pode seguir"). Nenhuma regra do ranking muda, só o que aparece na tela.

## Por quê

A análise das telas, feita pelo usuário, apontou informação confusa: contagem em horas que parece erro, datas com segundos, rodada sem datas, desafios antigos misturados com os do mês, textos antigos sem acento e painel de notificações que não fecha.

## O que muda

**Ranking**
1. Faltando mais de 24 h para a janela abrir, aparece a data e a hora: "Desafios livres abrem em 01/02 às 07:00" (e "Ponto azul abre em …"). A contagem hh:mm:ss só aparece nas últimas 24 h.
2. Botão "Ir para minha posição" no topo da lista. Rola até a linha do jogador e só aparece se ele está na categoria.
3. Quando o jogador não tem o botão "Desafiar", uma linha no topo explica o motivo:
   - já tem desafio no mês;
   - só pode desafiar até N posições acima;
   - a janela ainda não abriu (com a data);
   - outros motivos que o código já calcula.

**Dashboard**

4. A rodada mostra as datas: Ponto azul, Livres e Prazo dos jogos.
5. "Meus desafios" mostra só os desafios do mês da rodada atual e os que ainda estão sem resultado.
6. Datas sem segundos. "28/11 às 19:30" no Dashboard e no cartão do desafio.
   - Exceção, decisão minha: o "criado em" do cartão mantém os segundos, porque prova quem desafiou primeiro na abertura das 07:00.

**Desafios**

7. O cartão marca quem desafiou: "Ana (desafiante) x Bia".
10. A tela abre no último mês que tem desafios. Quando a rodada aberta ganhar o primeiro desafio, passa a abrir nela. Opção B, recomendada e aceita.

**Notificações**

8. O painel ganha o botão "Fechar" e fecha também com Esc e na troca de tela. Antes de corrigir, investigar por que as notificações antigas não ficam como lidas.
   - Investigado em 03/12. Não deu para reproduzir, mas havia duas falhas: uma marcação que falhava no servidor passava em silêncio, e uma atualização automática (a cada 45 s) que começou antes da marcação trazia de volta como "nova" uma notificação já lida.
   - Decisão (recomendação aceita pelo usuário): abrir o painel conta como ver. Todas ficam como lidas, e as que eram novas continuam destacadas até fechar. O botão "Marcar todas como lidas" sai.
   - Enquanto o servidor não confirma, a tela ignora as atualizações automáticas. Depois que ele responde, a tela busca de novo e mostra o que ficou gravado.

**Textos**

9. Textos corrigidos:
   - "convites" vira "desafios recebidos";
   - "agendados ou aceitos" vira "marcados";
   - "Voce foi desafiado!" vira "Você foi desafiado!";
   - os acentos são corrigidos nos textos das telas do jogador que forem tocadas.

## Não é

- Não muda regra de desafio, de cálculo ou de quem pode desafiar. O item 3 só explica o motivo que o código já calcula.
- Não traz a explicação da mudança de posição de cada jogador. Isso fica para o item 4.

## Abordagem

Cada decisão de tela que tem lógica sai do componente para uma função pura testada com node:test, porque o projeto não tem testes de componente:
- o texto da contagem ou da data;
- o motivo de não poder desafiar;
- o mês padrão da tela Desafios;
- quais desafios entram em "Meus desafios".

O visual é conferido no app local, ligado ao Postgres descartável.
