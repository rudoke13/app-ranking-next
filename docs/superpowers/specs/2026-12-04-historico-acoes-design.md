# Histórico de ações do admin (6.2) e motivo da mudança de posição (1.5)

Desenho aprovado pelo usuário em 04/12/2026 ("sim, motivo obrigatório e pode seguir").

## Por quê

- **1.5:** o jogador vê a posição atual diferente da posição em que o mês terminou e não sabe por quê. Exemplo real, no Masculino Geral, depois do fim de novembro/2026:
  - o 18º entrou em licença, e do 19º ao 69º todos subiram 1;
  - o 70º saiu da categoria, e do 71º ao 93º todos subiram 2.
- **6.2:** hoje nada do que o admin ou o colaborador faz fica guardado, fora o registro dos desafios (`challenge_events`), que some quando o desafio é excluído. Quando um jogador reclama ("mudaram meu placar", "mudaram minha posição"), ninguém consegue dizer quem fez, quando e o quê.

## Metas

1. Guardar toda ação de quem administra (admin e colaborador), com quem fez, quando, a categoria, a rodada, o quê, o antes e o depois, e as posições que mudaram.
2. Uma tela de consulta para a equipe, com filtro por categoria, mês e tipo.
3. O jogador vê, com data e motivo, cada mudança da própria posição que não veio do resultado do mês.
4. Motivo obrigatório quando o admin mexe na posição na mão.
5. Corrigir a troca de categoria, que hoje deixa um número pulado na categoria antiga.

## Fora do escopo

- A volta da licença pelo próprio jogador, que é a próxima obra. Ela vai usar este registro.
- Ações do próprio jogador: desafiar, aceitar, lançar resultado e pedir saída. Os desafios continuam no `challenge_events`.
- Reconstruir o passado. O registro começa quando entrar no ar. A única exceção são os dois casos do Geral (ver "Registro inicial").

## O que não pode acontecer

- O jogador ver o nome de outro jogador no motivo. O texto é sempre "um jogador acima de você".
- Ficar guardado senha, telefone, e-mail ou data de nascimento. Na troca de dados pessoais, o registro guarda só quais campos mudaram, nunca os valores.
- A ação acontecer e o registro não, ou o contrário. O registro é gravado na mesma transação da ação.
- O colaborador ver ações de categorias que não são dele.

## Abordagens consideradas

1. **O app grava o registro na mesma transação de cada ação.** Escolhida. É o único jeito de saber quem fez e por quê, e a ação e o registro nunca ficam um sem o outro.
2. **Gatilho no banco em `ranking_memberships`.** Pega toda mudança de posição, mas não sabe quem fez nem o motivo. Além disso, o banco de produção é mexido à mão, e um gatilho fica escondido do código.
3. **Deduzir o motivo comparando as fotos (sem tabela).** Funciona só em casos simples, como o do Geral, sem data e sem quem fez. Fica só para o registro inicial.

## Regras

### R1. O que é registrado

| Grupo | Ação | Quem pode fazer hoje |
|---|---|---|
| Jogadores | cadastro na categoria (em que posição entrou) | admin, colaborador |
| | licença: entrada e volta | admin, colaborador |
| | saída da categoria, pedido de saída aprovado ou recusado | admin, colaborador (o pedido, só admin) |
| | troca de categoria | admin, colaborador |
| | posição editada direto | admin, colaborador |
| | ponto azul marcado ou desmarcado; acesso marcado ou desmarcado | admin, colaborador |
| | conta desativada ou reativada; função trocada; categorias do colaborador trocadas | admin, colaborador (a função, só admin) |
| | senha provisória gerada (sem a senha) | admin, colaborador |
| | dados pessoais alterados (só os nomes dos campos) | admin, colaborador |
| Desafios | desafio criado pela equipe | admin, colaborador |
| | placar lançado ou editado pela equipe (antes e depois) | admin |
| | desafio editado (data, jogadores), cancelado ou excluído | admin |
| | "Destravar pendentes" e "Excluir desafio (ID)" | admin |
| Ranking e rodadas | ordenação manual (antes ou depois do Salvar) | admin, colaborador |
| | Salvar (com os W.O. automáticos dentro), Fechar mês, Restaurar | admin, colaborador |
| | programar, editar, abrir, fechar e excluir rodada | admin |
| | rodada que abriu sozinha | automático |
| Configurações | categoria criada ou editada; configurações do app | admin |

Uma ação que só falha ou é recusada (erro 4xx ou 5xx) não é registrada. O "Atualizar ranking" é só uma prévia, então também não entra.

### R2. O que cada registro guarda

- **Quando:** data e hora.
- **Quem:** o usuário. Vazio quando a ação foi automática.
- **Categoria:** quando a ação tem uma.
  - Também guarda todas as categorias que a ação tocou. Na troca de categoria, são as duas. Numa ação sobre a conta (desativar, senha provisória, dados pessoais, função), são as categorias do jogador naquele momento.
  - Essa lista serve para o R3. Escolha minha.
