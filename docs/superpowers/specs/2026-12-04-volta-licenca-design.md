# Volta da licença pelo próprio jogador

Regra decidida pelo usuário em 03/12/2026: "Sua recomendação está boa", e "se ele perde esse desafio ele fica na posição atrás [...] ele não pode perder mais caso perca o jogo". O momento da volta foi confirmado em 04/12/2026 ("Isso mesmo"): a volta acontece sempre na abertura da próxima rodada. As dúvidas da revisão (ponto azul e acesso do adversário; jogador inativado) foram respondidas em 04/12/2026: "Pode ser o A sua recomendação".

## Por quê

- Hoje só a equipe tira a licença (Admin → Usuários). O jogador volta na hora, 1 posição abaixo de onde saiu, e quem estava daquele número para baixo desce 1.
- O clube também aceita outro jeito, que hoje é feito na mão: o jogador volta desafiando quem está na posição dele. O regulamento não descreve nenhum dos dois.
- Nas palavras do usuário: "Essa parte q não tem na regra e precisamos colocar é pq fazemos manualmente, podemos colocar na regra e criar a opção do jogador escolher".

## Metas

1. O jogador de licença marca a volta sozinho, pelo app, escolhendo um dos dois jeitos.
2. A volta acontece na abertura da próxima rodada da categoria, nunca no meio de uma rodada.
3. No jogo de volta, a derrota não faz o jogador cair: ele fica 1 abaixo de onde saiu.
4. O regulamento ganha o item.
5. A volta fica no histórico de ações (6.2), e os jogadores veem o motivo da mudança (1.5).

## Fora do escopo

- A volta feita pela equipe continua como hoje: na hora, 1 abaixo, sem a opção de desafio.
- Entrar em licença pelo app. Continua com a equipe.
- Qualquer outra regra de desafio.

## O que não pode acontecer

- Alguém mudar de posição no meio de uma rodada por causa de uma volta marcada pelo jogador.
- O jogador cair mais de 1 posição abaixo de onde saiu por ter perdido o jogo de volta. A oscilação pelos resultados dos outros e a penalidade de W.O. continuam valendo (R7).
- O adversário ter dois jogos na mesma rodada.
- A volta ser aplicada duas vezes, por exemplo se a rodada for aberta duas vezes ao mesmo tempo.
- A posição mudar sem o registro no histórico, ou o contrário.

## Abordagens consideradas

1. **Dois campos na inscrição do jogador na categoria** (`ranking_memberships`): o jeito escolhido e quando marcou. A abertura da rodada lê os campos e aplica a volta na mesma transação. **Escolhida** (decisão minha; o usuário deixa o "como" comigo). É a menor mudança no banco, e o histórico de ações já guarda o resto.
2. **Tabela nova de pedidos de volta**, como `ranking_removal_requests`. Daria mais código, e o histórico ficaria guardado em dobro com o 6.2.
3. **Não guardar nada e só deixar voltar entre rodadas, na hora.** Rejeitada: o usuário decidiu que a volta acontece na abertura.

## Regras

### R1. Quem marca a volta

- O próprio jogador, na categoria em que está de licença: `is_suspended = true` e `license_position` preenchida.
- No app não existe conta "inativa" separada. "Inativo" em Admin → Usuários quer dizer que o jogador está de licença em todas as categorias, porque inativar coloca todas em licença. **Quem foi inativado também pode marcar a volta sozinho** (decisão do usuário em 04/12: "Pode ser o A"). A equipe vê a volta marcada em Admin → Usuários e pode desfazer antes da abertura. Quem está suspenso sem `license_position` (dado antigo) aparece como "inativo" no Dashboard e não pode marcar a volta.
- Cada categoria tem no máximo uma volta marcada por jogador.
- Até a rodada abrir, ele pode desistir. Para trocar o jeito, desiste e marca de novo.
- A volta marcada some se, antes da abertura, a equipe tirar a licença na mão (ou reativar o jogador), tirar o jogador da categoria ou trocá-lo de categoria.

### R2. Os dois jeitos

- **Abaixo:** volta 1 posição abaixo de onde saiu.
- **Desafio:** volta 1 posição abaixo de onde saiu e já com o jogo de volta marcado contra o jogador logo acima, que está na posição dele.

### R3. Quando vale

- Na **abertura da próxima rodada da categoria**: tanto a abertura sozinha na data (`openDueRounds`) quanto o "Abrir agora" da equipe (`openRoundNow`).
- A volta entra na mesma transação que abre a rodada, só se aquela chamada abriu a rodada de fato (o update condicional mudou 1 linha), e antes de qualquer jogo da rodada.
- Se marcar com uma rodada aberta, espera a próxima. Entre rodadas, espera a que vai abrir. Sem rodada programada, espera até haver uma e ela abrir.
- Exemplo: em dezembro/2026 todas as categorias estão entre rodadas. Quem marcar agora volta em 01/02/2027 às 07:00, na 1ª rodada de 2027 · fevereiro.

