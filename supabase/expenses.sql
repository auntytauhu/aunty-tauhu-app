-- Expenses (Belanja): owner only. Applied as migration "expenses".
-- exp_shops   : shops you usually buy from, with their usual items and last price
-- exp_entries : one row per purchase / tapak / booth fee / other expense (amounts in sen)
do $$
declare t text;
begin
  foreach t in array array['exp_shops','exp_entries'] loop
    execute format('create table if not exists public.%I (
      id text primary key,
      data jsonb not null,
      updated_at timestamptz not null default now())', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated
      using (public.my_role() = ''owner'') with check (public.my_role() = ''owner'')', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
