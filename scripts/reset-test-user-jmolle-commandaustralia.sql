-- Reset test account jmolle@commandaustralia.com.au for a clean signup / welcome-driver retest.
--
-- DEFAULT (below): full wipe — auth user, profile, household_memberships, drivers, etc.
-- Run in Supabase → SQL Editor as postgres (role that can delete auth.users).
--
-- To keep household_membership rows and only clear the login (claim-member flow again), use:
--   scripts/reset-user-keep-household-membership.sql
--   (change the email in that file to jmolle@commandaustralia.com.au)
--
-- ---------------------------------------------------------------------------
-- STEP 1 — Preview (run first)
-- ---------------------------------------------------------------------------
select id, email, email_confirmed_at, created_at
from auth.users
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));

select id, club_id, email, user_id, membership_type, status
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));

select d.id, d.club_id, d.first_name, d.last_name, d.membership_id, d.created_by
from public.drivers d
where d.created_by in (
    select id from auth.users
    where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'))
  )
   or d.membership_id in (
    select hm.id
    from public.household_memberships hm
    where lower(trim(hm.email)) = lower(trim('jmolle@commandaustralia.com.au'))
  );

-- ---------------------------------------------------------------------------
-- STEP 2 — Full wipe (run after preview looks correct)
-- ---------------------------------------------------------------------------
begin;

do $wipe$
declare
  v_email   text := 'jmolle@commandaustralia.com.au';
  v_user_id uuid;
begin
  select u.id
  into v_user_id
  from auth.users u
  where lower(trim(u.email)) = lower(trim(v_email))
  limit 1;

  create temp table _wipe_users on commit drop as
  select u.id as user_id, lower(trim(u.email)) as email
  from auth.users u
  where lower(trim(u.email)) = lower(trim(v_email))
  union
  select p.id, lower(trim(p.email))
  from public.profiles p
  where v_user_id is not null and p.id = v_user_id
     or lower(trim(p.email)) = lower(trim(v_email));

  create temp table _wipe_memberships on commit drop as
  select distinct hm.id as membership_id, hm.club_id, hm.user_id
  from public.household_memberships hm
  where hm.user_id in (select user_id from _wipe_users)
     or lower(trim(hm.email)) = lower(trim(v_email));

  create temp table _wipe_drivers on commit drop as
  select distinct d.id as driver_id
  from public.drivers d
  where d.membership_id in (select membership_id from _wipe_memberships)
     or d.created_by in (select user_id from _wipe_users)
     or (
       to_regclass('public.platform_people') is not null
       and d.platform_person_id in (
         select pp.id
         from public.platform_people pp
         where pp.user_id in (select user_id from _wipe_users)
       )
     )
     or (
       d.membership_id is null
       and d.created_by is null
       and exists (
         select 1
         from _wipe_memberships wm
         where wm.club_id = d.club_id
       )
     );

  if to_regclass('public.nomination_checkouts') is not null then
    delete from public.nomination_checkouts nc
    where nc.group_id in (select membership_id from _wipe_memberships)
       or nc.user_id in (select user_id from _wipe_users);
  end if;

  delete from public.nomination_entries ne
  using public.nominations n
  where ne.nomination_id = n.id
    and (
      n.group_id in (select membership_id from _wipe_memberships)
      or n.driver_id in (select driver_id from _wipe_drivers)
    );

  delete from public.nominations n
  where n.group_id in (select membership_id from _wipe_memberships)
     or n.driver_id in (select driver_id from _wipe_drivers);

  delete from public.nomination_credits nc
  where nc.group_id in (select membership_id from _wipe_memberships);

  delete from public.club_messages cm
  where cm.membership_id in (select membership_id from _wipe_memberships)
     or cm.sender_user_id in (select user_id from _wipe_users);

  if to_regclass('public.driver_profiles') is not null then
    delete from public.driver_profiles dp
    where dp.driver_id in (select driver_id from _wipe_drivers);
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'numbers'
      and column_name = 'driver_id'
  ) then
    update public.numbers num
    set driver_id = null
    where num.driver_id in (select driver_id from _wipe_drivers);
  end if;

  delete from public.driver_classes dc
  where dc.driver_id in (select driver_id from _wipe_drivers);

  delete from public.club_members cm
  where cm.membership_id in (select membership_id from _wipe_memberships)
     or cm.driver_id in (select driver_id from _wipe_drivers);

  delete from public.drivers d
  where d.id in (select driver_id from _wipe_drivers);

  if to_regclass('public.platform_people') is not null then
    delete from public.platform_people pp
    where pp.user_id in (select user_id from _wipe_users);
  end if;

  if to_regclass('public.user_transponders') is not null then
    delete from public.user_transponders ut
    where ut.user_id in (select user_id from _wipe_users);
  end if;

  delete from public.club_admin_grants g
  where g.user_id in (select user_id from _wipe_users);

  delete from public.notifications n
  where n.user_id in (select user_id from _wipe_users);

  delete from public.push_subscriptions ps
  where ps.user_id in (select user_id from _wipe_users);

  delete from public.household_memberships hm
  where hm.id in (select membership_id from _wipe_memberships);

  delete from public.profiles p
  where p.id in (select user_id from _wipe_users)
     or lower(trim(p.email)) = lower(trim(v_email));

  delete from auth.users u
  where u.id in (select user_id from _wipe_users)
     or lower(trim(u.email)) = lower(trim(v_email));

  raise notice 'Reset complete for %', v_email;
end;
$wipe$;

commit;

-- ---------------------------------------------------------------------------
-- STEP 3 — Verify (should be 0 rows)
-- ---------------------------------------------------------------------------
select count(*) as auth_users_remaining
from auth.users
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));

select count(*) as memberships_remaining
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));