### R4. A posição em que volta

- A regra de hoje da volta pela equipe (`reactivateMembership`): volta em `license_position + 1`, no máximo no fim da lista (ativos + 1). Todos daquele número para baixo descem 1, e `license_position` fica vazio.
- **Várias voltas na mesma abertura** (decisão minha):
  - são aplicadas uma por vez: primeiro a menor `license_position`, depois quem marcou antes;
  - cada uma entra em `license_position + 1`. Se esse número já ficou com outra volta desta abertura, entra logo abaixo dela. Quem marcou antes nunca é empurrado para baixo por quem marcou depois;
  - exemplo: A e B saíram em 12º, A marcou antes. A entra em 13º e B em 14º.

### R5. O jogo de volta (jeito "desafio")

- **Adversário:** quem está logo acima dele depois de todas as voltas da abertura (R4). Com uma volta só, é quem está na posição `license_position`, ou seja, "quem está na posição dele". Se ele entrou no fim da lista, o adversário é o último. A distância é sempre 1, e é ela que fica gravada no jogo e na foto de início.
- **Criado sozinho na abertura:**
  - situação "agendado";
  - data "a combinar": `scheduled_for` = hora da abertura, que o app já mostra como "a combinar";
  - rodada: a que abriu (`round_id`);
  - `created_by` = o jogador que volta;
  - posições do momento: ele no novo número, o adversário 1 acima.
- **Marca:** no evento de criação (`challenge_events`, tipo `created`), `license_return: true` e `access: false`. É o mesmo caminho do desafio de acesso, e o cálculo do mês lê esta marca (R7).
- **Sem jogo de volta, só "abaixo", nestes casos.** O jogador recebe um aviso no Dashboard e na notificação:
  - não há ninguém acima dele (lista vazia);
  - quem está logo acima também voltou nesta abertura, ou já tem jogo nesta rodada. Só acontece quando duas voltas caem encostadas.
- **Durante a rodada:**
  - nenhum dos dois pode ter outro jogo nesta rodada, pela regra que já existe ("já tem desafio nesta rodada");
  - **vale também quando o adversário tem ponto azul ou desafio de acesso** (decisão do usuário em 04/12: "Pode ser o A"). Ele não usa o ponto azul ou o acesso nessa rodada. O jogo conta como "foi desafiado" na regra do ponto azul, como qualquer desafio;
  - o jogo de volta vale mesmo na janela do ponto azul, porque é criado pelo app;
  - remarcar e lançar resultado funcionam como em qualquer desafio;
  - o jogador que volta não tem os 5 minutos para cancelar; só a equipe cancela;
  - recusa já não existe no app: o desafio vale sozinho.

### R6. Notificação

- **Para o adversário:** tipo `challenge_received`, que já existe. Não precisa de tipo novo no banco.
  - Título: "Desafio de volta da licença".
  - Texto: "<Nome> voltou da licença e te desafiou. O jogo é a combinar e não pode ser recusado."
- **Para quem volta,** no Dashboard (ver Telas): "Desafio de volta com <Nome> (Nº) · Jogo: a combinar".

### R7. Cálculo do mês

Com a marca `license_return`, o evento do mês ganha um campo, por exemplo `isLicenseReturn`, ao lado do `isAccess`:
- **Vitória de quem volta:** como qualquer vitória. Ele fica com a posição do adversário, e o adversário desce 1.
- **Derrota de quem volta, no placar ou por W.O. dele:** ele não cai pelo jogo e conta como quem não jogou, então oscila pelos resultados dos outros. O adversário conta como quem defendeu e venceu (`markDefenseWin`).
- **W.O. duplo,** inclusive o jogo sem resultado que vira W.O. duplo no Salvar: ninguém cai pelo jogo; os dois oscilam como quem não jogou. A penalidade de W.O. (7.8) continua contando para os dois. Decisão do usuário em 04/12/2026, depois da revisão final ("Pode seguir sua recomendação"): na regra anterior (só o adversário caía 1), quem volta ganhava o lugar sem jogar, e podia ele mesmo lançar o W.O. duplo.
- **O W.O. de quem volta conta** para a regra de W.O. (2 rodadas seguidas ou 3 no ano), e a penalidade de 10 posições vale.
- O limite de 10 posições não se aplica, porque a distância é 1.
- O texto do "Por que mudou?" do jogador que perdeu diz "Perdeu o desafio de volta da licença; não cai por essa derrota", e não "caiu N".

### R8. Registro (6.2 e 1.5)

