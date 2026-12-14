-- Student certificates, round two: parent and teacher requests, class teacher's conduct remark,
-- leaving / fee certificates held back while dues are outstanding (principal can override a leaving one),
-- a public verify link on the QR, achievement certificates, and the principal's signature on the campus.

-- 1. More on each certificate
alter table public.student_certificates drop constraint if exists student_certificates_kind_check;
alter table public.student_certificates add constraint student_certificates_kind_check
  check (kind in ('character', 'leaving', 'fee', 'bonafide', 'birth', 'achievement'));
alter table public.student_certificates
  add column if not exists title text,             -- achievement: "1st Position, Annual Exam 2026"
  add column if not exists remark text,            -- class teacher's conduct remark (character)
  add column if not exists dues_paisa bigint not null default 0,
  add column if not exists override_by uuid references public.profiles(id) on delete set null,
  add column if not exists request_id uuid;

drop policy if exists "families read own certificates" on public.student_certificates;
create policy "families read own certificates" on public.student_certificates for select to authenticated
  using (student_id in (select app.my_students()));

-- 2. Principal's name and signature per campus (the image sits in the public avatars bucket, own folder)
alter table public.campuses
  add column if not exists principal_name text,
  add column if not exists principal_signature_url text;

create or replace function public.set_campus_signature(p_name text, p_url text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_admin() then raise exception 'Only the principal can change this.'; end if;
  update campuses set principal_name = nullif(trim(p_name), ''),
    principal_signature_url = case when p_url is null then principal_signature_url when p_url = '' then null else p_url end
  where id = app.my_campus();
end $$;
revoke all on function public.set_campus_signature(text, text) from public, anon;
grant execute on function public.set_campus_signature(text, text) to authenticated;

-- 3. Requests from parents and teachers
create table if not exists public.certificate_requests (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  kind text not null check (kind in ('character', 'leaving', 'fee', 'bonafide', 'achievement')),
  title text,
  reason text,
  requested_by uuid references public.profiles(id) on delete set null,
  requested_role text,
  teacher_remark text,
  remark_by uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'issued', 'refused')),
  office_note text,
  cert_id uuid references public.student_certificates(id) on delete set null,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists certificate_requests_campus on public.certificate_requests (campus_id, status);
create index if not exists certificate_requests_student on public.certificate_requests (student_id);
alter table public.certificate_requests enable row level security;
drop policy if exists "families read own cert requests" on public.certificate_requests;
create policy "families read own cert requests" on public.certificate_requests for select to authenticated
  using (student_id in (select app.my_students()));
drop policy if exists "staff read cert requests" on public.certificate_requests;
create policy "staff read cert requests" on public.certificate_requests for select to authenticated
  using (campus_id = app.my_campus() and (app.is_accounts() or app.teaches_section(section_id)));
grant select on public.certificate_requests to authenticated;

