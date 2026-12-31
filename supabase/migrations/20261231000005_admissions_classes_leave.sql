-- Admissions online form + documents, subject teachers, promotion, student leave.
-- Additive only. Safe to run twice. No existing row is changed or deleted.
-- Run in the Supabase SQL editor. The app keeps working before this file runs:
-- the online form and the leave queue show a plain notice until then.

-- ---------- 1. Admissions: columns the online form writes ----------
-- (Repeated with "if not exists": some were added by earlier files.)
alter table public.admissions
  add column if not exists source text,
  add column if not exists enquiry_ref text,
  add column if not exists student_phone text,
  add column if not exists date_of_birth date,
  add column if not exists gender text,
  add column if not exists b_form text,
  add column if not exists father_cnic text,
  add column if not exists address text,
  add column if not exists previous_school text,
  add column if not exists last_class_passed text,
  add column if not exists photo_url text,
  add column if not exists reminder_phone text,
  add column if not exists reminder_channel text;
create unique index if not exists admissions_enquiry_ref
  on public.admissions (enquiry_ref) where enquiry_ref is not null;
create index if not exists admissions_campus_status_created
  on public.admissions (campus_id, status, created_at desc);

-- Flood guard for the public form (no names or numbers kept here).
create table if not exists public.site_enquiry_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  school_id uuid not null,
  ip_hash text,
  phone_hash text
);
create index if not exists site_enquiry_log_ip on public.site_enquiry_log (ip_hash, at);
create index if not exists site_enquiry_log_phone on public.site_enquiry_log (phone_hash, at);
alter table public.site_enquiry_log enable row level security;  -- no policies: only the function below

-- The school for a web address: its own domain, or a domain of its live website.
create or replace function app.school_for_domain(p_domain text) returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from public.schools s
  where s.status in ('active', 'trial')
    and (s.custom_domain = lower(split_part(coalesce(p_domain, ''), ':', 1))
      or exists (select 1 from public.school_sites st
                 where st.school_id = s.id
                   and lower(split_part(coalesce(p_domain, ''), ':', 1)) = any (st.domains)))
  limit 1
$$;
revoke all on function app.school_for_domain(text) from public, anon, authenticated;

-- What the public admission form needs for one web address: campuses and classes.
create or replace function public.public_admission_info(p_domain text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('school', s.name,
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'classes', coalesce((
        select jsonb_agg(jsonb_build_object('id', cl.id, 'name', cl.name) order by cl.sort, cl.name)
        from classes cl where cl.campus_id = c.id), '[]'::jsonb))
        order by c.created_at) from campuses c where c.school_id = s.id), '[]'::jsonb))
  from schools s
  where s.id = app.school_for_domain(p_domain)
  limit 1
$$;
revoke all on function public.public_admission_info(text) from public;
grant execute on function public.public_admission_info(text) to anon, authenticated;

