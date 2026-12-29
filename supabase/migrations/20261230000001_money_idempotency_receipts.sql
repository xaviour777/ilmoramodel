-- Money safety: counter-discount idempotency, unique receipt numbers,
-- a short-lived lock for money jobs, and default counter-discount limits.
--
-- Additive only: nothing is dropped, renamed or rewritten, and no entered
-- data is touched. Safe to run more than once. Run it in the Supabase SQL
-- editor (or `supabase db push`). The app code works before this has run —
-- it falls back to checks in code — but the database guarantees below only
-- exist once this file has been applied, so run it as soon as you can.
--
-- If duplicate receipt numbers already exist, the unique index for receipts
-- is NOT created and this file still succeeds: it raises a notice instead of
-- failing the deploy. Find the duplicates with:
--   select campus_id, receipt_no, count(*) from public.payments
--    where receipt_no is not null and receipt_no <> ''
--    group by campus_id, receipt_no having count(*) > 1;
-- Fix them by hand (payments themselves are never edited by this file),
-- then run this file again to get the index.

-- ---------- 1. Counter discount idempotency ----------
-- The fee-desk form's idempotency key is stored on the discount line, so the
-- same form submitted twice (or retried after the payment half failed) can
-- never give the discount twice. Null for every ordinary charge line.
alter table public.invoice_lines
  add column if not exists idempotency_key text;

comment on column public.invoice_lines.idempotency_key is
  'Set only on counter-discount lines: discount:<fee-desk form key>. Unique, so a retried form never discounts twice.';

create unique index if not exists invoice_lines_idempotency_key_key
  on public.invoice_lines (idempotency_key)
  where idempotency_key is not null;

-- ---------- 2. Receipt numbers unique per campus ----------
-- Challan numbers already have unique (campus_id, challan_no) from the core
-- schema; receipt numbers had no constraint, so two screens could both take
-- the next number. The app now retries with a fresh number on conflict.
do $$
declare dupes int;
begin
  if exists (select 1 from pg_indexes
              where schemaname = 'public' and indexname = 'payments_campus_receipt_no_key') then
    raise notice 'payments_campus_receipt_no_key already exists; nothing to do.';
    return;
  end if;
  select count(*) into dupes from (
    select 1 from public.payments
     where receipt_no is not null and receipt_no <> ''
     group by campus_id, receipt_no having count(*) > 1
  ) d;
  if dupes > 0 then
    raise notice 'SKIPPED unique receipt index: % duplicate (campus_id, receipt_no) groups already exist. See the query at the top of this migration, fix them by hand, then run this file again.', dupes;
    return;
  end if;
  execute 'create unique index payments_campus_receipt_no_key
             on public.payments (campus_id, receipt_no)
             where receipt_no is not null and receipt_no <> ''''';
  raise notice 'Created payments_campus_receipt_no_key.';
end $$;

-- ---------- 3. Challan guards (already in the core schema; re-assert safely) ----------
-- One challan per family per month, and challan numbers unique per campus.
-- Only added if missing AND the existing data has no duplicates; otherwise a
-- notice is raised and nothing fails.
do $$
declare dupes int;
begin
  if not exists (select 1 from pg_indexes where schemaname = 'public'
                  and tablename = 'invoices' and indexdef ilike '%unique%family_id%billing_month%') then
    select count(*) into dupes from (
      select 1 from public.invoices group by family_id, billing_month having count(*) > 1
    ) d;
    if dupes > 0 then
      raise notice 'SKIPPED unique (family_id, billing_month) on invoices: % duplicate groups exist.', dupes;
    else
      execute 'create unique index invoices_family_billing_month_key on public.invoices (family_id, billing_month)';
    end if;
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public'
                  and tablename = 'invoices' and indexdef ilike '%unique%campus_id%challan_no%') then
    select count(*) into dupes from (
      select 1 from public.invoices group by campus_id, challan_no having count(*) > 1
    ) d;
    if dupes > 0 then
      raise notice 'SKIPPED unique (campus_id, challan_no) on invoices: % duplicate groups exist.', dupes;
    else
      execute 'create unique index invoices_campus_challan_no_key on public.invoices (campus_id, challan_no)';
    end if;
  end if;
end $$;

-- ---------- 4. Short-lived lock for money jobs ----------
-- One row = one job running (making a month's challans, saving money for one
-- family). The app claims a row, deletes it when done, and takes over rows
-- older than 3 minutes (the job died). This stops a double tap or two office
-- screens from charging/discounting twice at the same moment.
create table if not exists public.money_locks (
  key text primary key,
  campus_id uuid not null references public.campuses(id) on delete cascade,
  locked_by uuid references public.profiles(id) on delete set null,
  locked_at timestamptz not null default now()
);
alter table public.money_locks enable row level security;
drop policy if exists "accounts use money locks" on public.money_locks;
create policy "accounts use money locks" on public.money_locks for all to authenticated
  using (campus_id = app.my_campus() and app.is_accounts())
  with check (campus_id = app.my_campus() and app.is_accounts());

-- ---------- 5. Default counter-discount limits ----------
-- A counter discount above the limit goes to the owner through the existing
-- approvals flow (kind 'concession') instead of being given straight away.
-- These rows only fill in schools that have no concession limit yet; the
-- owner can change them in Owner -> Settings -> Approval limits (a row with
-- no amount there means every discount needs the owner). The app uses the
-- same defaults in code until this file has run.
do $$
begin
  if to_regclass('public.approval_limits') is null or to_regclass('public.schools') is null then
    raise notice 'approval_limits table not present yet; skipping default discount limits (the app defaults still apply).';
    return;
  end if;
  insert into public.approval_limits (school_id, kind, role, limit_paisa, note)
  select s.id, 'concession', r.role, r.limit_paisa,
         'Default counter-discount limit. Change it in Owner -> Settings -> Approval limits.'
    from public.schools s
    cross join (values ('accountant', 500000), ('principal', 2000000)) as r(role, limit_paisa)
  on conflict (school_id, kind, role) do nothing;
end $$;
