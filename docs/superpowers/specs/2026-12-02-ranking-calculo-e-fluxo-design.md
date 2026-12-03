# Cálculo do ranking e fluxo do admin — desenho

Data: 02/12/2026 · Branch: `ranking-2026-12` · Regras confirmadas com o responsável pelo clube nesta data.

## Por que

O admin relata que "atualizar o ranking sempre dá erro nas posições". Na conferência do Master 45+ e do Masculino Geral (set–nov/2026) as causas encontradas foram:

1. **Penalidade de W.O. dobrada (20 posições em vez de 10).** O "Atualizar ranking" aplica a penalidade e o "Fechar mês" (caminho de ordem manual do `closeRound`) aplica de novo.
2. **Números pulados.** A foto de início do mês guarda suspensos e jogadores que saíram do ranking no meio da lista. O cálculo dá um número a eles e os ativos ficam com um buraco. O "Fechar mês" e o "Restaurar" fazem o mesmo com os suspensos de hoje (o suspenso guarda `position = license_position` no meio da lista).
3. **O modo edição troca a foto de início do mês** (`reorder` grava o snapshot `start`). Um "Atualizar" depois dele aplica os jogos do mês sobre uma ordem que já tem os jogos, ou seja, conta os jogos duas vezes.
4. **Desempate errado no limite de queda.** Quando dois perdedores têm o mesmo limite (início + distância), o motor deixa na frente o de pior ranking (Croza x Pistilli em nov/Master; Márcio x Guilherme Menezes em out/Geral).
5. **Perdedor que sobe ou não cai** (Paulo Ferraz perdeu por W.O. e iria de 10º para 9º).

O fechamento de fevereiro/2027 precisa sair certo. Novembro/2026 já foi corrigido direto no banco com as regras abaixo; o motor tem que reproduzir exatamente aquele resultado.

## Objetivos

- O cálculo do mês segue as regras confirmadas (abaixo) e reproduz o novembro aprovado dos dois rankings.
- Os ativos sempre numerados de 1 até o último, sem buraco e sem repetição, depois de qualquer botão do admin.
- A penalidade de W.O. é aplicada uma vez só, não importa quantas vezes o admin aperte os botões.
- O fluxo do admin fica: **Atualizar (prévia) → Salvar → ajustes manuais → Fechar mês**.

## Não-objetivos

- Recalcular meses anteriores a novembro/2026 (decisão do responsável: ficam como estão).
- Corte do mês em fuso de São Paulo (hoje é UTC; nenhum jogo foi afetado até agora). Fica para depois.
- Incluir o Feminino B no "Fechar todas as categorias". Fica como está.

## Anti-objetivos (seria falha mesmo funcionando)

- Qualquer botão que, apertado duas vezes, dê resultado diferente de apertado uma vez.
- Gravar posições no banco sem o admin ver a prévia e confirmar.
- Mudar as regras de desafio (limite de 10 acima, acesso 30/10/20, ponto azul).

## Regras confirmadas

### R1. Mês do desafio
O desafio pertence ao mês em que está agendado (`scheduled_for`), mesmo com resultado lançado depois. Já implementado (commit b3de761) e com trava de remarcação (57d72b2).

### R2. Cálculo jogo a jogo, do 1º ao último ("método de outubro")
É o motor atual (`atualizarRanking` + `RankingSimulator`), que reproduz outubro/2026 exatamente:
- Ordem dos jogos: pela melhor posição (a menor) entre os dois jogadores no ranking de início; empate pela data do jogo.
- Distância do desafio: posições gravadas no desafio (`*_position_at_challenge`), com a foto de início como reserva (comportamento atual).
- Desafiante vence: assume a posição atual do desafiado; o desafiado desce 1.
- Desafiante perde: cai a distância a partir da posição em que está naquele momento. No fim, ninguém termina abaixo de início + distância (limite de queda).
- W.O. duplo: os dois descem 1. Desafiante de acesso que perde vai para o fim.

### R3. Empate
Quando dois jogadores disputam a mesma posição (caindo ou subindo), fica na frente quem tinha a melhor posição de início. Correção no motor: no limite de queda, entre limites iguais, aplicar primeiro o de pior posição de início (hoje é o contrário).

