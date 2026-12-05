# Ponto azul, pontos pequenos da volta, blocos 6 e 7: desenho

Data: 04/12/2026. Pedido do responsável do ranking: "Pode corrigir os pontos
pequenos e finalizar os blocos 6 e 7". Depois: "1 isso msm, e precisa ajustar
essa parte do ponto azul para ficar claro para o jogador no histórico dele e
assim q fechar a rodada já marcar os que são ponto azul automaticamente. Pode
criar as tabelas no banco, vc tem acesso".

Fonte dos itens: prompt de ajustes (blocos 6 e 7) e os 5 pontos pequenos da
revisão da volta da licença (spec 2026-12-04-volta-licenca-design.md).

## Por que

- O ponto azul sai atrasado: o Salvar não conta a rodada que está sendo salva
  nos "2 seguidos". Quem foi desafiado em outubro e novembro só ganharia em
  março, e o jogador não entende por que tem ou não tem o ponto azul.
- As telas do admin têm ações perigosas sem confirmação, botões demais e
  algumas regras presas ao nome da categoria (slug).
- O regulamento ainda tem pontos vagos (7.1 a 7.7 do prompt) e uma seção
  "Pontos a confirmar" com pontos já decididos.

## Decisões já tomadas pelo usuário

- Cálculo (resposta "Os 3 casos q vc citou acima estão certos"): o 2º desafia o
  1º e perde. Se o 3º não joga: 1º, 3º, 2º. Se o 3º defende e vence: 3º vira 2º e
  o 2º vira 3º. Se o 3º perde a defesa para o 5º: o 2º fica 2º, o 5º vira 3º e o
  3º vira 4º.
- Ponto azul (resposta "1 isso msm"): a rodada que está sendo salva conta para
  os 2 seguidos. Marcar sozinho ao fechar a rodada. Explicar no histórico do
  jogador.
- Banco: pode criar tabelas e colunas (sempre com backup antes e RLS em tabela
  nova).

## Abordagens consideradas (ponto azul no histórico)

1. **Guardar quem teve ponto azul em cada rodada (escolhida).** Usa a tabela
   `blue_point_history`, que já existe e já é lida pelo histórico, mas nunca é
   gravada. O app grava, na abertura de cada rodada, quem tem o ponto azul
   nela e o motivo. A explicação "por que tenho / não tenho" para a próxima
   rodada é calculada na hora. Vantagem: o histórico mostra o que de fato
   aconteceu, mesmo com ajuste manual do admin.
2. Calcular tudo na hora pelos desafios. Sem gravar nada, mas o passado pode
   não bater com o que o app marcou na época (no banco real, 12 jogadores da
   categoria 1 têm o ponto azul gravado diferente do que o cálculo de hoje
   daria para novembro, por mudanças antigas de regra e ajustes manuais).
3. Coluna nova na inscrição com o motivo. Mais uma coluna sem ganho real sobre
   a opção 1.

---

## Parte A: Ponto azul

### A1. Regra corrigida

- Ao **Salvar** e ao **Fechar** a rodada R, o ponto azul calculado vale para a
  próxima rodada e conta os desafios **até a rodada R, inclusive**.
- "Seguidas" = uma depois da outra na lista de rodadas da categoria, mesmo com
  meses sem rodada no meio (novembro e fevereiro são seguidas).
- Continua: o 1º colocado (na lista final da rodada R) não ganha.
- Ganha também quem não tinha nenhum adversário possível na rodada R. Decisão
  minha: medido na **lista do início da rodada R** (a que o jogador tinha para
  desafiar), com os jogos **da rodada R** (pela rodada, não pela data). Não usa
  mais a exceção "ponto azul não desafia ponto azul", porque ela só vale na
  janela do ponto azul e a rodada tem a janela livre depois. Hoje o app mede
  nas posições finais e com a marcação já trocada pelo Salvar.
- Continua (regra que o app já aplica, agora escrita no regulamento): quem tinha
  o ponto azul na rodada R e **não usou** perde o ponto azul e a contagem
  recomeça; ser desafiado na rodada R não conta para a nova contagem.
  O que é "tinha": ver a seção "Não usou, recomeça" no fim.