-- A parent applies online. The application lands in Admissions as 'inquiry'
-- with source 'online', ready for the existing entry-test / admit flow.
-- At most 5 per connection per hour and 3 per phone number per day.
create or replace function public.public_admission_submit(
  p_domain text, p_campus uuid, p_class uuid, p_child text, p_guardian text, p_phone text,
  p_student_phone text, p_dob date, p_gender text, p_previous_school text, p_note text, p_ip text
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  sch uuid; mob text; ref text;
  ip text := md5(coalesce(p_ip, '') || ':apply'); ph text;
  child text := btrim(coalesce(p_child, ''));
  guardian text := btrim(coalesce(p_guardian, ''));
  note text := btrim(coalesce(p_note, ''));
begin
  sch := app.school_for_domain(p_domain);
  if sch is null then return jsonb_build_object('error', 'site'); end if;
  if not exists (select 1 from campuses c where c.id = p_campus and c.school_id = sch) then
    return jsonb_build_object('error', 'campus');
  end if;
  if p_class is null or not exists (select 1 from classes cl where cl.id = p_class and cl.campus_id = p_campus) then
    return jsonb_build_object('error', 'class');
  end if;
  if length(child) < 2 or length(child) > 80 or length(guardian) < 2 or length(guardian) > 80 then
    return jsonb_build_object('error', 'name');
  end if;
  mob := app.mobile_pk(p_phone);
  if mob is null then return jsonb_build_object('error', 'phone'); end if;
  if p_dob is not null and (p_dob > (now() at time zone 'Asia/Karachi')::date
      or p_dob < (now() at time zone 'Asia/Karachi')::date - interval '25 years') then
    return jsonb_build_object('error', 'dob');
  end if;
  if length(note) > 600 or length(coalesce(p_previous_school, '')) > 120 then
    return jsonb_build_object('error', 'message');
  end if;
  -- the same child, same phone, still waiting: do not make a second copy
  if exists (select 1 from admissions a
             where a.campus_id = p_campus and a.status in ('inquiry', 'test', 'offered')
               and app.mobile_pk(a.phone) = mob and lower(btrim(a.child_name)) = lower(child)) then
    return jsonb_build_object('error', 'already');
  end if;
  ph := md5(mob || ':apply');
  if (select count(*) from site_enquiry_log where ip_hash = ip and at > now() - interval '1 hour') >= 5
     or (select count(*) from site_enquiry_log where phone_hash = ph and at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('error', 'busy');
  end if;
  insert into site_enquiry_log (school_id, ip_hash, phone_hash) values (sch, ip, ph);
  ref := 'AD-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
  insert into admissions (campus_id, child_name, guardian_name, phone, student_phone,
      applying_class_id, status, notes, source, enquiry_ref, date_of_birth, gender,
      previous_school, reminder_phone, reminder_channel)
  values (p_campus, child, guardian, '0' || substr(mob, 3),
      nullif(btrim(coalesce(p_student_phone, '')), ''), p_class, 'inquiry',
      concat_ws(E'\n', 'Online admission form · ref ' || ref, nullif(note, '')),
      'online', ref, p_dob,
      case when lower(btrim(coalesce(p_gender, ''))) in ('male', 'female')
           then lower(btrim(p_gender)) end,
      nullif(left(btrim(coalesce(p_previous_school, '')), 120), ''), mob, 'whatsapp');
  return jsonb_build_object('ok', true, 'ref', ref);
end $$;
revoke all on function public.public_admission_submit(text, uuid, uuid, text, text, text, text, date, text, text, text, text) from public;
grant execute on function public.public_admission_submit(text, uuid, uuid, text, text, text, text, date, text, text, text, text) to anon, authenticated;

-- ---------- 2. Student documents: B-form, father's CNIC, previous result ----------
-- The table and the private "student-docs" bucket already exist
-- (20261130000002). This only adds a lookup index for the missing list.
create index if not exists student_documents_student_kind
  on public.student_documents (student_id, kind);

-- ---------- 3. Subject teacher allocation per section ----------
-- section_subjects already holds one teacher per subject per section.
create index if not exists section_subjects_teacher
  on public.section_subjects (teacher_id) where teacher_id is not null;

-- ---------- 4. Promotion history ----------
-- The promotion screen also records 'pass_out'; the student page records
-- 'strike_off' and 'rejoin'. The old check rejected all three, which failed
-- the whole batch. Widen the check; no row changes.
alter table public.student_moves drop constraint if exists student_moves_kind_check;
alter table public.student_moves add constraint student_moves_kind_check
  check (kind in ('promote', 'conditional', 'detain', 'leave', 'move', 'pass_out', 'strike_off', 'rejoin'));
create index if not exists student_moves_student_created
  on public.student_moves (student_id, created_at desc);

-- ---------- 5. Student leave: principal / Admin decides, attendance shows L ----------
-- Parents and students already ask from their app (student_leave, 20261119000002).
-- Admin is the accountant role in the database, so let the office read and
-- decide too, not only the principal and the class teacher.
drop policy if exists "staff read leave" on public.student_leave;
create policy "staff read leave" on public.student_leave for select to authenticated
  using (campus_id = app.my_campus()
         and (app.is_admin() or app.is_accounts() or app.teaches_section(section_id)));
drop policy if exists "staff decide leave" on public.student_leave;
create policy "staff decide leave" on public.student_leave for update to authenticated
  using (campus_id = app.my_campus()
         and (app.is_admin() or app.is_accounts() or app.teaches_section(section_id)))
  with check (campus_id = app.my_campus()
         and (app.is_admin() or app.is_accounts() or app.teaches_section(section_id)));

-- When the office approves leave, it writes the 'leave' (L) attendance rows.
-- Teachers keep their own-section rule; this adds the office for L rows only.
drop policy if exists "office mark leave attendance" on public.attendance;
create policy "office mark leave attendance" on public.attendance for insert to authenticated
  with check (campus_id = app.my_campus() and app.is_accounts() and status = 'leave');
drop policy if exists "office fix leave attendance" on public.attendance;
create policy "office fix leave attendance" on public.attendance for update to authenticated
  using (campus_id = app.my_campus() and app.is_accounts())
  with check (campus_id = app.my_campus() and app.is_accounts() and status = 'leave');

-- Approve or refuse. Approving marks every school day (Mon-Sat) in the range
-- as leave (L): a day already marked absent or late becomes L, a day the
-- child was present stays present, and an unmarked day gets an L row.
-- Refusing changes no attendance.
create or replace function public.decide_student_leave(p_id uuid, p_status text) returns void
language plpgsql security invoker set search_path = public as $$
declare r record; d date;
begin
  if p_status not in ('approved', 'rejected') then raise exception 'Choose approve or refuse.'; end if;
  update student_leave set status = p_status, decided_by = app.me(), decided_at = now()
   where id = p_id and status = 'pending' returning * into r;
  if r.id is null then raise exception 'This request was already decided.'; end if;
  if p_status = 'approved' and r.section_id is not null then
    for d in select generate_series(r.from_on, r.to_on, interval '1 day')::date loop
      if extract(isodow from d) <= 6 then
        insert into attendance (campus_id, section_id, student_id, date, status, note, marked_by, marked_at)
        values (r.campus_id, r.section_id, r.student_id, d, 'leave', 'Approved leave', app.me(), now())
        on conflict (student_id, date) do update
          set status = 'leave', note = 'Approved leave', marked_by = app.me(), marked_at = now()
          where attendance.status in ('absent', 'late', 'leave');
      end if;
    end loop;
  end if;
end $$;
revoke all on function public.decide_student_leave(uuid, text) from public, anon;
grant execute on function public.decide_student_leave(uuid, text) to authenticated;
