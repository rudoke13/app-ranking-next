# Superpower — Fluxo do mês: Atualizar, Salvar, Restaurar, Fechar

**Arquivos:** `src/lib/domain/round-actions.ts` (banco), `month-ranking.ts`, `month-flow.ts` e `walkover-rules.ts` (regras puras, com testes).
**Regras:** [spec de 02/12/2026](./specs/2026-12-02-ranking-calculo-e-fluxo-design.md) (R1–R8, confirmadas pelo responsável do clube).

## O fluxo na tela do admin

```
Atualizar ranking ──► prévia (nada gravado) ──► Salvar ──► ajustes no Modo edição ──► Fechar mes
                                 │                  │
                              Cancelar          Restaurar (volta ao início do mês e apaga o salvo)
```

| Botão | Rota | Função | Grava? |
|---|---|---|---|
| Atualizar ranking | `POST /api/admin/rankings/[id]/recalculate` | `previewMonth` | Não. Desabilitado com o mês salvo ou com a prévia aberta. |
| Salvar | `POST .../save` `{referenceMonth, expectedOrder}` | `saveMonth` | Sim. Não fecha a rodada. |
| Modo edição → Salvar ordem | `POST .../reorder` | `updateSavedMonthOrder` (depois do Salvar) | Posições + foto `end` no lugar. |
| Restaurar | `POST .../restore` | `restoreMonth` | Posições ← foto `start`; apaga foto `end` e logs do mês. |
| Fechar mes | `POST .../rollover` | `closeMonth` → `rolloverRound` | Fecha a rodada e abre a próxima. Não recalcula. |

**"Mês salvo" = existe foto `end` do mês** (`isMonthSaved`). A API de jogadores devolve `data.month.saved`.

## Snapshots

Tabela `ranking_snapshots`, por mês:
- **`start`** — posições no início do mês. Criada quando o mês recebe o primeiro desafio/resultado (`ensureBaselineSnapshot`, ativos primeiro e suspensos depois) ou, se faltar, no Salvar.
- **`end`** — resultado salvo. `created_at` = hora do Salvar (gravada explicitamente; o `now()` do Postgres é a hora do início da transação).

## O cálculo (`calcularRankingDoMes`, puro)

1. Lista de início = foto `start` + quem entrou no ranking depois (ativo e fora da foto), pela ordem de inscrição.
2. Jogos do mês (`scheduled_for` no mês — R1), de cima para baixo (método de outubro — R2); empate vai para quem começou melhor (R3).
3. Penalidade de W.O. (10 posições, uma vez só — R5): 2 W.O. em rodadas seguidas **ou** 3 W.O. no ano civil (a conta do ano zera ao penalizar). W.O. duplo conta para os dois.
4. Garantia: quem perdeu termina pelo menos em início + 1 (R4). Teto (R4b): quem desafiou e perdeu termina no máximo em início + distância; W.O. duplo no máximo início + 1 (antes da penalidade). Quem foi desafiado e perdeu fica logo atrás de quem venceu (se outros vencedores passam os dois, descem juntos).
   **R4c (vence R4):** quem desafiou e venceu não termina à frente de quem começou à frente do adversário dele, a não ser que esse jogador tenha caído para trás do lugar de início do adversário. Quem desafiou e perdeu (ou fez W.O. duplo) conta pela posição para onde deveria cair (início + distância; início + 1), não pela posição depois da oscilação; quem levou a penalidade conta onde ela o deixou (não é devolvida); os demais, pela lista calculada (regulamento, item 7.5). Por isso um perdedor pode terminar acima do início quando alguém de cima caiu para trás dele (Sergio, Master nov/2026: 16 → 14). Só conta quem venceu vindo de baixo na foto de início. Quem venceu fica na frente de quem perdeu para ele, mesmo quando o R4c traz o perdedor para a frente (salvo vencedor que também perdeu no mês ou levou a penalidade).
5. Suspensos e quem saiu do ranking saem da numeração: ativos 1..K, suspensos depois (R6). **Sem buracos.**

Desafio do mês ainda sem resultado (agendado/aceito) vira **W.O. duplo** no Salvar (R7). Cancelados e recusados ficam de fora.

## Travas

- **Salvar** recusa: mês já salvo; desafios fora da regra (violações); ordem diferente da prévia (`expectedOrder`) — "mudou desde a prévia".
- **Fechar mes** recusa: mês não salvo; algum desafio do mês com `updated_at` depois do Salvar (lista os `#ids`) — use Restaurar, Atualizar e Salvar de novo.
- **Jogador** (R8): com o mês salvo, não cria desafio, não lança resultado, não edita placar e não reagenda naquele mês (`savedMonthBlockReason`). O admin pode.
- Salvar e Restaurar só no mês aberto (`isOpenMonth`). Salvar usa um advisory lock por ranking: no clique duplo, o segundo recusa com "ja foi salvo".
- Fechar mes também recusa desafio do mês criado depois do Salvar ou ainda sem resultado. Com o mês salvo, o admin não apaga nem tira um desafio do mês sem Restaurar; o jogador não remarca para antes do mês.

## Desafio de acesso (R9, R10)

- O desafio guarda no evento `created` (`payload.access`) se era de acesso; o cálculo do mês usa isso, não a marcação atual do jogador (que é apagada quando o resultado é lançado). Desafio antigo sem a marcação usa o cadastro.
- O acesso vale só na rodada em que o jogador entrou: o Fechar mes apaga `is_access_challenge` de quem está na foto `end` do mês fechado. Quem entrou depois do Salvar leva o acesso para a rodada seguinte.
- Quem entra numa categoria com regra de acesso (Masculino Geral 30, Feminino A 10, Master 20), inclusive por troca de categoria, entra com o acesso, se não jogou nela nos últimos 6 meses (`accessOnJoin`). O admin não liga o acesso de quem jogou nela nos últimos 6 meses (`accessToggleBlockReason`, só quando o acesso passa de desligado para ligado). Regras puras em `access-rules.ts`.
- Mês salvo e ainda aberto: o admin não apaga nem tira do mês um desafio sem Restaurar. Mês já fechado: apaga e move como antes.

## `rolloverRound` (usado pelo Fechar mes)

Fecha a rodada-fonte e cria/atualiza a do mês escolhido em "Abrir rodada em" (padrão: mês seguinte), deslocando os horários da rodada anterior. Com `includeAll`, também os três rankings canônicos — cada um precisa estar salvo.

## Ao mexer aqui

- `month-ranking.nov-2026.test.ts` reproduz o novembro/2026 aprovado (Master 45+ e Masculino Geral). Se ele quebrar, a regra mudou.
- Verificação de ponta a ponta: Postgres descartável (Docker) — nunca o `.env` de produção.
- Atestado (W.O. justificado) ainda não existe: `WalkoverEntry.justified` já é respeitado pela regra, falta a tela e a coluna no banco (Parte 2 do spec).
