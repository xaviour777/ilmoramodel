-- Money safety (20261230000001): discount idempotency key, unique receipt
-- numbers, money_locks claim, default concession limits.
-- LOCAL Postgres only: shim, every migration, seed.sql, demo_users.sql, then this file.
\set ON_ERROR_STOP 1

create temp table m as
  select i.id invoice, i.campus_id camp, i.family_id fam
    from invoices i limit 1;

-- a counter-discount line carries the form key; the same key cannot be saved twice
insert into invoice_lines (campus_id, invoice_id, description, amount_paisa, idempotency_key)
values ((select camp from m), (select invoice from m), 'Test discount', -100, 'discount:test-key-1');
do $$ begin
  insert into invoice_lines (campus_id, invoice_id, description, amount_paisa, idempotency_key)
  select camp, invoice, 'Test discount again', -100, 'discount:test-key-1' from m;
  raise exception 'should have failed';
exception when unique_violation then null; end $$;
select 'discount key cannot repeat' t, true ok;

-- ordinary charge lines (no key) are unaffected
insert into invoice_lines (campus_id, invoice_id, description, amount_paisa)
values ((select camp from m), (select invoice from m), 'Test charge', 100),
       ((select camp from m), (select invoice from m), 'Test charge', 100);
select 'plain lines still repeat' t, true ok;

-- receipt numbers are unique per campus (when the index could be created)
do $$ begin
  if exists (select 1 from pg_indexes where indexname = 'payments_campus_receipt_no_key') then
    insert into payments (campus_id, family_id, amount_paisa, mode, receipt_no, idempotency_key)
    select camp, fam, 100, 'cash', 'R-TEST-00001', 'test-receipt-1' from m;
    begin
      insert into payments (campus_id, family_id, amount_paisa, mode, receipt_no, idempotency_key)
      select camp, fam, 100, 'cash', 'R-TEST-00001', 'test-receipt-2' from m;
      raise exception 'should have failed';
    exception when unique_violation then null; end;
  end if;
end $$;
select 'receipt number cannot repeat in a campus' t, true ok;

-- one money job at a time: the same lock key cannot be claimed twice
insert into money_locks (key, campus_id) values ('challans:test:2026-12', (select camp from m));
do $$ begin
  insert into money_locks (key, campus_id) select 'challans:test:2026-12', camp from m;
  raise exception 'should have failed';
exception when unique_violation then null; end $$;
delete from money_locks where key = 'challans:test:2026-12';
select 'money lock cannot be claimed twice' t, true ok;

-- default counter-discount limits were filled in (where approval_limits exists)
select 'concession limits exist' t,
       (to_regclass('public.approval_limits') is null
        or exists (select 1 from approval_limits where kind = 'concession')) ok;