- Ponto azul dado ou tirado pelo admin vale até o próximo Salvar/Fechar.
- Decisão minha: o **Restaurar** devolve a marcação do ponto azul da rodada R
  (lida do registro da abertura em `blue_point_history`), já que o Salvar a
  troca pela da próxima rodada. Sem registro (rodadas até novembro/2026), fica
  como está hoje.

### A2. Marcar sozinho ao fechar

- **Salvar** já marca (com a regra corrigida).
- **Fechar rodada** (e "Fechar todas") marca de novo, com as posições finais,
  para cobrir qualquer ajuste feito no Modo edição. Exceção: se o admin deu ou
  tirou o ponto azul à mão depois do Salvar, o Fechar mantém a escolha dele.
  O app sabe disso pelo histórico de ações (ação `blue_point_set` depois do
  `month_saved` da rodada).
- Quando a rodada seguinte **abre** (sozinha ou "Abrir agora"), o app grava em
  `blue_point_history` uma linha por jogador com ponto azul nela, com o motivo:
  `consecutive_challenges`, `no_reachable_opponent` ou `manual`.
- Admin dando ou tirando o ponto azul com a rodada aberta: grava ou apaga a
  linha `manual` daquela rodada.

### A3. Histórico do jogador

Topo (linha de situação), hoje: `Ponto azul: sim` / `Ponto azul: não`.
Depois, uma frase só, conforme o caso:

- "Ponto azul na próxima rodada: sim. Você foi desafiado em outubro e novembro
  (2 rodadas seguidas)."
- "Ponto azul na próxima rodada: sim. Na rodada de novembro você não tinha
  nenhum adversário possível."
- "Ponto azul na próxima rodada: sim, dado pela administração."
- "Ponto azul nesta rodada: sim. Use na janela do ponto azul: 03/02, das 07:00
  às 23:59." (com a rodada aberta e a janela ainda por vir ou aberta)
- "Ponto azul: não. Você foi desafiado em novembro (1 de 2). Se for desafiado
  de novo em fevereiro, ganha o ponto azul na rodada seguinte."
- "Ponto azul: não. Você tinha o ponto azul em novembro e não usou, então a
  contagem recomeçou."
- "Ponto azul: não. O 1º colocado não ganha ponto azul."

Em cada rodada da lista: selo "Ponto azul" (como hoje) e, embaixo, "Tinha o
ponto azul: desafiado em outubro e novembro · usou" (ou "não usou", ou "dado
pela administração"). Vale a partir da rodada de fevereiro/2027; as rodadas
antigas não têm esse registro e não mostram nada novo.

### A4. Acerto do banco real para fevereiro/2027

Conferido em leitura (04/12, só ids e posições). Gravado hoje × regra corrigida:

| Categoria | Ganha | Perde |
|---|---|---|
| 1 | #287 (22º, sem adversário em novembro); #97 (18º, de licença, desafiado em out e nov) | #197 (63º, tinha em novembro e não usou) |
| 2 | #37 (4º, sem adversário em novembro) | — |
| 3 | #212 (6º) e #190 (27º), sem adversário em novembro; #55 (4º), #243 (10º), #307 (16º), #185 (24º), #108 (30º) e #227 (32º), desafiados em outubro e novembro | — |
| 4 | #182 (2º, sem adversário em novembro) | — |

Os outros já estão certos (os 6 da categoria 1 desafiados em outubro e
novembro já têm o ponto azul gravado). A tabela foi conferida duas vezes: com
o cálculo de hoje e com "sem adversário" medido na lista do início de
novembro e nos jogos da rodada; as duas dão o mesmo resultado. Ela vira teste
do acerto (o recálculo tem que dar exatamente isso).

Correção na execução (Task 2): a categoria 3 tem uma foto de início de
dezembro/2026 solta (sem rodada de dezembro), que nas duas conferências entrou
como "rodada sem jogo" e zerou a contagem. Com a lista vindo só das rodadas, a
categoria 3 ganha também os 6 desafiados em outubro e novembro (linha acima).
Total: 14 mudanças. Depois do envio, com backup antes, o app
recalcula e grava o ponto azul de fevereiro nas 4 categorias.