-- a parent asks for their own child; a teacher for a child in a class they teach; the office for anyone
create or replace function public.request_certificate(p_student uuid, p_kind text, p_reason text default null, p_title text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; v_id uuid; v_role text := app.my_role()::text;
begin
  select id, campus_id, section_id into s from students where id = p_student;
  if s.id is null then raise exception 'Student not found.'; end if;
  if not (p_student in (select app.my_students())
          or (s.campus_id = app.my_campus() and (app.is_accounts() or app.teaches_section(s.section_id)))) then
    raise exception 'You can only ask for your own child or a child in your class.';
  end if;
  if p_kind not in ('character', 'leaving', 'fee', 'bonafide', 'achievement') then raise exception 'Unknown certificate.'; end if;
  if p_kind = 'achievement' and (v_role in ('parent', 'student') or coalesce(trim(p_title), '') = '') then
    raise exception 'Achievement certificates are asked for by teachers, with a title.';
  end if;
  if exists (select 1 from certificate_requests where student_id = p_student and kind = p_kind and status = 'pending' and coalesce(title, '') = coalesce(trim(p_title), '')) then
    raise exception 'This request is already waiting at the office.';
  end if;
  insert into certificate_requests (campus_id, student_id, section_id, kind, title, reason, requested_by, requested_role)
  values (s.campus_id, s.id, s.section_id, p_kind, nullif(trim(p_title), ''), nullif(trim(p_reason), ''), app.me(), v_role)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_certificate(uuid, text, text, text) from public, anon;
grant execute on function public.request_certificate(uuid, text, text, text) to authenticated;

-- the class teacher (or anyone teaching the class, or the principal) writes the conduct remark
create or replace function public.cert_request_remark(p_id uuid, p_remark text)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from certificate_requests where id = p_id;
  if r.id is null or r.campus_id <> app.my_campus() or not (app.is_admin() or app.teaches_section(r.section_id)) then
    raise exception 'Not your class.';
  end if;
  if r.status <> 'pending' then raise exception 'Already decided.'; end if;
  update certificate_requests set teacher_remark = nullif(trim(p_remark), ''), remark_by = app.me() where id = p_id;
end $$;
revoke all on function public.cert_request_remark(uuid, text) from public, anon;
grant execute on function public.cert_request_remark(uuid, text) to authenticated;

create or replace function public.cert_request_refuse(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_accounts() then raise exception 'Only the office can refuse.'; end if;
  update certificate_requests set status = 'refused', office_note = nullif(trim(p_note), ''), decided_by = app.me(), decided_at = now()
   where id = p_id and campus_id = app.my_campus() and status = 'pending';
end $$;
revoke all on function public.cert_request_refuse(uuid, text) from public, anon;
grant execute on function public.cert_request_refuse(uuid, text) to authenticated;

-- 4. Issuing: dues hold back leaving and fee certificates
drop function if exists public.issue_certificate(uuid, text);
create or replace function public.issue_certificate(p_student uuid, p_kind text, p_override boolean default false,
  p_title text default null, p_remark text default null, p_request uuid default null)
returns public.student_certificates language plpgsql security definer set search_path = public as $$
declare s record; c public.student_certificates; n int; v_owed bigint := 0; v_req_id uuid; v_req_title text; v_req_remark text;
begin
  if not coalesce(app.is_accounts(), false) then raise exception 'Only the office can issue certificates.'; end if;
  select st.*, sec.name as sec_name, cl.name as class_name into s from students st
    left join sections sec on sec.id = st.section_id left join classes cl on cl.id = sec.class_id
    where st.id = p_student and st.campus_id = app.my_campus();
  if s.id is null then raise exception 'Student not found.'; end if;
  if p_kind not in ('character', 'leaving', 'fee', 'bonafide', 'birth', 'achievement') then raise exception 'Unknown certificate.'; end if;
  if p_request is not null then
    select id, title, teacher_remark into v_req_id, v_req_title, v_req_remark from certificate_requests where id = p_request and student_id = p_student and status = 'pending';
    if v_req_id is null then raise exception 'This request is no longer waiting.'; end if;
  end if;
  if p_kind = 'achievement' and coalesce(nullif(trim(p_title), ''), v_req_title) is null then raise exception 'Write what the achievement is.'; end if;

  if s.family_id is not null then
    select greatest(0, coalesce(sum(amount_paisa), 0)) into v_owed from ledger_entries where family_id = s.family_id;
  end if;
  if p_kind = 'fee' and v_owed > 0 then
    raise exception 'DUES:% Fee clearance can only be issued once all dues are paid.', v_owed;
  end if;
  if p_kind = 'leaving' and v_owed > 0 then
    if not p_override then raise exception 'DUES:% Dues are outstanding. Collect them first, or the principal can issue it anyway.', v_owed; end if;
    if not app.is_admin() then raise exception 'Only the principal can issue a leaving certificate while dues are outstanding.'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('cert:' || s.campus_id::text));
  select count(*) + 1 into n from student_certificates where campus_id = s.campus_id and extract(year from issued_on) = extract(year from (now() at time zone 'Asia/Karachi'));
  insert into student_certificates (campus_id, student_id, kind, serial_no, snapshot, title, remark, dues_paisa, override_by, request_id)
  values (s.campus_id, s.id, p_kind, upper(left(p_kind, 2)) || '-' || to_char(now() at time zone 'Asia/Karachi', 'YYYY') || '-' || lpad(n::text, 4, '0'),
          jsonb_build_object('class', s.class_name, 'section', s.sec_name, 'status', s.status, 'admitted_on', s.admitted_on, 'left_on', s.left_on, 'reason', s.leave_reason),
          coalesce(nullif(trim(p_title), ''), v_req_title), coalesce(nullif(trim(p_remark), ''), v_req_remark), v_owed,
          case when v_owed > 0 and p_override then app.me() end, p_request)
  returning * into c;
  if p_request is not null then
    update certificate_requests set status = 'issued', cert_id = c.id, decided_by = app.me(), decided_at = now() where id = p_request;
  end if;
  return c;
end $$;
revoke all on function public.issue_certificate(uuid, text, boolean, text, text, uuid) from public, anon;
grant execute on function public.issue_certificate(uuid, text, boolean, text, text, uuid) to authenticated;

-- 5. Anyone holding the paper can check it from the QR (the link carries the certificate's random id)
create or replace function public.verify_certificate(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kind', c.kind, 'title', c.title, 'serial', c.serial_no, 'issued_on', c.issued_on,
    'student', st.full_name, 'father', st.father_name, 'admission_no', st.admission_no,
    'class', trim(coalesce(c.snapshot->>'class', '') || ' ' || coalesce(c.snapshot->>'section', '')),
    'school', sc.name, 'campus', cp.name)
  from student_certificates c
  join students st on st.id = c.student_id
  join campuses cp on cp.id = c.campus_id
  join schools sc on sc.id = cp.school_id
  where c.id = p_id
$$;
revoke all on function public.verify_certificate(uuid) from public;
grant execute on function public.verify_certificate(uuid) to anon, authenticated;
