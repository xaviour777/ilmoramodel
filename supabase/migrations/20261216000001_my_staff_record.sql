-- Staff fill their own record (personal, short education, joining date, bank) from My profile.
-- Salary amount and designation stay with the principal / accounts office.
create or replace function public.save_my_staff_details(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := app.me();
  v_campus uuid := app.my_campus();
  v_role text;
  v_pay text := nullif(trim(p->>'pay_mode'), '');
begin
  select role into v_role from profiles where id = v_me;
  if v_me is null or v_role not in ('teacher', 'principal', 'accountant', 'driver') then
    raise exception 'Only staff can fill a staff record.';
  end if;
  if v_pay is not null and v_pay not in ('cash', 'bank', 'jazzcash', 'easypaisa') then
    raise exception 'Pick how you are paid.';
  end if;
  insert into staff_details as d (profile_id, campus_id, cnic, date_of_birth, gender, father_or_husband, marital_status,
      address, emergency_phone, qualification, education, experience, joining_date, pay_mode, bank_name, account_title, account_no, wallet_no, updated_at)
  values (v_me, v_campus,
      nullif(trim(p->>'cnic'), ''), nullif(p->>'date_of_birth', '')::date, nullif(p->>'gender', ''), nullif(trim(p->>'father_or_husband'), ''),
      nullif(p->>'marital_status', ''), nullif(trim(p->>'address'), ''), nullif(trim(p->>'emergency_phone'), ''),
      nullif(trim(p->>'qualification'), ''), nullif(trim(p->>'education'), ''), nullif(trim(p->>'experience'), ''),
      nullif(p->>'joining_date', '')::date, coalesce(v_pay, 'bank'),
      nullif(trim(p->>'bank_name'), ''), nullif(trim(p->>'account_title'), ''), nullif(trim(p->>'account_no'), ''), nullif(trim(p->>'wallet_no'), ''), now())
  on conflict (profile_id) do update set
    cnic = excluded.cnic, date_of_birth = excluded.date_of_birth, gender = excluded.gender,
    father_or_husband = excluded.father_or_husband, marital_status = excluded.marital_status,
    address = excluded.address, emergency_phone = excluded.emergency_phone,
    qualification = excluded.qualification, education = excluded.education, experience = excluded.experience,
    joining_date = excluded.joining_date, pay_mode = coalesce(v_pay, d.pay_mode),
    bank_name = excluded.bank_name, account_title = excluded.account_title,
    account_no = excluded.account_no, wallet_no = excluded.wallet_no, updated_at = now();
end $$;

revoke all on function public.save_my_staff_details(jsonb) from public, anon;
grant execute on function public.save_my_staff_details(jsonb) to authenticated;
