-- Fixed amount discounts (Shahid, 2026-12-30): percent ke elawa fixed Rs
-- amount bhi. Sibling discount: percent OR fixed Rs off each extra child.
-- Family discount: percent OR fixed Rs off the family total each month.
-- Safe to run more than once. The app works before this file runs: percent
-- discounts keep working and saving a fixed amount shows a clear message
-- naming this file. Nothing already saved is changed by running it.

-- 1. School-wide sibling rule: mode plus the fixed amount. The existing
-- sibling_discount_percent column keeps the percent value.
alter table public.campus_settings
  add column if not exists sibling_discount_mode text not null default 'percent'
    check (sibling_discount_mode in ('percent', 'fixed')),
  add column if not exists sibling_discount_fixed_paisa bigint not null default 0
    check (sibling_discount_fixed_paisa >= 0);
comment on column public.campus_settings.sibling_discount_mode is
  'School sibling discount kind: percent, or fixed Rs off each extra child.';
comment on column public.campus_settings.sibling_discount_fixed_paisa is
  'Fixed sibling discount per extra child, used when sibling_discount_mode is fixed.';

-- 2. Per family: sibling rule override (null mode = school default) and the
-- whole-family rule. Existing percent columns keep their values.
alter table public.families
  add column if not exists sibling_discount_mode text
    check (sibling_discount_mode is null or sibling_discount_mode in ('percent', 'fixed')),
  add column if not exists sibling_discount_fixed_paisa bigint
    check (sibling_discount_fixed_paisa is null or sibling_discount_fixed_paisa >= 0),
  add column if not exists family_discount_mode text not null default 'percent'
    check (family_discount_mode in ('percent', 'fixed')),
  add column if not exists family_discount_fixed_paisa bigint not null default 0
    check (family_discount_fixed_paisa >= 0);
comment on column public.families.sibling_discount_mode is
  'Custom sibling discount kind for this family. Null means use the school default.';
comment on column public.families.sibling_discount_fixed_paisa is
  'Fixed sibling discount per extra child for this family, when the mode is fixed.';
comment on column public.families.family_discount_mode is
  'Whole-family discount kind: percent off what is left, or fixed Rs off the family total each month.';
comment on column public.families.family_discount_fixed_paisa is
  'Fixed family discount per month, used when family_discount_mode is fixed. Capped at what the family owes.';
