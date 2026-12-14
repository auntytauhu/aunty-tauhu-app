-- Payroll (Gaji): owner only. Applied as migration "payroll".
-- pay_staff  : one row per staff member (pay type, rate, usual allowances, bank, phone)
-- pay_marks  : leave / MC / unpaid leave / absent days and salary advances, marked by the owner
-- pay_slips  : one row per staff per month (id = 'YYYY-MM_<staffId>'), OT, allowances, EPF/SOCSO/EIS typed by the owner, paid status
do $$
declare t text;
begin
  foreach t in array array['pay_staff','pay_marks','pay_slips'] loop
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
