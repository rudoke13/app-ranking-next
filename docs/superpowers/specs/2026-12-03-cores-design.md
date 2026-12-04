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

Modo escuro — mudado em 03/12/2026 a pedido do usuário ("Altera para #222222
o tema escuro"), depois de ver o preto e o cinza #444444 no app: fundo cinza
#222222 no lugar do preto, com o mesmo desenho (cartões um pouco mais claros
que o fundo, cabeçalho e barra de baixo um pouco mais escuros).
- Fundo #222222 (antes do bloco 5, #0F1720).
- Cartões #2A2A2A; fundos secundários #2F2F2F; destaque ao passar o dedo
  #333333; bordas #3A3A3A.
- Cabeçalho e barra inferior #1A1A1A (a cor --sidebar do tema; antes #0A2F43
  e o cartão azulado).
- Azul só como destaque, #4FB3D9: item ativo do menu (ícone e texto azuis,
  no lugar da caixa branca), número da posição, botões, ponto azul.
- Linha de ponto azul: fundo mais escuro (#1A2328) com borda azul, sem
  preenchimento azul-petróleo (Ranking e Desafios).
- Decisão minha: textos cinza em cinza neutro (#B8B8B8), não mais azulados.
- Contraste: todo texto (branco, cinza, azul, vermelho e amarelo dos selos)
  fica em 4,5:1 ou mais sobre o fundo, os cartões, as linhas alternadas e as
  barras; o pior caso é o vermelho sobre #333333, 4,55:1.

Barra do navegador no celular (theme-color): #1A1A1A no modo escuro (a mesma
cor do cabeçalho, para não ter emenda no topo), #12799F no claro, seguindo o
botão de tema do app (não o tema do celular).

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
