-- FIPE reference value per car: the FIPE table version the owner
-- picked for the car, the last fetched table value with its
-- reference month, and the IPVA rate (%) used only for the explicit
-- estimate of years with nothing registered. Estimates are never
-- stored as IPVA records and never touch a registered year.
-- Run in the Supabase SQL Editor. Until this runs, the app keeps
-- the choice in local storage on the device and shows a discreet
-- setup note instead of breaking. RLS already covers financings
-- (owner writes, shared read-only viewers read).

alter table public.financings
  add column if not exists fipe_brand_code      int,
  add column if not exists fipe_model_code      int,
  add column if not exists fipe_year_code       text,
  add column if not exists fipe_code            text,
  add column if not exists fipe_brand_name      text,
  add column if not exists fipe_model_name      text,
  add column if not exists fipe_model_year      int,
  add column if not exists fipe_fuel            text,
  add column if not exists fipe_value           real,
  add column if not exists fipe_reference_month text,
  add column if not exists fipe_updated_at      float8,
  add column if not exists ipva_rate            real;
