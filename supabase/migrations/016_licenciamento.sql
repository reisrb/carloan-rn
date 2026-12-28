-- Licenciamento (annual vehicle licensing fee) per car and year.
-- Single yearly charge: due date derived from the car's plate final
-- (SP calendar), mark paid/undo, real paid amount/date — mirroring
-- the IPVA installments. Run in the Supabase SQL Editor.

create table if not exists public.licensing (
  id           text primary key,
  user_id      uuid references public.profiles(id) on delete cascade not null,
  financing_id text references public.financings(id) on delete cascade not null,
  year         int not null,
  amount       real default 0 not null,
  due_date     float8 not null,
  paid_date    float8,
  paid_amount  real,
  note         text,
  created_at   float8 not null,
  constraint licensing_unique_year_per_car unique (financing_id, year)
);

create index if not exists licensing_financing_idx on public.licensing(financing_id);

alter table public.licensing enable row level security;

create policy "licensing_own_or_shared" on public.licensing
  for select using (auth.uid() = user_id or public.has_access_to_financing(financing_id));
create policy "licensing_modify_own" on public.licensing
  for insert with check (auth.uid() = user_id);
create policy "licensing_update_own" on public.licensing
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "licensing_delete_own" on public.licensing
  for delete using (auth.uid() = user_id);
