-- Volta da licença pelo próprio jogador: a volta marcada fica na inscrição até
-- a abertura da próxima rodada da categoria.
-- Spec: docs/superpowers/specs/2026-12-04-volta-licenca-design.md
-- Rodar no Supabase (SQL editor) ANTES de subir o código. A versão que está no
-- ar não lê estas colunas. Idempotente: pode rodar mais de uma vez sem erro.
-- A tabela ranking_memberships já existe com a segurança por linha (RLS) dela;
-- coluna nova não muda isso.

-- "below" = voltar 1 abaixo de onde saiu; "challenge" = voltar desafiando quem
-- estiver na posição de onde saiu. Vazio = nenhuma volta marcada.
ALTER TABLE public.ranking_memberships
  ADD COLUMN IF NOT EXISTS return_mode TEXT
  CONSTRAINT ranking_memberships_return_mode_check CHECK (return_mode IN ('below', 'challenge'));

-- Quando o jogador marcou: desempata duas voltas para a mesma posição.
ALTER TABLE public.ranking_memberships
  ADD COLUMN IF NOT EXISTS return_requested_at TIMESTAMP(3);
