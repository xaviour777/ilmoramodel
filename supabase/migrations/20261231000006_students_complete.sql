-- Students complete, part C: guardian/emergency/medical fields, message
-- student/batch links, document verification stamp, and merging a duplicate
-- student record into the real one.
-- Additive only. Safe to run twice. No existing row is changed or deleted by
-- this file itself, and the app keeps working before it runs (new columns are
-- nullable, new message kinds are only widened, merge_students is new).
-- Run in the Supabase SQL editor.

-- ---------- 1. Message kinds: restore what 20261231000004 narrowed away ----------
-- That file replaced the check with only fee_reminder/notice/holiday/homework,
-- which broke receipt, payslip, absent, day_close and flow messages. Restore
-- the full union and add student_update (a message about one child).
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check
  check (kind in ('fee_reminder', 'notice', 'holiday', 'homework',
                  'receipt', 'payslip', 'absent', 'day_close', 'flow',
                  'student_update'));

-- ---------- 2. Student moves: 'status' is a real kind ----------
-- The status-change trigger writes kind 'status'; 20261231000005 rewrote the
-- check without it, so a plain status change would fail. Widen it back.
alter table public.student_moves drop constraint if exists student_moves_kind_check;
alter table public.student_moves add constraint student_moves_kind_check
  check (kind in ('promote', 'conditional', 'detain', 'leave', 'move',
                  'pass_out', 'strike_off', 'rejoin', 'status'));

-- ---------- 3. Students: mother / guardian / emergency / medical ----------
-- Plain nullable text, same style as father_name and phone. The family row
-- stays the fee and login contact; these are per-child details.
alter table public.students
  add column if not exists mother_phone text,
  add column if not exists guardian_name text,
  add column if not exists guardian_phone text,
  add column if not exists guardian_relation text,
  add column if not exists emergency_name text,
  add column if not exists emergency_phone text,
  add column if not exists medical_note text,
  add column if not exists allergy_note text;

-- ---------- 4. Messages: which child, which batch, who queued it ----------
-- student_id is nullable: most messages are to a family, not one child.
-- batch_id groups one send (a class notice, a fee run) so it can be counted,
-- retried or cancelled together. created_by is who queued it (sent_by, which
-- already exists, is who/what actually sent it).
alter table public.messages
  add column if not exists student_id uuid references public.students(id) on delete set null,
  add column if not exists batch_id uuid,
  add column if not exists created_by uuid references public.profiles(id) on delete set null default app.me();
create index if not exists messages_student_created
  on public.messages (student_id, created_at desc) where student_id is not null;
create index if not exists messages_batch
  on public.messages (campus_id, batch_id, created_at) where batch_id is not null;
create index if not exists messages_created_by
  on public.messages (created_by, created_at desc) where created_by is not null;

-- ---------- 5. Student documents: who checked the original, and when ----------
-- `verified` already exists; this stamps it. Old verified rows keep a null
-- stamp rather than inventing a name or a date.
alter table public.student_documents
  add column if not exists verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists verified_at timestamptz;

-- ---------- 6. Merge audit: one row per merge, kept for ever ----------
create table if not exists public.student_merges (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  keep_student_id uuid not null references public.students(id) on delete restrict,
  lose_student_id uuid not null references public.students(id) on delete restrict,
  keep_name text not null,
  lose_name text not null,
  keep_admission_no text,
  lose_admission_no text,
  same_family boolean not null,
  reason text,
  counts jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null default app.me(),
  created_at timestamptz not null default now(),
  check (keep_student_id <> lose_student_id)
);
-- A record can be merged away only once.
create unique index if not exists student_merges_lose_once
  on public.student_merges (lose_student_id);
create index if not exists student_merges_campus_created
  on public.student_merges (campus_id, created_at desc);

alter table public.student_merges enable row level security;
-- Principal/owner of that campus may read the audit. Nobody writes it from
-- the app: only merge_students (security definer) inserts, and rows are
-- never updated or deleted.
drop policy if exists "admin read student merges" on public.student_merges;
create policy "admin read student merges" on public.student_merges for select to authenticated
  using (campus_id = app.my_campus() and app.is_admin());
revoke all on public.student_merges from anon;
revoke insert, update, delete on public.student_merges from authenticated;
grant select on public.student_merges to authenticated;

