# Ranking de meses anteriores (item 2.3 do prompt de ajustes)

Aprovado pelo usuário em 03/12/2026 ("Pode seguir com a A", depois do desenho
mostrado na conversa). Pequena mudança: o servidor já sabe montar o ranking de
um mês passado pelas fotos gravadas; falta abrir para o jogador.

## Por que

O jogador não consegue ver como estava o ranking em meses passados: a escolha
de mês da tela Ranking existe, mas só para admin e colaborador
(`RankingList.tsx`, bloco `canManage`; a rota devolve só o mês pedido para os
outros, `players/route.ts`).

## O que muda

```
Ranking   [Masculino Geral ▾]   [ Atual (fevereiro/2027) ▾ ]
                                  novembro/2026
                                  outubro/2026 …

┌ Ranking de novembro/2026 · posições do fechamento · só consulta ┐
[ Ir para minha posição ]
  1º  Rafael Lima          ▲2
  2º  Bruno Costa          ▼1
 18º  Rodolfo Lelis        ▲1    ← linha do jogador destacada
 25º  Ana Souza            novo
```

- O jogador vê o seletor de mês: "Atual (<mês da rodada aberta>)" primeiro,
  depois os meses passados do mais novo para o mais velho.
- **Meses na lista:** os que têm foto de fim (`snapshot_type = "end"`), hoje de
  fev a nov/2026 (Feminino B desde mar/2026). E set a nov/2025, que não têm
  foto de fim: posições do início do mês seguinte que tiver foto de início,
  com o aviso "estimado: posições do início do mês seguinte". Mesma regra do
  histórico (spec `2026-12-03-historico-jogador-design.md`).
- **Mês passado é só consulta:** sem botão Desafiar e sem contagem regressiva;
  aviso "Ranking de <mês>/<ano> · posições do fechamento · só consulta". O
  olhinho continua abrindo o histórico.
- **Seta por jogador:** variação dentro daquele mês (posição de início →
  posição de fim). Sem posição de início: "novo".
- **Lista:** a que foi gravada, inclusive quem saiu depois (a rota já faz isso).
  Selo de ponto azul: o daquele mês (`blue_point_history`), não o de hoje.
- **Limite conhecido:** o app não guarda quem estava em licença em cada mês. Os
  licenciados aparecem na posição gravada (no fim da lista), sem selo.
- **"Ir para minha posição":** rola até a linha do jogador e a destaca. Aparece
  também no mês atual (decisão minha). Não aparece se o jogador não está na
  lista.
- **Admin e colaborador:** mantêm o seletor e as ferramentas de hoje, e ganham as
  setas e o aviso de "só consulta" nos meses passados.

## Fora do escopo

- Guardar nada novo: as fotos de fim já são gravadas a cada "Salvar" desde
  fev/2026.
- Mudar o cálculo ou dados gravados.

## Regras gerais

As do prompt (acentos, datas, singular/plural, claro/escuro/celular). O
servidor continua recusando desafio em mês que não é o aberto.

## Deixado para quem constrói

- Se a lista de meses do jogador vem na mesma rota (`months`) ou numa nova.
- Testes sem banco para: a lista de meses (com os estimados), a seta e o
  "novo", e a escolha do selo de ponto azul do mês.