---

## Parte B: 5 pontos pequenos da volta da licença

1. **Trava da categoria na edição de usuário (Admin → Usuários).** O PATCH
   trava as categorias envolvidas, em ordem crescente, antes de ler o jogador
   (mesma trava da abertura da rodada). Licença ligada pela equipe apaga a
   volta marcada.
2. **Foto de início só quando houve jogo de volta.** A abertura só grava a foto
   de início extra se algum jogo de volta foi criado.
3. **Início com mais de uma categoria.** Quem joga em 2 categorias vê um seletor
   no topo do Início ("Masculino Geral | Master 45+"); hoje o Início mostra só a
   primeira.
4. **Explicação da posição.** A derrota no jogo de volta (e o W.O. duplo nele)
   não aparece como "perdeu" na explicação de quem voltou.
5. **Hora de lançar o resultado.** Nos 5 primeiros minutos do jogo, o Início
   mostra "Resultado liberado às 07:05". O jogo de volta mostra "Válido" na
   hora (não tem os 5 minutos de cancelar).

---

## Parte C: Bloco 6 (admin)

### 6.1 Fechamento da rodada (tela Ranking)

- Etapas por categoria: **Aberta → Prévia → Salva → Fechada**, com a etapa atual
  destacada e só o botão da próxima ação ligado:
  - Aberta: "Atualizar ranking" (prévia).
  - Prévia: "Salvar" (na caixa da prévia, como hoje).
  - Salva: "Fechar rodada".
  - Fechada: nada; mostra "Próxima: 1ª rodada de 2027 · fevereiro, abre em 03/02".
- "Restaurar" e "Fechar todas as categorias" saem da fila e vão para uma caixa
  separada, "Ações de cuidado", com borda vermelha.
- Confirmação com categoria e rodada em Salvar, Fechar rodada, Restaurar e
  Fechar todas. Ex.: "Salvar a rodada de novembro/2026 do Masculino Geral?",
  "Fechar a rodada de novembro/2026 de 3 categorias: Masculino Geral, Feminino
  A, Master 45+?". Restaurar diz o que desfaz (posições, W.O. automáticos).
- Restaurar só fica ligado com a rodada salva.

### 6.3 Configuração por categoria

Colunas novas em `rankings`, editadas em Admin → Configurações → Categorias:

| Campo | Coluna | Valor inicial |
|---|---|---|
| Alcance do desafio (posições acima) | `challenge_range int not null default 10` | 10 em todas |
| Tem desafio de acesso | `has_access_challenge boolean not null default false` | sim: Masculino Geral, Feminino A, Master 45+ |
| Acesso a partir da posição | `access_from_position int null` | 30, 10, 20 |
| Entra no "Fechar todas" | `in_close_all boolean not null default false` | sim: as mesmas 3; Feminino B não |

Nenhuma regra usa mais o slug: o mapa de slug em `ranking.ts`, o alcance fixo
10 e as 3 categorias fixas do "Fechar todas" passam a ler essas colunas. A
tabela do regulamento (seção 1) continua escrita à mão.

### 6.4 Programar datas (Admin → Rodadas)

- Nomes iguais aos do regulamento: "Janela do ponto azul (início e fim)",
  "Desafios livres a partir de", "Prazo dos jogos".
- "Editar datas" de uma rodada programada ganha a opção "Aplicar as mesmas
  datas à rodada de fevereiro/2027 das outras categorias" (só as programadas,
  nunca uma aberta ou fechada; quem não tem essa rodada fica de fora e o app
  avisa).

### 6.5 Desafio manual (Admin → Desafios)

- Mostra a posição de cada jogador ao escolher ("12º · Fulano") e a rodada do
  desafio: "Vai para a 1ª rodada de 2027 · fevereiro (aberta)".
- Avisos em amarelo quando estiver fora da regra: mais de 10 acima, desafiante
  acima do desafiado, janela do ponto azul sem ponto azul, acesso fora do
  limite, rodada já salva.
- Com qualquer aviso, o campo **Motivo** fica obrigatório e vai para o
  histórico de ações.