- **Rodada:** o mês da rodada da categoria no momento. É a aberta, ou a última salva enquanto nenhuma estiver aberta. Serve para mostrar e filtrar. O que o jogador vê segue o período do R4.
- **Tipo:** um código, por exemplo `license_on`.
- **Alvos:** jogador, desafio e rodada, quando houver. Os ids são guardados sem chave estrangeira para desafio e rodada, porque um desafio excluído não pode apagar o registro.
- **Motivo:** o texto digitado, quando obrigatório (R5).
- **Detalhes:** o antes e o depois do que mudou, por exemplo o placar, as datas da rodada ou os campos alterados.
- **Posições que mudaram:** uma linha por jogador, com a categoria e as posições de antes e de depois.
  - Vazio significa que o jogador não estava ativo naquela categoria: estava em licença, fora dela ou ainda não tinha entrado.
  - Só entram os jogadores cuja posição mudou.

### R3. Quem vê a tela de consulta

- O admin vê tudo.
- O colaborador vê só as ações que tocaram pelo menos uma categoria dele. Escolha minha.
  - Dentro da ação, ele vê só as posições das categorias dele.
  - Ações sem categoria, como as configurações do app, não aparecem para ele.
- O jogador não vê a tela.
- O registro fica guardado para sempre.

### R4. O que o jogador vê (1.5)

**Mudanças que contam:** as posições do próprio jogador registradas por qualquer ação, menos o Salvar, o Fechar mês e o Restaurar. O resultado do mês já é explicado pelo "Por que mudou?", e o Restaurar só desfaz um Salvar.

**Motivo exibido**, sempre sem nome:

| Ação | Texto para quem foi afetado | Texto para o próprio alvo |
|---|---|---|
| licença | licença de um jogador acima de você | Você entrou em licença |
| volta da licença | volta da licença de um jogador | Você voltou da licença |
| saída, pedido de saída aprovado, troca de categoria | saída de um jogador acima de você | (o jogador não está mais na categoria) |
| conta desativada | um jogador acima de você ficou inativo | (não vê) |
| conta reativada | volta de um jogador inativo | Sua conta foi reativada |
| ordenação manual, posição editada | ajuste da administração: <motivo> | ajuste da administração: <motivo> |
| Restaurar | (não aparece: ele só desfaz um Salvar, e o Salvar também não aparece; escolha minha no plano) | igual |
| cadastro na categoria | (não afeta ninguém: entra no fim) | Você entrou no ranking em Nº |

**Período de cada mudança (escolha minha, a partir da revisão).** A mudança pertence ao período entre dois Salvar da categoria, pela hora em que aconteceu:
- O período do mês M vai do Salvar do mês salvo anterior até o Salvar de M.
- A ordenação manual depois do Salvar (Modo edição) e o Restaurar de um mês pertencem a esse mês, mesmo acontecendo depois do Salvar dele.
- Depois do último Salvar, o período está aberto. É ele que o Dashboard mostra.
- A hora do Salvar é a da foto de fim (`ranking_snapshots`, tipo `end`, `created_at`). Ela não muda no Modo edição.

**Dashboard, cartão "Minha posição":**
- Abaixo do "Ver por quê", entra o bloco "Depois de <mês>: subiu N (19º → 18º)".
  - O mês é o último mês salvo da categoria.
  - O bloco lista as mudanças do jogador no período aberto.
- O N e o "19º → 18º" do título vêm da diferença real: a posição na foto de fim desse mês comparada com a posição de agora.
- Cada linha mostra data, de → para e o motivo: "05/12 · subiu 1 (19º → 18º) · licença de um jogador acima de você".
- Se as linhas registradas não fecham a diferença real, aparece no fim a linha "Outra mudança sem registro". O bloco não inventa motivo.
- Quando a diferença real é zero mas há linhas (subiu 1 e desceu 1), o título é "Depois de <mês>: mesma posição (19º)".
- Para o jogador em licença agora, o bloco mostra a linha dele: "05/12 · Você entrou em licença (estava em 18º)".
- Sem linhas e sem diferença, o bloco não aparece.

**Histórico, "Por que mudou?" de um mês:**
- Entram as mudanças do jogador no período daquele mês, cada uma com data, de → para e motivo.
- As que aconteceram antes da foto de início do mês ficam sob o título "Antes de a rodada começar".
- O texto genérico "Mudança sem jogo no mês (licença ou ajuste da administração)." só aparece quando o período não tem nenhum registro, como nos meses antigos.
- As listas "Passaram à frente" e "Caíram para trás" continuam como estão. Elas não recebem o motivo registrado, para não ligar o nome de alguém à licença dele.

### R5. Motivo obrigatório

