# Regulamento dentro do app (design curto)

Aprovado pelo usuário em 02/12/2026 ("pode seguir sua recomendação").

## Por quê

O jogador precisa achar as regras do ranking sem perguntar ao clube. Item 2 da revisão das telas do jogador.

## O que é

- Página `/regulamento`, só para quem está logado.
- Item **"Regras"** no menu de baixo, entre Desafios e Perfil, com ícone de livro.
- O texto vem do próprio `docs/REGULAMENTO-RANKING.md`, a mesma fonte do PDF. Mudou o arquivo, mudou a página, sem cópia para manter em dia.
- Quem vê o quê:
  - O jogador vê as seções 1 a 7 e a 9.
  - A seção 8 (passo a passo do admin) e a 10 (pontos a confirmar) aparecem só para admin e colaborador.
- Os números das seções e dos itens ficam como no documento, para todos falarem do mesmo "item 7.5".

## Não é

- Não é um editor do regulamento dentro do app. Para mudar, edita-se o arquivo.
- Não guarda versões antigas.

## Abordagens consideradas

Para o link:

- **A, escolhida:** item no menu de baixo. Fica sempre à vista. Para admin, o menu passa a ter 6 itens.
- **B:** ícone no topo, ao lado do sino. É pouco visível.
- **C:** link dentro das telas Ranking e Perfil. Fica escondido.

Para levar o texto até a página. Escolha minha, sem mudança visível para o usuário:

- **Escolhida:** a página lê o `.md` no servidor e mostra com um leitor de markdown pequeno, escrito para o formato do regulamento:
  - títulos;
  - parágrafos;
  - listas, inclusive listas dentro de listas;
  - tabela;
  - negrito.
  - O resultado sai como elementos React, sem HTML cru.
  - O build publicado (`output: "standalone"`) não leva `docs/`. Por isso, `outputFileTracingIncludes` inclui o arquivo na rota.
- **Descartada:** biblioteca de markdown (`react-markdown` + `remark-gfm`). Acrescenta dependências para um único documento cujo formato nós controlamos.
- **Descartada:** copiar o texto para dentro do código. Seriam duas fontes, e com o tempo elas divergem.

## Ajustes no texto do regulamento

Feitos porque o jogador não vê as seções 8 e 10. Mudam só a redação, não a regra:

- A abertura deixa de citar a seção 10. A explicação passa para dentro da própria seção 10.
- O título da seção 9 passa a dizer "Depois que o admin salva o resultado do mês", para não depender da seção 8.

## Para o construtor

- Página com sumário no topo (links para cada seção) e um bloco por seção. O sumário é escolha minha, porque o texto é longo no celular.
- Se o arquivo não for encontrado, a página mostra "Regulamento indisponível no momento" em vez de quebrar.
- A trava de login (`src/proxy.ts`) passa a cobrir `/regulamento`.