### R4. Quem perde tem que cair
Depois dos jogos e da penalidade, todo perdedor (desafiante que perdeu, desafiado que perdeu, os dois do W.O. duplo) termina pelo menos uma posição abaixo da sua posição de início. Aplicação: percorre as posições de 1 a N e, em cada uma, coloca o primeiro jogador da ordem calculada que pode ocupá-la (quem não perdeu, ou perdedor cuja posição de início + 1 ≤ posição). É o que foi gravado em novembro.

### R5. Penalidade de W.O. (10 posições, uma vez por fechamento)
Aplicada depois dos jogos e antes de R4. O jogador é penalizado no mês se acontecer **qualquer** uma:
- **2 seguidos:** levou W.O. neste mês e na rodada anterior do ranking (rodadas seguidas; meses sem rodada não quebram a sequência — regra atual).
- **3 no ano:** chegou a 3 W.O. no ano civil (jan–dez, pelo mês do desafio). Ao ser penalizado por esta regra, a conta do ano zera (a próxima penalidade só no 6º W.O. do mesmo ano).
  - Começa a contar em janeiro de 2027 (decidido em 02/12/2026): em 2026 a regra não existia e 4 jogadores chegaram a 3 W.O. sem penalidade; os W.O. de 2026 não contam para ela.
- As duas no mesmo mês: perde 10, uma vez só (e a conta do ano zera).
- *Decisão do construtor (a confirmar):* a penalidade dos 2 seguidos não zera a conta do ano; as regras são independentes. Ex.: W.O. em fev e mar (penalidade em mar) e outro em mai → 3º do ano → nova penalidade em mai.
- Como a regra dos 3 no ano só vale a partir de 2027, ela não muda nenhum mês de 2026 (nem novembro/2026).
- W.O. duplo conta W.O. para os dois.
- W.O. justificado (atestado aprovado) não conta em nenhuma das duas regras — ver Parte 2.
- Ordem de aplicação entre vários penalizados: de cima para baixo (comportamento atual).

### R6. Só ativos recebem número
- Lista de partida do cálculo = foto de início do mês como ela está + quem entrou no ranking durante o mês (ativo e fora da foto), no fim, na ordem de inscrição (id da inscrição). Assim os jogos de quem entrou no meio do mês também contam.
- R2 a R5 rodam nessa lista de partida ("posição de início" de R3/R4 = posição nela). Um jogo contra alguém que depois foi suspenso ou saiu do ranking continua valendo para o adversário.
- No resultado, saem os suspensos e quem não está mais no ranking; os ativos são renumerados de 1 a K.
- O suspenso não entra na numeração e guarda a posição de volta (`license_position`), sem mudança.
- Suspensos ficam depois dos ativos, na ordem atual deles (como o modo edição já faz).
- Se o mês ainda não tem foto de início, ela é criada a partir das posições atuais (ativos em ordem, suspensos depois).

### R7. Desafio sem resultado vira W.O. duplo (confirmado)
- Quando o admin salva o mês, todo desafio daquele mês ainda sem resultado (agendado ou aceito) vira W.O. duplo, gravado automaticamente no desafio, a qualquer hora (antes ou depois do prazo).
- A prévia já mostra esses desafios como W.O. duplo e calcula com eles (inclusive para a penalidade de W.O.).
- No desafio fica registrado que foi automático (evento com quem salvou). O "Restaurar" não desfaz esses W.O.; se precisar, o admin corrige o placar daquele desafio.

### R8. Mês salvo fica travado para o jogador (confirmado)
- Depois do Salvar, o jogador não edita placar de desafio daquele mês; só o admin.
- *Decisão do construtor:* depois do Salvar, o jogador também não cria desafio novo naquele mês nem lança resultado nele (todos já têm resultado por R7).
- Se o admin mudar algum resultado do mês depois do Salvar, o "Fechar mês" recusa e lista os desafios, pedindo Restaurar → Atualizar → Salvar.

### Ajustes confirmados em 02/12 (depois da revisão)

**R4b. Quem perde não cai mais que o devido.** Quem desafiou e perdeu termina no máximo em início + distância. W.O. duplo: no máximo início + 1 (antes da penalidade de W.O.). Pode cair menos quando outros de cima também perderam (o método de outubro continua). Se dois disputam a mesma posição, fica quem tinha o melhor ranking (R3).
**Vencedor fica na frente.** Quem foi desafiado e perdeu fica sempre logo atrás de quem venceu. Se outros vencedores de baixo passaram os dois, os dois descem juntos (decisão do usuário: Gisiel x Guilherme Menezes, nov/2026).
**Novembro/2026:** refazer com a regra nova. Master, Geral e Feminino A não mudam. O Feminino B muda (empate 298/29 e a suspensa 222 para o fim); só grava depois do ok do usuário, com backup.