- Continua bloqueado (sem como passar): sem rodada aberta, e jogador que já tem
  jogo na rodada (1 jogo por rodada vale também para o admin).

### 6.6 Usuários (Admin → Usuários)

- Os 8 botões por categoria viram um menu "Ações ▾". "Remover do ranking" e
  "Excluir desafio" pedem confirmação com o nome do jogador.
- Filtros: categoria e situação (ativo, de licença, com acesso, com ponto azul,
  sem categoria). 25 por página.
- "Verificar bloqueio", "Destravar pendentes" e "Excluir desafio (ID)" vão para
  uma caixa "Ferramentas" recolhida no fim da página.
- Causa dos travamentos: a tela mandava o mês do calendário (dezembro) em vez da
  rodada aberta, e o app procurava os jogos pela data, não pela rodada. Depois:
  sem mês, vale a rodada aberta da categoria, e os jogos são os daquela rodada.

### 6.7 Painel de ponto azul

- Mostra por padrão só quem já tem ou vai ter o ponto azul; os outros atrás do
  filtro "Mostrar todos", com 25 por página.
- Totais só de ativos: "15 ativas (2 de licença fora da conta)". O total geral
  não conta duas vezes quem está em 2 categorias.
- Textos com acento e a regra escrita igual ao regulamento (inclui "não usou,
  recomeça").

### 6.8 Notificações e configurações

- Número de pedidos pendentes (saída do ranking) no botão "Notificações" e no
  sino do admin. A notificação de pedido leva para a tela de pedidos.
- Modo manutenção com o estado em destaque: selo verde "App no ar" ou vermelho
  "Em manutenção", e o botão diz o que vai fazer ("Colocar em manutenção" /
  "Voltar ao ar"), com confirmação. Vale na hora (hoje só depois de salvar).
- Acentos que faltam: "permissões", "Mudanças de posição", "vão para o fim",
  "não foi alterada" e os demais achados na varredura.

### 6.9 W.O.

- **Origem:** o W.O. criado pelo Salvar aparece como "W.O. automático (sem
  resultado no fechamento)"; o lançado aparece como hoje.
- **Restaurar desfaz os W.O. automáticos:** os jogos voltam a "sem resultado".
- **W.O. justificado (atestado):** decisão minha: **por jogador**, porque no W.O.
  duplo o atestado pode ser de um só. Colunas novas
  `challenges.challenger_walkover_justified` e
  `challenges.challenged_walkover_justified` (`boolean not null default
  false`), no mesmo padrão de `challenger_walkover`/`challenged_walkover`. Só o
  admin marca, no jogo com W.O. daquele jogador, com confirmação; vai para o
  histórico de ações. W.O. justificado não conta para a penalidade (2 seguidos
  e 3 no ano), mas o resultado do jogo não muda.
  - Marcado com a rodada aberta e ainda não salva: vale no Salvar.
  - Marcado com a rodada já salva: o app avisa "Para valer nesta rodada,
    Restaurar e Salvar de novo".
  - Marcado numa rodada já fechada: a penalidade daquela rodada não é
    devolvida; o W.O. deixa de contar só para as contas das rodadas seguintes.
- **Lembrete do prazo:** 3 dias antes do prazo dos jogos, os dois jogadores de
  cada jogo sem resultado recebem uma notificação: "Seu jogo contra Fulano
  ainda está sem resultado. O prazo da rodada termina em 01/03 às 23:59." Uma
  vez por jogo. Tipo novo de notificação `match_deadline_reminder` (mudança no
  banco). Roda no mesmo relógio que abre as rodadas (a cada minuto).

### 6.10 Resumo de Desafios (admin)

Cartões do admin passam a ser: Concluídos, Pendentes, W.O., W.O. duplo,
Desistências. O do jogador continua como está.

---

## Parte D: Bloco 7 (regulamento)

- **7.1 (seção 2.3):** "Cada jogador tem **no máximo 1 jogo por rodada** em cada
  categoria: ou desafia, ou é desafiado, nunca os dois. Vale também para o
  desafio criado pelo admin e para o desafio de volta da licença."
