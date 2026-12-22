create table if not exists public.outlets (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('sale', 'purchase')),
  date date not null,
  cents bigint not null check (cents >= 0),
  supplier_id uuid,
  supplier_name text,
  outlet_id uuid,
  outlet_name text,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transactions_date_idx on public.transactions (date desc);
create index if not exists transactions_owner_id_idx on public.transactions (owner_id);

do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array['outlets', 'suppliers', 'transactions']
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end
$$;

alter table public.outlets enable row level security;
alter table public.suppliers enable row level security;
alter table public.transactions enable row level security;

drop policy if exists "Signed-in users can read all outlets" on public.outlets;
create policy "Signed-in users can read all outlets"
  on public.outlets for select to authenticated using (true);
drop policy if exists "Users can create their own outlets" on public.outlets;
create policy "Users can create their own outlets"
  on public.outlets for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "Users can update their own outlets" on public.outlets;
create policy "Users can update their own outlets"
  on public.outlets for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
drop policy if exists "Users can delete their own outlets" on public.outlets;
create policy "Users can delete their own outlets"
  on public.outlets for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "Signed-in users can read all suppliers" on public.suppliers;
create policy "Signed-in users can read all suppliers"
  on public.suppliers for select to authenticated using (true);
drop policy if exists "Users can create their own suppliers" on public.suppliers;
create policy "Users can create their own suppliers"
  on public.suppliers for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "Users can update their own suppliers" on public.suppliers;
create policy "Users can update their own suppliers"
  on public.suppliers for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
drop policy if exists "Users can delete their own suppliers" on public.suppliers;
create policy "Users can delete their own suppliers"
  on public.suppliers for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "Signed-in users can read all transactions" on public.transactions;
create policy "Signed-in users can read all transactions"
  on public.transactions for select to authenticated using (true);
drop policy if exists "Users can create their own transactions" on public.transactions;
create policy "Users can create their own transactions"
  on public.transactions for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "Users can update their own transactions" on public.transactions;
create policy "Users can update their own transactions"
  on public.transactions for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
drop policy if exists "Users can delete their own transactions" on public.transactions;
create policy "Users can delete their own transactions"
  on public.transactions for delete to authenticated using (owner_id = (select auth.uid()));

grant usage on schema public to authenticated;
revoke all on public.outlets, public.suppliers, public.transactions from anon;
grant select, insert, update, delete on public.outlets to authenticated;
grant select, insert, update, delete on public.suppliers to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
