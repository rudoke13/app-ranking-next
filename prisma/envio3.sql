-- Envio 3 dos blocos 6/7: regras da categoria (6.3), W.O. justificado e
-- lembrete do prazo dos jogos (6.9).
-- Spec: docs/superpowers/specs/2026-12-04-blocos-6-7-design.md
-- Rodar no Supabase ANTES de subir o código: o código novo lê estas colunas, e a
-- versão que está no ar não se importa com elas. Idempotente: pode rodar mais de
-- uma vez sem erro. Não cria tabela nova; as tabelas já têm a segurança por
-- linha (RLS) delas, e coluna nova não muda isso.

-- 6.3: regras de cada categoria, editadas em Admin → Configurações → Categorias.
ALTER TABLE public.rankings
  ADD COLUMN IF NOT EXISTS challenge_range INTEGER NOT NULL DEFAULT 10;
ALTER TABLE public.rankings
  ADD COLUMN IF NOT EXISTS has_access_challenge BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.rankings
  ADD COLUMN IF NOT EXISTS access_from_position INTEGER;
ALTER TABLE public.rankings
  ADD COLUMN IF NOT EXISTS in_close_all BOOLEAN NOT NULL DEFAULT false;

-- Valores de hoje (antes fixos no código pelo slug). Só preenche categoria ainda
-- não configurada: rodar de novo não desfaz o que o admin mudou na tela.
UPDATE public.rankings SET has_access_challenge = true, access_from_position = 30, in_close_all = true
  WHERE slug = 'ranking-masculino'
  AND has_access_challenge = false AND access_from_position IS NULL AND in_close_all = false;
UPDATE public.rankings SET has_access_challenge = true, access_from_position = 10, in_close_all = true
  WHERE slug = 'ranking-feminino'
  AND has_access_challenge = false AND access_from_position IS NULL AND in_close_all = false;
UPDATE public.rankings SET has_access_challenge = true, access_from_position = 20, in_close_all = true
  WHERE slug = 'ranking-master-45'
  AND has_access_challenge = false AND access_from_position IS NULL AND in_close_all = false;

-- 6.9: W.O. justificado (atestado), por jogador. Não conta para a penalidade.
ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS challenger_walkover_justified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS challenged_walkover_justified BOOLEAN NOT NULL DEFAULT false;

-- 6.9: lembrete do prazo. Quando o lembrete do jogo saiu (uma vez por jogo).
ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS deadline_reminder_sent_at TIMESTAMP(3);

ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'match_deadline_reminder';
