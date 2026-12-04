# Cores (bloco 5 do prompt de ajustes) — desenho curto

Aprovado pelo usuário em 03/12/2026 ("Pode seguir"), depois de ver o antes e
depois em telas reais (Ranking e Dashboard, claro e escuro, 390px).

## Por quê

O azul do modo claro está escuro demais e o modo escuro é azul-escuro; o
pedido é um claro mais vivo e um escuro preto, com o azul só como destaque.

## Valores

Modo claro
- Azul principal #0B5A78 → #12799F (botões, barra inferior, número da
  posição, linha do gráfico). Texto branco sobre ele: 4,9:1 (mínimo 4,5:1).
- Decisão minha: onde o azul é TEXTO sobre fundo claro (selo "Inscrito",
  textos de destaque), fica o azul atual, mais escuro (#0B5A78).

Modo escuro
- Fundo #000000 (hoje #0F1720).
- Cartões #111111; fundos secundários #161616; bordas #262626.
- Cabeçalho e barra inferior #0A0A0A (hoje #0A2F43 e o cartão azulado).
- Azul só como destaque, #4FB3D9: item ativo do menu (ícone e texto azuis,
  no lugar da caixa branca), número da posição, botões, ponto azul.
- Linha de ponto azul: fundo quase preto (#05090B) com borda azul, sem
  preenchimento azul-petróleo (Ranking e Desafios).
- Decisão minha: textos cinza em cinza neutro (#B8B8B8, 9,5:1 sobre os
  cartões), não mais azulados.
- Vermelho e amarelo dos selos sobre os cartões: 6,5:1 e 11,6:1.

Barra do navegador no celular (theme-color): preta no modo escuro, #12799F no
claro, seguindo o botão de tema do app (não o tema do celular).

## Abordagens

- **Escolhida:** trocar as variáveis de cor do tema (globals.css) e os poucos
  lugares com cor fixa (barra inferior, cabeçalho, linhas do Ranking e cartões
  dos Desafios), usando as variáveis do tema onde der.
- Descartada: um tema novo à parte (arquivo e nomes novos) — mais código para
  o mesmo resultado.

## Fora do escopo

Nenhuma mudança de layout, texto ou regra. Telas do admin só herdam as cores.

## Conferência

Antes de enviar: Dashboard, Ranking, Desafios, Perfil, Histórico, Regras e as
telas do admin, nos dois modos, a 390px, no banco de teste.