- **Ordenação manual** ("Salvar ordem", antes ou depois do Salvar): antes de gravar, pede o motivo, com no mínimo 5 caracteres. O mesmo motivo vale para todos os jogadores que mudaram.
- **Posição editada direto** (`membership.position` na edição de usuário): nenhuma tela usa esse campo. Hoje ele só sobrescreve o número e pode deixar duas pessoas na mesma posição.
  - Escolha minha: a API passa a recusar com o erro 422 e a mensagem "Para mudar a posição, use a Ordenação manual."
  - Assim, o único jeito de mexer na posição na mão é a Ordenação manual, que pede o motivo.
- O servidor recusa a Ordenação manual sem motivo, com o erro 422 e a mensagem "Escreva o motivo do ajuste (o jogador vai ver)."
- O motivo é limpo de espaços nas pontas e tem no máximo 200 caracteres.
- O texto é mostrado como foi digitado. Citar ou não alguém no motivo é responsabilidade de quem escreve, e a janela avisa "o jogador vai ver".

### R6. Troca de categoria (correção)

- Ao trocar um jogador de categoria, quem estava abaixo dele na categoria antiga e não está de licença sobe 1, igual à saída.
- Na nova categoria, ele entra no fim, como hoje, com a posição definida e não vazia.
- A remoção pela lista de categorias do usuário (`player_ranking_ids`) passa a usar a mesma saída, também fechando o buraco.
- Em produção, conferido em 04/12 só lendo: as 4 categorias ativas não têm número pulado, repetido nem vazio. Não há dado antigo para acertar.

### R7. Registro inicial (uma vez, em produção)

- Os dois casos do Masculino Geral entram como registros sem data, marcados como "registrado depois":
  - a licença do 18º;
  - a saída do 70º.
- Cada um traz as posições que mudaram, deduzidas da foto de fim de novembro/2026 comparada com a posição atual.
- O jogador vê esses casos como "Depois de novembro: subiu 1 (19º → 18º) · licença de um jogador acima de você", sem data na linha.
- A hora gravada é a da execução do script. Pelo R4, os dois casos ficam no período aberto e depois no período de fevereiro/2027, sob "Antes de a rodada começar".
- Antes de gravar: backup, simulação só de leitura e o ok do usuário.
- Se algum jogador mudar de posição de novo antes desse registro, a dedução é refeita na hora. O script se recusa a gravar se a soma não fechar.

## Telas

**Admin: tela nova "Histórico de ações"** (`/admin/historico`), aberta por um botão no topo da Administração, ao lado de "Rodadas":

```
Histórico de ações
[Categoria: Todas ▾] [Mês: dezembro/2026 ▾] [Tipo: Todos ▾]

05/12 09:14 · Carlos (admin) · Masculino Geral
  Licença: Fulano entrou em licença (estava em 18º)
  51 jogadores subiram 1 (19º a 69º)            [ver posições]

05/12 09:20 · Maria (colaboradora) · Feminino A
  Placar editado · desafio #812 Ana × Bia
  antes 6/4 6/3 → depois 6/4 3/6 10/8

01/02 07:00 · Automático · Master 45+
  Rodada de fevereiro/2027 abriu
```

- O filtro de mês usa a data da ação, no horário de Brasília. O padrão é o mês atual.
- Os tipos ficam em quatro grupos: Jogadores, Desafios, Ranking e rodadas, Configurações.
- A lista mostra os mais novos primeiro, de 50 em 50, com o botão "Carregar mais".
- "Ver posições" abre a lista das posições que mudaram.
- A equipe vê os nomes dos jogadores. O registro inicial aparece como "Registrado depois · sem data".

**Jogador:** Dashboard e "Por que mudou?", conforme o R4:
```
ANTES                                   DEPOIS
18º [Caiu 2 em novembro]                18º [Caiu 2 em novembro]
Ver por quê                             Ver por quê
                                        Depois de novembro: subiu 1 (19º → 18º)
                                          · licença de um jogador acima de você
```

**Ordenação manual:** ao apertar "Salvar ordem", abre a janela "Motivo do ajuste (o jogador vai ver)", com o campo de texto e os botões Confirmar e Cancelar.

## Banco

Duas tabelas novas, criadas em produção por SQL com o ok do usuário (já dado: "Se precisar pode criar a tabela no banco sim") e entrando também no `schema.prisma`:
- **`admin_actions`:** os campos do R2.
- **`admin_action_positions`:** id da ação, categoria, jogador, posição antes e posição depois.

As duas podem ser criadas antes do deploy, porque a versão no ar não lê essas tabelas.

## Atenção na construção

Algumas ações hoje não rodam numa transação só, mas o registro precisa entrar junto com elas:
- a Ordenação manual;
- o Fechar mês (`closeRound`);
- a exclusão de desafio.

Elas passam a rodar numa transação. A avaliação do ponto azul depois do Salvar continua fora: o registro do Salvar entra na transação do Salvar.

## O que fica com quem constrói

- Nomes de colunas, códigos de tipo e o formato dos detalhes.
- Onde fica o código comum de registro e de cálculo das posições que mudaram, por exemplo lendo as posições antes e depois dentro da transação.
- Como cada rota passa o motivo e os detalhes.
- Índices.