**R9. Desafio de acesso vale só na rodada em que o jogador entrou.** O 1º desafio do jogador novo é o de acesso. Se a rodada fechar sem ele usar, ou depois de fazer o desafio, o acesso acaba. No sistema: o acesso é apagado no Fechar mês, e o desafio guarda, ao ser criado, se era de acesso (o cálculo do mês usa isso, não a marcação atual do jogador).
**R10. Quem sai do ranking e volta só tem acesso de novo depois de 6 meses sem jogar,** contados do último jogo dele naquele ranking (qualquer resultado). Se voltar antes, entra no fim da lista sem acesso e joga normal.
Chamadas do construtor (para o usuário corrigir): jogador que entra numa categoria com regra de acesso (Masculino Geral 30, Feminino A 10, Master 20) ganha o acesso automaticamente se não jogou nela nos últimos 6 meses; o admin pode desligar. O admin não consegue ligar o acesso de quem jogou nos últimos 6 meses. O Feminino B não tem regra de acesso e continua assim.

### Ajustes confirmados em 02/12 (fim da tarde)

**R4c. Vencedor não passa quem estava à frente do adversário dele.** Quem desafiou e venceu não termina à frente de um jogador que começou o mês à frente do adversário que ele venceu, a não ser que esse jogador tenha caído para trás do lugar de início do adversário nos jogos. Exemplo: Albert (27º) venceu Badaro (17º). Sergio (16º) perdeu para o Vinícius, e Pistilli (12º) e Croza (13º) caíram para 20º e 21º. Albert fica atrás do Sergio, e Pistilli e Croza ficam atrás do Albert.
- R4c vence R4: quando alguém de cima cai para trás, o perdedor sobe junto com a fila e pode terminar acima do início. Assim, Sergio termina 14º (começou 16º). Ele continua atrás de quem o venceu e de todos que estavam à frente dele e não caíram.
- Revisão de 02/12 (noite): o R4c só vale para quem venceu vindo de baixo na foto de início (jogo gravado de cima para baixo não conta), e o cálculo sempre termina. Se o R4c traz para a frente alguém que perdeu como desafiado, quem o venceu vem junto, na frente dele, a não ser que esse vencedor também tenha perdido no mês ou levado a penalidade de W.O. Isso só muda meses em que um jogador tem dois jogos (criados pelo admin); novembro não muda.
- Ajuste de 02/12 (noite), regulamento item 7.5, aprovado pelo usuário: no R4c, quem desafiou e perdeu (ou fez W.O. duplo) conta pela posição para onde deveria cair (início + distância; W.O. duplo: início + 1), e não pela posição depois da oscilação. Caso Negrini × Marcelo Palhares (Master, nov): Marcelo (7º) perdeu para o 3º e disputa o 11º; Negrini venceu o Ferraz (10º) e disputa o 10º; o Negrini fica na frente. Confirmado também: no empate no limite, o de pior início pode ficar 1 abaixo do limite (Croza 21º), e quem perde pode terminar acima do início quando o R4c o protege (Sergio, Rechdan). Regulamento completo em `docs/REGULAMENTO-RANKING.md`.
- Aplicação, no passo da garantia (R4): em cada posição, se o escolhido é um vencedor desafiante, entra antes dele quem começou à frente do adversário dele e, na lista calculada (jogos + penalidade de W.O.), não está atrás do lugar de início desse adversário. Entre vários, fica quem tem o melhor início (R3). O empate de limites de queda (o de pior início fica abaixo do limite) não conta como queda; a penalidade de W.O. conta (não é devolvida).
- Conferido em novembro: Calixto (33º) perdeu para o Ícaro (27º), distância 6, e caiu até 39º, passando do lugar do Mafort (38º): o Enzo, que venceu o Mafort, pode passá-lo (como o Albert passa Pistilli e Croza).
- Novembro/2026: o Geral e o Master mudam, 19 jogadores (escolha do usuário: "Vencedor não passa"). Grava só com o ok dele e com backup.

**R9 (ajuste).** O Fechar mês apaga o acesso só de quem estava no mês: quem está na foto `end` (Salvar) do mês fechado. Quem entrou depois do Salvar leva o acesso para a rodada seguinte.
**R10 (ajuste).** Quem muda de categoria ganha o acesso automático na nova, como quem entra, com a mesma trava dos 6 meses naquela categoria.

