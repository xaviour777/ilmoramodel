-- A student's own mobile number (optional; the parent's stays on the family).
alter table public.students add column if not exists phone text;
