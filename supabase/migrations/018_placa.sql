-- Plate lookup cache per car: the result of the last "Buscar pela
-- placa" (Simples API via the consulta-placa Edge Function), saved
-- with the car so the data — including the FIPE version suggestion
-- (code/name/level exact|probable) — is there without paying for a
-- new query. The suggestion only highlights a version in the FIPE
-- picker; it never replaces a version the owner already chose.
-- Run in the Supabase SQL Editor. Until this runs, the app still
-- fills the form from the lookup, it just cannot keep the result
-- saved with the car (discreet setup note, same pattern as
-- 015/016/017). RLS already covers financings (owner writes,
-- shared read-only viewers read).

alter table public.financings
  add column if not exists plate_lookup    jsonb,
  add column if not exists plate_lookup_at float8;
