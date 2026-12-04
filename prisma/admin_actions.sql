-- Histórico de ações da equipe (6.2) e motivo da mudança de posição (1.5).
-- Spec: docs/superpowers/specs/2026-12-04-historico-acoes-design.md
-- Rodar no Supabase (SQL editor) ANTES de subir o código. A versão antiga do app
-- não lê estas tabelas. Idempotente: pode rodar mais de uma vez sem erro.

-- Uma linha por ação (quem, quando, o quê). Desafio e rodada sem chave
-- estrangeira: o registro de um desafio excluído precisa ficar.
CREATE TABLE IF NOT EXISTS public.admin_actions (
  id             SERIAL PRIMARY KEY,
  created_at     TIMESTAMP(3) NOT NULL DEFAULT now(),
  actor_id       INTEGER,
  action         TEXT NOT NULL,
  ranking_id     INTEGER,
  ranking_ids    INTEGER[] NOT NULL DEFAULT '{}',
  round_month    DATE,
  target_user_id INTEGER,
  challenge_id   INTEGER,
  round_id       INTEGER,
  reason         TEXT,
  details        JSONB,
  undated        BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT admin_actions_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES public.users(id)
    ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT admin_actions_ranking_id_fkey
    FOREIGN KEY (ranking_id) REFERENCES public.rankings(id)
    ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT admin_actions_target_user_id_fkey
    FOREIGN KEY (target_user_id) REFERENCES public.users(id)
    ON DELETE SET NULL ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS admin_actions_created_at_idx
  ON public.admin_actions (created_at);

CREATE INDEX IF NOT EXISTS admin_actions_ranking_id_created_at_idx
  ON public.admin_actions (ranking_id, created_at);

CREATE INDEX IF NOT EXISTS admin_actions_target_user_id_idx
  ON public.admin_actions (target_user_id);

-- Posições que cada ação mudou (vazio = fora da lista ativa: licença, fora
-- da categoria ou ainda não tinha entrado).
CREATE TABLE IF NOT EXISTS public.admin_action_positions (
  id            SERIAL PRIMARY KEY,
  action_id     INTEGER NOT NULL,
  ranking_id    INTEGER NOT NULL,
  user_id       INTEGER NOT NULL,
  from_position INTEGER,
  to_position   INTEGER,
  CONSTRAINT admin_action_positions_action_id_fkey
    FOREIGN KEY (action_id) REFERENCES public.admin_actions(id)
    ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS admin_action_positions_user_id_ranking_id_idx
  ON public.admin_action_positions (user_id, ranking_id);

CREATE INDEX IF NOT EXISTS admin_action_positions_action_id_idx
  ON public.admin_action_positions (action_id);

-- A mesma proteção de todas as outras tabelas do app: RLS ligada e nenhuma
-- política. O Supabase dá à chave pública (anon) acesso a toda tabela nova; sem
-- isto o histórico ficaria aberto pela API. O app entra como dono das tabelas
-- (postgres) e não é afetado.
ALTER TABLE public.admin_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_action_positions ENABLE ROW LEVEL SECURITY;
