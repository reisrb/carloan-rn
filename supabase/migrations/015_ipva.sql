-- IPVA per car and year, with installments that mirror the financing
-- ones (due date by plate final, mark paid/undo, real paid amount/date).
-- Run in the Supabase SQL Editor.

create table if not exists public.ipva (
  id           text primary key,
  user_id      uuid references public.profiles(id) on delete cascade not null,
  financing_id text references public.financings(id) on delete cascade not null,
  year         int not null,
  total_amount real default 0 not null,
  plate_final  int check (plate_final is null or (plate_final >= 0 and plate_final <= 9)),
  created_at   float8 not null,
  constraint ipva_unique_year_per_car unique (financing_id, year)
);

create index if not exists ipva_financing_idx on public.ipva(financing_id);

alter table public.ipva enable row level security;

create policy "ipva_own_or_shared" on public.ipva
  for select using (auth.uid() = user_id or public.has_access_to_financing(financing_id));
create policy "ipva_modify_own" on public.ipva
  for insert with check (auth.uid() = user_id);
create policy "ipva_update_own" on public.ipva
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ipva_delete_own" on public.ipva
  for delete using (auth.uid() = user_id);

create table if not exists public.ipva_installments (
  id           text primary key,
  user_id      uuid references public.profiles(id) on delete cascade not null,
  ipva_id      text references public.ipva(id) on delete cascade not null,
  financing_id text references public.financings(id) on delete cascade not null,
  number       int not null,
  due_date     float8 not null,
  amount       real default 0 not null,
  paid_date    float8,
  paid_amount  real,
  note         text,
  constraint ipva_installments_unique_number unique (ipva_id, number)
);

create index if not exists ipva_installments_ipva_idx on public.ipva_installments(ipva_id);
create index if not exists ipva_installments_financing_idx on public.ipva_installments(financing_id);

alter table public.ipva_installments enable row level security;

create policy "ipva_installments_own_or_shared" on public.ipva_installments
  for select using (auth.uid() = user_id or public.has_access_to_financing(financing_id));
create policy "ipva_installments_modify_own" on public.ipva_installments
  for insert with check (auth.uid() = user_id);
create policy "ipva_installments_update_own" on public.ipva_installments
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ipva_installments_delete_own" on public.ipva_installments
  for delete using (auth.uid() = user_id);
