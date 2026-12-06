-- Registro do ponto azul (Envio 1 dos blocos 6/7): o banco real tinha a tabela
-- blue_point_history sem a coluna "reason" (veio do sistema antigo), e o código
-- lê e grava essa coluna. Sem ela, o histórico do jogador não carrega.
-- Idempotente. A tabela já tem a segurança por linha (RLS) ligada; isso não muda.

DO $$ BEGIN
  CREATE TYPE public.blue_point_history_reason AS ENUM ('consecutive_challenges', 'no_reachable_opponent', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.blue_point_history
  ADD COLUMN IF NOT EXISTS reason public.blue_point_history_reason;

-- Registro antigo (sistema anterior), sem motivo conhecido: fica como dado pela administração.
UPDATE public.blue_point_history SET reason = 'manual' WHERE reason IS NULL;

ALTER TABLE public.blue_point_history ALTER COLUMN reason SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS blue_point_history_ranking_id_user_id_month_key_reason_key
  ON public.blue_point_history (ranking_id, user_id, month_key, reason);