- Na abertura, a ação `license_off` vai para o registro, com:
  - ator: o próprio jogador;
  - categoria, rodada e as posições que mudaram;
  - detalhes `{ mode: "below" | "challenge", requestedAt, challengeId, byPlayer: true }`.
- **Equipe:** "Licença: Fulano voltou da licença (em 13º) · pedido pelo jogador · desafio de volta #id".
- **Jogadores:** veem os textos do 1.5 que já existem, "Você voltou da licença (em 13º)" e "desceu 1 · volta da licença de um jogador". Como a volta acontece antes da foto de início, esses textos aparecem em "Antes de a rodada começar".
- Marcar e desistir não vão para o registro (decisão minha). Só a volta aplicada muda posição.

### R9. Regulamento

- Novo item **7.10. Volta da licença**, com R2 a R5 e R7 em linguagem simples.
- Ajuste no **3.2**: o jogo de volta não tem os 5 minutos de cancelamento.
- Ajuste no **2.1**: o jogo de volta vale na janela do ponto azul.

## Telas

**Jogador, Dashboard, quadro "O que fazer agora"** da categoria em que está de licença:

```
HOJE                                DEPOIS
O que fazer agora                   O que fazer agora
Você está em licença                Você está em licença (saiu em 12º).
neste ranking.                      [ Voltar da licença ]
```

Ao tocar em "Voltar da licença", abre uma janela:
```
Voltar da licença
Vale a partir da 1ª rodada de 2027 · fevereiro (abre em 01/02).
○ Voltar em 13º (1 abaixo de onde saiu)
○ Desafiar quem estiver em 12º na abertura
   Ganhou: fica em 12º. Perdeu: fica em 13º.
                         [ Cancelar ]  [ Confirmar volta ]
```
- Sem rodada programada, a primeira linha diz "Vale a partir da próxima rodada (ainda sem data)".
- Com uma rodada aberta, diz "Vale a partir da próxima rodada, depois desta".

Depois de confirmar:
```
O que fazer agora
Volta marcada: você entra em 13º quando a rodada abrir (01/02),
com desafio contra quem estiver em 12º.     [ Desistir da volta ]
```
No jeito "abaixo", a mesma frase sem a parte do desafio.

Na abertura, o quadro passa a ser o de jogo marcado, como em qualquer desafio: "Desafio de volta com Fulano (12º) · Jogo: a combinar · prazo dos jogos: 28/02".

**Desafios (cartão do jogo):** um selo "Volta da licença" no jogo de volta, para os dois jogadores e para a equipe.

**Admin → Usuários:** na linha da categoria de quem está de licença com volta marcada, o texto "Volta marcada: abaixo" ou "Volta marcada: desafio" (decisão minha). A equipe sabe o que vai acontecer na abertura e pode tirar a licença na mão, se precisar.

## Banco

- Duas colunas novas em `ranking_memberships`:
  - `return_mode TEXT NULL`, com CHECK (`'below'`, `'challenge'`);
  - `return_requested_at TIMESTAMP(3) NULL`.
- Ficam num arquivo SQL idempotente (`ADD COLUMN IF NOT EXISTS`) e também no `schema.prisma`.
- Em produção, são criadas com o ok do usuário, antes do deploy. A versão no ar não lê essas colunas.
- A tabela já tem RLS ligada.
- Notificação sem tipo novo (R6). Marca do jogo no `challenge_events` (R5). Nenhuma outra mudança no banco.

## Atenção na construção

- **Foto de início:** é tirada no primeiro jogo da rodada (`ensureBaselineSnapshot`). Ela tem que sair depois das voltas, e com hora posterior ao registro da volta, senão o 1.5 põe a volta em "durante a rodada". Tirar a foto depois do commit da abertura resolve: na mesma transação, todas as linhas teriam a mesma hora (`now()`).
- **Notificação:** depois do commit, como nos outros lugares (`createNotification` usa `db`, não a transação).
- **Os dois caminhos de abertura** (`openDueRounds`, `openRoundNow`) passam pela mesma função de aplicar as voltas, dentro da trava por categoria que já existe.
- **Concorrência:** marcar ou desistir enquanto a rodada está abrindo. A abertura trava a categoria; a rota de marcar e desistir precisa usar a mesma trava, para não marcar uma volta que a abertura já não vai ver.
- **Rotas do jogador:** só o próprio jogador, só na categoria em que está de licença, e uma volta marcada por categoria.

## O que fica com quem constrói

- Nomes das rotas e dos campos de detalhe.
- Onde fica a função comum de aplicar a volta, compartilhada com `reactivateMembership` se fizer sentido.
- Textos finos das telas, dentro do sentido acima.
- O jeito de criar o desafio dentro da transação (sem passar pela rota de criação de desafio do jogador).