-- ---------- 7. merge_students(keep, lose, reason) ----------
-- The same child was admitted twice. Everything that belongs to the losing
-- record is moved to the keeper, missing profile fields are copied across,
-- and the loser is marked left with reason 'merged' — never deleted, so its
-- GR number and history stay traceable.
--
-- Money is never touched: families, ledger, invoices, payments and
-- invoice_lines keep pointing where they point. If the two records sit in
-- different families, both families and both balances stay exactly as they
-- are; the office settles any fee side by hand.
--
-- Duplicate rows are deleted only where a unique rule means the keeper
-- already has that exact row (same attendance date, same exam+subject mark,
-- same homework, one van seat, one passport share). The keeper's row wins.
create or replace function public.merge_students(p_keep uuid, p_lose uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  keep_row public.students;
  lose_row public.students;
  n int;
  moved jsonb := '{}'::jsonb;
  dupes jsonb := '{}'::jsonb;
  fk record;
  tids tid[];
  t tid;
  merge_id uuid;
begin
  if p_keep is null or p_lose is null or p_keep = p_lose then
    raise exception 'Choose two different student records to merge.';
  end if;
  if not app.is_admin() then
    raise exception 'Only the principal can merge student records.';
  end if;

  -- Lock both rows (in id order, so two merges cannot deadlock).
  perform 1 from public.students where id in (p_keep, p_lose) order by id for update;
  select * into keep_row from public.students where id = p_keep;
  select * into lose_row from public.students where id = p_lose;
  if keep_row.id is null or lose_row.id is null then
    raise exception 'One of those student records was not found.';
  end if;
  if keep_row.campus_id <> lose_row.campus_id then
    raise exception 'Those records are in different campuses. A merge only works inside one campus.';
  end if;
  if keep_row.campus_id <> app.my_campus() then
    raise exception 'Open that campus first, then merge its records.';
  end if;
  if exists (select 1 from public.student_merges where lose_student_id = p_lose) then
    raise exception '% was already merged into another record.', lose_row.full_name;
  end if;
  if keep_row.status::text <> 'enrolled' and lose_row.status::text = 'enrolled' then
    raise exception '% is studying and % is not. Keep the studying record and merge the other one into it.',
      lose_row.full_name, keep_row.full_name;
  end if;

  -- ---- rows with a unique rule: drop the loser's exact duplicates first ----
  delete from public.attendance a where a.student_id = p_lose
    and exists (select 1 from public.attendance k
                where k.student_id = p_keep and k.date = a.date);
  get diagnostics n = row_count; dupes := dupes || jsonb_build_object('attendance', n);

  delete from public.marks m where m.student_id = p_lose
    and exists (select 1 from public.marks k
                where k.student_id = p_keep and k.exam_id = m.exam_id and k.subject_id = m.subject_id);
  get diagnostics n = row_count; dupes := dupes || jsonb_build_object('marks', n);

  delete from public.homework_submissions h where h.student_id = p_lose
    and exists (select 1 from public.homework_submissions k
                where k.student_id = p_keep and k.homework_id = h.homework_id);
  get diagnostics n = row_count; dupes := dupes || jsonb_build_object('homework_submissions', n);

  -- One van seat and one passport share per student (student_id is the key).
  delete from public.van_students where student_id = p_lose
    and exists (select 1 from public.van_students where student_id = p_keep);
  get diagnostics n = row_count; dupes := dupes || jsonb_build_object('van_students', n);

  if to_regclass('public.passport_shares') is not null then
    delete from public.passport_shares where student_id = p_lose
      and exists (select 1 from public.passport_shares where student_id = p_keep);
    get diagnostics n = row_count; dupes := dupes || jsonb_build_object('passport_shares', n);
  end if;

  if to_regclass('public.trip_near_alerts') is not null then
    delete from public.trip_near_alerts a where a.student_id = p_lose
      and exists (select 1 from public.trip_near_alerts k
                  where k.student_id = p_keep and k.trip_id = a.trip_id);
    get diagnostics n = row_count; dupes := dupes || jsonb_build_object('trip_near_alerts', n);
  end if;

  -- ---- move everything else that belongs to the child ----
  update public.attendance set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('attendance', n);

  update public.marks set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('marks', n);

  update public.homework_submissions set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('homework_submissions', n);

  update public.student_documents set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('student_documents', n);

  update public.student_contacts set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('student_contacts', n);

  update public.student_certificates set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('student_certificates', n);

  update public.certificate_requests set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('certificate_requests', n);

  update public.student_moves set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('student_moves', n);

  update public.behaviour_notes set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('behaviour_notes', n);

  update public.student_leave set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('student_leave', n);

  update public.remedial_students set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('remedial_students', n);

  update public.van_students set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('van_students', n);

  update public.messages set student_id = p_keep where student_id = p_lose;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('messages', n);

  -- Optional/newer tables: move them when they exist in this database.
  if to_regclass('public.admissions') is not null then
    update public.admissions set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('admissions', n);
  end if;
  if to_regclass('public.learning_goals') is not null then
    update public.learning_goals set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('learning_goals', n);
  end if;
  if to_regclass('public.passport_items') is not null then
    update public.passport_items set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('passport_items', n);
  end if;
  if to_regclass('public.passport_shares') is not null then
    update public.passport_shares set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('passport_shares', n);
  end if;
  if to_regclass('public.practice_attempts') is not null then
    update public.practice_attempts set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('practice_attempts', n);
  end if;
  if to_regclass('public.ptm_slots') is not null then
    update public.ptm_slots set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('ptm_slots', n);
  end if;
  if to_regclass('public.trip_events') is not null then
    update public.trip_events set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('trip_events', n);
  end if;
  if to_regclass('public.trip_near_alerts') is not null then
    update public.trip_near_alerts set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('trip_near_alerts', n);
  end if;
  if to_regclass('public.wa_flow_runs') is not null then
    update public.wa_flow_runs set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('wa_flow_runs', n);
  end if;
  if to_regclass('public.signup_requests') is not null then
    update public.signup_requests set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('signup_requests', n);
  end if;
  -- Marks audit trail has no foreign key; move it so the history follows.
  if to_regclass('public.marks_log') is not null then
    update public.marks_log set student_id = p_keep where student_id = p_lose;
    get diagnostics n = row_count; moved := moved || jsonb_build_object('marks_log', n);
  end if;

  -- ---- safety net: any other table that points at a student ----
  -- Covers tables added after this file. Money and the audit itself are
  -- never repointed. A row is deleted only if moving it would break a
  -- unique rule, i.e. the keeper already has that exact row.
  for fk in
    select cl.relname as tbl, a.attname as col
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f'
      and c.confrelid = 'public.students'::regclass
      and array_length(c.conkey, 1) = 1
      and c.conrelid not in ('public.student_merges'::regclass,
                             'public.invoice_lines'::regclass)
  loop
    execute format('select coalesce(array_agg(ctid), ''{}''::tid[]) from public.%I where %I = $1', fk.tbl, fk.col)
      into tids using p_lose;
    foreach t in array tids loop
      begin
        execute format('update public.%I set %I = $1 where ctid = $2', fk.tbl, fk.col)
          using p_keep, t;
        moved := moved || jsonb_build_object(fk.tbl,
          coalesce((moved ->> fk.tbl)::int, 0) + 1);
      exception when unique_violation then
        execute format('delete from public.%I where ctid = $1', fk.tbl) using t;
        dupes := dupes || jsonb_build_object(fk.tbl,
          coalesce((dupes ->> fk.tbl)::int, 0) + 1);
      end;
    end loop;
  end loop;

  -- ---- copy profile fields the keeper is missing (never overwrite) ----
  -- Blank counts as missing. GR number, family and monthly fee are not
  -- copied: the GR is fixed for life, and family/fee are money.
  update public.students k set
    section_id          = coalesce(k.section_id, lose_row.section_id),
    roll_no             = coalesce(nullif(btrim(k.roll_no), ''), lose_row.roll_no),
    gender              = coalesce(nullif(btrim(k.gender), ''), lose_row.gender),
    date_of_birth       = coalesce(k.date_of_birth, lose_row.date_of_birth),
    b_form              = coalesce(nullif(btrim(k.b_form), ''), lose_row.b_form),
    phone               = coalesce(nullif(btrim(k.phone), ''), lose_row.phone),
    father_name         = coalesce(nullif(btrim(k.father_name), ''), lose_row.father_name),
    father_cnic         = coalesce(nullif(btrim(k.father_cnic), ''), lose_row.father_cnic),
    mother_name         = coalesce(nullif(btrim(k.mother_name), ''), lose_row.mother_name),
    mother_phone        = coalesce(nullif(btrim(k.mother_phone), ''), lose_row.mother_phone),
    guardian_name       = coalesce(nullif(btrim(k.guardian_name), ''), lose_row.guardian_name),
    guardian_phone      = coalesce(nullif(btrim(k.guardian_phone), ''), lose_row.guardian_phone),
    guardian_relation   = coalesce(nullif(btrim(k.guardian_relation), ''), lose_row.guardian_relation),
    guardian_occupation = coalesce(nullif(btrim(k.guardian_occupation), ''), lose_row.guardian_occupation),
    emergency_name      = coalesce(nullif(btrim(k.emergency_name), ''), lose_row.emergency_name),
    emergency_phone     = coalesce(nullif(btrim(k.emergency_phone), ''), lose_row.emergency_phone),
    medical_note        = coalesce(nullif(btrim(k.medical_note), ''), lose_row.medical_note),
    allergy_note        = coalesce(nullif(btrim(k.allergy_note), ''), lose_row.allergy_note),
    religion            = coalesce(nullif(btrim(k.religion), ''), lose_row.religion),
    address             = coalesce(nullif(btrim(k.address), ''), lose_row.address),
    photo_url           = coalesce(nullif(btrim(k.photo_url), ''), lose_row.photo_url),
    previous_school     = coalesce(nullif(btrim(k.previous_school), ''), lose_row.previous_school),
    last_class_passed   = coalesce(nullif(btrim(k.last_class_passed), ''), lose_row.last_class_passed),
    blood_group         = coalesce(nullif(btrim(k.blood_group), ''), lose_row.blood_group),
    identification_mark = coalesce(nullif(btrim(k.identification_mark), ''), lose_row.identification_mark),
    disability          = coalesce(nullif(btrim(k.disability), ''), lose_row.disability),
    board_group         = coalesce(nullif(btrim(k.board_group), ''), lose_row.board_group),
    board_reg_no        = coalesce(nullif(btrim(k.board_reg_no), ''), lose_row.board_reg_no),
    legacy_admission_no = coalesce(nullif(btrim(k.legacy_admission_no), ''), lose_row.legacy_admission_no),
    hafiz_quran         = k.hafiz_quran or lose_row.hafiz_quran,
    admitted_on         = least(k.admitted_on, lose_row.admitted_on)
  where k.id = p_keep;

  -- The child's own login follows the keeper, if the keeper has none.
  -- If both have a login, the loser's login stays on the loser (left) record.
  if keep_row.profile_id is null and lose_row.profile_id is not null then
    update public.students set profile_id = null where id = p_lose;
    update public.students set profile_id = lose_row.profile_id where id = p_keep;
    moved := moved || jsonb_build_object('student_login', 1);
  end if;

  -- ---- retire the loser: left, reason 'merged', history kept ----
  -- app.moving stops the status trigger writing its own history row;
  -- the row below is the one history entry for this merge.
  perform set_config('app.moving', '1', true);
  update public.students
     set status = 'left',
         leave_reason = 'merged',
         left_on = coalesce(left_on, (now() at time zone 'Asia/Karachi')::date)
   where id = p_lose;
  insert into public.student_moves
    (campus_id, batch_id, student_id, kind, from_section_id, to_section_id,
     from_roll, to_roll, from_status, to_status, reason, note, effective_on)
  values
    (lose_row.campus_id, gen_random_uuid(), p_keep, 'status',
     lose_row.section_id, keep_row.section_id, lose_row.roll_no, keep_row.roll_no,
     lose_row.status, 'left', 'merged',
     concat_ws(' ', nullif(btrim(coalesce(p_reason, '')), ''),
       case when lose_row.admission_no is not null
            then '(merged record GR ' || lose_row.admission_no || ')' end),
     (now() at time zone 'Asia/Karachi')::date);

  insert into public.student_merges
    (campus_id, keep_student_id, lose_student_id, keep_name, lose_name,
     keep_admission_no, lose_admission_no, same_family, reason, counts)
  values
    (keep_row.campus_id, p_keep, p_lose, keep_row.full_name, lose_row.full_name,
     keep_row.admission_no, lose_row.admission_no,
     keep_row.family_id = lose_row.family_id,
     nullif(btrim(coalesce(p_reason, '')), ''),
     jsonb_build_object('moved', moved, 'duplicates_removed', dupes))
  returning id into merge_id;

  return jsonb_build_object(
    'merge_id', merge_id,
    'same_family', keep_row.family_id = lose_row.family_id,
    'moved', moved,
    'duplicates_removed', dupes);
end $$;
revoke all on function public.merge_students(uuid, uuid, text) from public, anon;
grant execute on function public.merge_students(uuid, uuid, text) to authenticated;
comment on function public.merge_students(uuid, uuid, text) is
  'Merge a duplicate student record into the real one (principal/owner, same campus). Moves attendance, marks, documents, contacts, certificates, moves, behaviour, homework, van seat, leave, remedial and messages; copies missing profile fields; loser becomes left/merged and is never deleted. Families and money are never touched.';
