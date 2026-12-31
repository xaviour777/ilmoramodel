-- Fee new flow (Shahid, 2026-12-31): Fee Charges / Generate Challan /
-- Submit Fee / Fee Report. Additive and safe to run twice.
-- 1. The four fee heads exist on every campus (amounts stay Admin-set in
--    Fee Charges; nothing is invented here).
insert into public.fee_heads (campus_id, name, priority)
select c.id, h.name, h.priority
from public.campuses c
cross join (values
  ('Monthly School Fee', 10),
  ('Paper Fund', 20),
  ('Exam Fee', 30),
  ('Absent Fine', 40)
) as h(name, priority)
where not exists (
  select 1 from public.fee_heads f
  where f.campus_id = c.id and lower(f.name) like '%' || split_part(lower(h.name), ' ', 1) || '%'
);

-- 2. Bank payments are allowed at Submit Fee (Cash / JazzCash / Easypaisa / Bank).
alter table public.payments drop constraint if exists payments_mode_allowed;
alter table public.payments
  add constraint payments_mode_allowed
  check (mode in ('cash', 'jazzcash', 'easypaisa', 'bank_deposit')) not valid;

-- 3. Report lookups stay fast.
create index if not exists payments_campus_received_idx
  on public.payments (campus_id, received_at desc);
create index if not exists invoices_campus_month_idx
  on public.invoices (campus_id, billing_month);
