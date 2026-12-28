-- Plate lookup (Parallelum plates endpoint, called directly from
-- the app — no account, key or backend) cache + monthly quota state.
--
-- Without a token the endpoint allows 5 plate lookups per month
-- (quota counted by the caller's IP; headers X-Plate-Quota-Limit /
-- X-Plate-Quota-Remaining report it). The app records, across
-- devices:
--   plate_lookups — every plate already consulted, with the result
--                   and when; showing it again never calls the API.
--   plate_quota   — last quota reading from the response headers
--                   (limit/remaining, month it belongs to, reset
--                   when known), so the UI can show how many
--                   lookups remain this month, or that the month's
--                   quota is over and when it frees up, instead of
--                   calling the API in vain. It is our bookkeeping:
--                   the real quota is per IP of the device calling.
-- The result is also cached on the car row (plate_lookup) when the
-- car is saved. Run in the Supabase SQL Editor. Until this runs,
-- the lookup still fills the form; it just cannot persist the
-- cache/quota state (discreet setup note, same pattern as
-- 015/016/017). RLS: owner only — cache/quota are personal, shared
-- read-only viewers neither search nor see another user's state.

alter table public.financings
  add column if not exists plate_lookup    jsonb,
  add column if not exists plate_lookup_at float8;

create table if not exists public.plate_lookups (
  user_id      uuid references public.profiles(id) on delete cascade not null,
  plate        text not null,
  result       jsonb not null,
  looked_up_at float8 not null,
  primary key (user_id, plate)
);

alter table public.plate_lookups enable row level security;

create policy "plate_lookups_own" on public.plate_lookups
  for select using (auth.uid() = user_id);
create policy "plate_lookups_insert_own" on public.plate_lookups
  for insert with check (auth.uid() = user_id);
create policy "plate_lookups_update_own" on public.plate_lookups
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "plate_lookups_delete_own" on public.plate_lookups
  for delete using (auth.uid() = user_id);

create table if not exists public.plate_quota (
  user_id         uuid references public.profiles(id) on delete cascade primary key,
  quota_limit     int,
  quota_remaining int,
  quota_month     text,
  resets_at       float8,
  updated_at      float8 not null
);

alter table public.plate_quota enable row level security;

create policy "plate_quota_own" on public.plate_quota
  for select using (auth.uid() = user_id);
create policy "plate_quota_insert_own" on public.plate_quota
  for insert with check (auth.uid() = user_id);
create policy "plate_quota_update_own" on public.plate_quota
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "plate_quota_delete_own" on public.plate_quota
  for delete using (auth.uid() = user_id);
