-- Allow profiles.role = 'superuser' (RCRaceday staff). Safe to re-run.
-- Run the full script in Supabase SQL editor (select all → run).

-- 1) Show current role check constraints (for debugging)
select
  con.conname as constraint_name,
  pg_get_constraintdef(con.oid, true) as definition
from pg_constraint con
join pg_class rel on rel.oid = con.conrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public'
  and rel.relname = 'profiles'
  and con.contype = 'c';

-- 2) Drop every CHECK on public.profiles (name may differ from profiles_role_check)
do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'profiles'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', r.conname);
  end loop;
end;
$$;

-- 3) Normalize rows that would block a new check
update public.profiles
set role = 'member'
where role is null
   or trim(role) = ''
   or lower(trim(role)) not in ('member', 'admin', 'superuser');

-- 4) New check (includes superuser; treats null as member on new writes via default)
alter table public.profiles
  alter column role set default 'member';

alter table public.profiles
  add constraint profiles_role_check
  check (lower(trim(role)) in ('member', 'admin', 'superuser'));

comment on column public.profiles.role is
  'member (default), admin (legacy staff), superuser (RCRaceday staff). Club admins use club_admin_grants.';

-- 5) Staff account (info@rcraceday.com) — adjust id if needed
update public.profiles
set role = 'superuser'
where id = '259b4f3f-7fef-4ff0-a07a-50a4ea5b346c'::uuid
   or lower(trim(email)) = lower(trim('info@rcraceday.com'));

select id, email, role, created_at
from public.profiles
where lower(trim(email)) = lower(trim('info@rcraceday.com'));