- **7.2 (seção 2, item novo):** "Rodadas seguidas são uma depois da outra, mesmo
  com meses sem rodada no meio. Novembro e fevereiro são seguidas, para o ponto
  azul e para o W.O."
- **7.3 (seção 4):** "2 meses seguidos" vira "2 rodadas seguidas", e o item 5
  fica: "Ponto azul não usado vence e **a contagem recomeça**: ser desafiado na
  rodada em que não usou não conta."
- **7.4 (seção 7):** a distância é contada pelas posições **no momento em que o
  desafio foi criado** (é o que o app faz; durante a rodada a lista só muda com
  licença, entrada de jogador ou ajuste do admin). A queda é aplicada na lista
  daquele momento. A posição disputada serve só para desempate. O 1º exemplo
  da 7.5 ganha as posições finais calculadas pelo app: o 16º termina em 16º, o
  27º em 17º e o 17º em 18º (é o 3º caso que o usuário confirmou).
- **7.5 (item 7.4):** "1 posição abaixo do seu limite" vira "logo atrás". O
  exemplo passa a usar o que o app calcula: o 12º termina em 19º e o 13º logo
  atrás, em 20º (o texto de hoje diz 20º e 21º).
- **7.6 (item 7.8):** "Se houver menos de 10 jogadores abaixo, ele vai para o
  último lugar."
- **7.6 (item 7.6, junto):** escrever a exceção confirmada: quem perdeu não cai
  quando o jogador logo abaixo dele perdeu para alguém que veio de baixo.
- **7.7:** as seções 8 e 10 já são só do admin. Os pontos decididos saem da
  seção 10: A (2 seguidos não zeram a conta do ano) e B (W.O. justificado não
  conta) vão para a 7.8; C (Feminino B fora do "Fechar todas") vai para a seção
  8, dizendo que isso é uma opção da categoria. A seção 10 some.

---

## Ordem de entrega

1. **Envio 1:** Parte A, Parte B, Parte D e o conserto do "Verificar bloqueio".
   Sem mudança de estrutura no banco; no fim, o acerto de fevereiro (A4) com
   backup.
2. **Envio 2:** telas do admin sem banco: 6.1, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10 e a
   origem do W.O. + Restaurar desfazendo W.O. automático (6.9).
3. **Envio 3:** mudanças no banco: 6.3 (colunas da categoria), W.O. justificado
   e lembrete do prazo (6.9).

Cada envio: testes primeiro, teste completo no banco descartável, revisão final
por outro agente e pedido de OK antes de mandar para a main.

## Recomendações que entram com a aprovação deste desenho

- 1 jogo por rodada vale também para o admin (já é assim no app).
- Restaurar desfaz os W.O. automáticos.
- Desafio manual fora da regra: avisos + motivo obrigatório.
- Texto da distância segue o app (posições no momento do desafio), e os
  exemplos 7.4 e 7.5 seguem o cálculo do app.

## "Não usou, recomeça": quem conta como "tinha" (decidido)

Desenho aprovado pelo usuário em 04/12 ("Pode seguir"), com a opção
recomendada abaixo.

- **Escolhida:** quem tinha o ponto azul marcado na rodada, por qualquer
  motivo (2 seguidas, sem adversário ou dado pelo admin). Não usou: a contagem
  recomeça. Não conta como "não usou" quem estava de licença na rodada ou teve
  o jogo de volta da licença (não tinha como usar). A partir de
  fevereiro/2027 o app lê isso do registro da abertura; antes, só existe a
  contagem.
- Como é hoje: só quem chegou a 2 rodadas seguidas. Quem ganhou por "sem
  adversário" ou do admin e não usou não perde a contagem.

As duas opções dão o mesmo acerto de fevereiro (A4).

## Fora do escopo

Itens antigos ainda a tratar depois: recarregar no "Sair", piscar do tema,
faixas escuras, cabeçalho de IP do Traefik, criação de desafio sem checar
licença, estatística "—", `challenge_penalties.applies_to` no banco real, rota
de resultado limpando o acesso, "Outra mudança sem registro" após Modo edição +
licença.