## Fluxo do admin (aprovado)

Mês aberto, bloco "Administração da rodada":

```
[Atualizar ranking] → mostra o resultado na tela (posição de início → nova posição, e o log),
                      SEM gravar. Travado se o mês já foi salvo.
[Salvar]            → grava os W.O. duplos automáticos (R7) + posições dos ativos + foto de fim + log do mês.
                      NÃO fecha a rodada, NÃO abre a próxima. Recalcula ponto azul.
                      Em seguida abre o modo edição.
[Modo edição]       → depois de salvo: muda as posições e a foto de FIM do mês.
                      antes de salvar: muda o ranking de início (como hoje).
[Fechar mês]        → só liberado com o mês salvo. NÃO recalcula, NÃO aplica W.O.
                      Fecha a rodada e abre a próxima com as posições como estão.
[Restaurar]         → volta os ativos para a foto de início (sem buraco), apaga a foto de fim
                      e o log do mês, destrava o "Atualizar".
```

- "Mês salvo" = existe foto de fim do mês aberto. Não precisa de coluna nova. A hora do Salvar = `created_at` dessa foto.
- O Salvar refaz a conta no servidor e grava (não confia na prévia enviada pelo navegador); se o resultado mudou desde a prévia (alguém lançou resultado), o Salvar recusa e pede nova prévia.
- "Fechar todas as categorias": só fecha se todas as categorias marcadas estiverem salvas; senão recusa e lista as que faltam.
- Violações (jogo fora da regra, ex.: mais de 10 acima): a prévia mostra; o Salvar recusa enquanto houver violação. O admin resolve corrigindo ou cancelando o desafio (desafios criados pelo admin continuam ignorando as regras). *Decisão do construtor:* o marcador de "ordem manual" deixa de liberar violações. Em set–nov/2026 não houve nenhuma violação.
- Na implantação: nenhum mês aberto tem foto de fim hoje (conferido em 02/12, só leitura), então nenhum aparece como "salvo" por engano. Conferir de novo antes do deploy.

### Respostas ao revisor (02/12)
- Novembro aprovado = foto de fim de nov/2026 gravada em produção em 02/12 (Master e Geral). A foto de início de novembro é a original (não foi mexida). Dados do teste exportados só com ids e posições.
- "3 W.O. no ano" conta W.O. (cada desafio), não meses. Se passar de 3 no mesmo mês, a conta zera do mesmo jeito.

## Parte 2 — atestado (depois da Parte 1)

- O jogador que levou W.O. anexa o atestado no desafio; o admin aprova ou recusa.
- Aprovado: aquele W.O. não conta para R5. O resultado do jogo não muda (quem levou W.O. continua perdendo).
- Precisa de tabela nova no banco de produção (o projeto não usa migrações; o banco de produção já tem diferenças do `schema.prisma`). A mudança no banco será mostrada e autorizada antes de aplicar.
- Até a Parte 2 existir, todo W.O. conta.

## Abordagens consideradas

- **A. Queda absoluta (início + distância como piso).** Rejeitada pelo responsável: jogador que não jogou passava quem jogou (Daniel Gigli x Rodolfo Lelis).
- **C. Posições relativas à foto de início.** Gravada e depois rejeitada: o perdedor caía pouco (Botini 5º→6º) e mudaria 10 posições de outubro.
- **Escolhida: método de outubro (motor atual) + R3 + R4 + R5 uma vez + R6.** Reproduz outubro exatamente nos casos sem empate/garantia e o novembro aprovado.

Fluxo: o responsável escolheu "Atualizar uma vez → Salvar → modo manual → Fechar mês", em vez de "dois botões com a mesma conta", "só Fechar mês" ou "automático a cada resultado".

## O que fica para quem constrói

- Estrutura do código (sugestão: uma função pura de cálculo do mês, testável sem banco, usada pela prévia e pelo Salvar).
- Formato da prévia na tela, desde que mostre posição de início, nova posição e o log.
- Testes: além dos testes por regra, um teste que reproduz o novembro aprovado do Master 45+ e do Masculino Geral a partir de dados reais (só ids e posições, sem nomes).

## Verificação

- `npm test` verde, com os testes de regra e o de novembro.
- Rodar o cálculo novo, em modo leitura, contra o banco de produção para novembro: resultado igual ao gravado (0 diferenças) nos dois rankings.
- Testar o fluxo na tela num banco descartável (Docker), nunca no `.env` de produção.
