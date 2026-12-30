-- Discount system (Shahid, 2026-12-30): class fee bands Play-Class 4 Rs 1,800,
-- Class 5-8 Rs 2,100, Pre-9 + Matric Rs 2,500; a school sibling discount
-- percent with a custom percent per family; a whole-family percent; and a
-- custom need-based fee per child that band changes never overwrite unless
-- the office explicitly ticks that box. Safe to run more than once.
-- The app works before this file runs (Discounts screen shows a notice and
-- challans behave as before); saving discounts needs these columns.

-- 1. School-wide settings: sibling default percent + the three band amounts.
alter table public.campus_settings
  add column if not exists sibling_discount_percent numeric(5,2) not null default 0
    check (sibling_discount_percent >= 0 and sibling_discount_percent <= 100),
  add column if not exists fee_band_low_paisa bigint not null default 180000 check (fee_band_low_paisa >= 0),
  add column if not exists fee_band_mid_paisa bigint not null default 210000 check (fee_band_mid_paisa >= 0),
  add column if not exists fee_band_high_paisa bigint not null default 250000 check (fee_band_high_paisa >= 0);
comment on column public.campus_settings.sibling_discount_percent is
  'Default sibling discount percent (second child onwards). A family override wins over this.';
comment on column public.campus_settings.fee_band_low_paisa is 'Monthly fee band: Play to Class 4.';
comment on column public.campus_settings.fee_band_mid_paisa is 'Monthly fee band: Class 5 to 8.';
comment on column public.campus_settings.fee_band_high_paisa is 'Monthly fee band: Pre-9 and Matric.';

-- 2. Per family: custom sibling percent (null = school default), whole-family
-- percent off what is left after the sibling discount, and why.
alter table public.families
  add column if not exists sibling_discount_percent numeric(5,2)
    check (sibling_discount_percent is null or (sibling_discount_percent >= 0 and sibling_discount_percent <= 100)),
  add column if not exists family_discount_percent numeric(5,2) not null default 0
    check (family_discount_percent >= 0 and family_discount_percent <= 100),
  add column if not exists discount_reason text,
  add column if not exists discount_set_by uuid references public.profiles(id) on delete set null,
  add column if not exists discount_set_at timestamptz;
comment on column public.families.sibling_discount_percent is
  'Custom sibling percent for this family only. Null means use the school default.';
comment on column public.families.family_discount_percent is
  'Whole-family percent off the monthly fee left after the sibling discount. Custom-fee children are not discounted again.';

-- 3. Per child: a custom need-based fee. The amount itself stays in
-- students.monthly_fee_paisa (the field challans already use); this flag marks
-- it as agreed for this child, so applying class bands preserves it.
alter table public.students
  add column if not exists custom_fee boolean not null default false,
  add column if not exists custom_fee_reason text;
comment on column public.students.custom_fee is
  'True when monthly_fee_paisa is an agreed need-based fee for this child. Band applies preserve it; no percent discount is taken off it.';

-- 4. Audit trail: who changed which fee or discount, and what it was.
create table if not exists public.fee_discount_audit (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text,
  action text not null,
  detail text not null,
  family_id uuid references public.families(id) on delete set null,
  student_id uuid references public.students(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists fee_discount_audit_campus_created
  on public.fee_discount_audit (campus_id, created_at desc);
alter table public.fee_discount_audit enable row level security;
drop policy if exists "accounts use fee discount audit" on public.fee_discount_audit;
create policy "accounts use fee discount audit" on public.fee_discount_audit for all to authenticated
  using (campus_id = app.my_campus() and app.is_accounts())
  with check (campus_id = app.my_campus() and app.is_accounts());
