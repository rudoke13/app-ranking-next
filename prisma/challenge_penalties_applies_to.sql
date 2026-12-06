-- Penalidade extra lançada junto com o resultado: o banco real tinha a tabela
-- challenge_penalties sem a coluna "applies_to" (veio do sistema antigo), e o
-- lançamento de resultado grava essa coluna quando o admin põe uma penalidade.
-- Idempotente. A tabela estava vazia; a segurança por linha (RLS) não muda.

DO $$ BEGIN
  CREATE TYPE public.challenge_penalties_applies_to AS ENUM ('challenger', 'challenged', 'both');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.challenge_penalties
  ADD COLUMN IF NOT EXISTS applies_to public.challenge_penalties_applies_to;

ALTER TABLE public.challenge_penalties ALTER COLUMN applies_to SET NOT NULL;
