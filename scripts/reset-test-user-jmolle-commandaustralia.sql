-- Reset test account jmolle@commandaustralia.com.au (full wipe).
-- Run in Supabase SQL Editor — paste and run THIS ENTIRE FILE in one go.
--
-- Keeps: clubs, events, other members.
-- Removes: auth user, profile, household_memberships, drivers, nominations, etc.
--
-- For "keep membership row, clear login only", use reset-user-keep-household-membership.sql
-- with the same email instead.

-- ---------------------------------------------------------------------------
-- Preview
-- ---------------------------------------------------------------------------
select id, email, email_confirmed_at, created_at
from auth.users
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));

select id, club_id, email, user_id, membership_type, status
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));

-- ---------------------------------------------------------------------------
-- Wipe (run from begin through commit as one query)
-- ---------------------------------------------------------------------------
begin;

create temp table _reset_user_ids on commit drop as
select distinct uid as user_id
from (
  select u.id as uid
  from auth.users u
  where lower(trim(u.email)) = lower(trim('jmolle@commandaustralia.com.au'))
  union
  select hm.user_id as uid
  from public.household_memberships hm
  where lower(trim(hm.email)) = lower(trim('jmolle@commandaustralia.com.au'))
    and hm.user_id is not null
) s
where uid is not null;

create temp table _reset_memberships on commit drop as
select hm.id as membership_id, hm.club_id, hm.user_id
from public.household_memberships hm
where lower(trim(hm.email)) = lower(trim('jmolle@commandaustralia.com.au'))
   or hm.user_id in (select user_id from _reset_user_ids);

create temp table _reset_driver_ids on commit drop as
select distinct d.id as driver_id
from public.drivers d
where d.membership_id in (select membership_id from _reset_memberships)
   or d.created_by in (select user_id from _reset_user_ids);

delete from public.nomination_entries ne
using public.nominations n
where ne.nomination_id = n.id
  and (
    n.group_id in (select membership_id from _reset_memberships)
    or n.driver_id in (select driver_id from _reset_driver_ids)
  );

delete from public.nominations n
where n.group_id in (select membership_id from _reset_memberships)
   or n.driver_id in (select driver_id from _reset_driver_ids);

delete from public.nomination_credits nc
where nc.group_id in (select membership_id from _reset_memberships);

delete from public.club_messages cm
where cm.membership_id in (select membership_id from _reset_memberships)
   or cm.sender_user_id in (select user_id from _reset_user_ids);

do $$
begin
  if to_regclass('public.nomination_checkouts') is not null then
    delete from public.nomination_checkouts nc
    where nc.group_id in (select membership_id from _reset_memberships)
       or nc.user_id in (select user_id from _reset_user_ids);
  end if;
end $$;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'numbers'
      and column_name = 'driver_id'
  ) then
    update public.numbers num
    set driver_id = null
    where num.driver_id in (select driver_id from _reset_driver_ids);
  end if;
end $$;

delete from public.driver_classes dc
where dc.driver_id in (select driver_id from _reset_driver_ids);

delete from public.club_members cm
where cm.membership_id in (select membership_id from _reset_memberships)
   or cm.driver_id in (select driver_id from _reset_driver_ids);

delete from public.drivers d
where d.id in (select driver_id from _reset_driver_ids);

do $$
begin
  if to_regclass('public.platform_people') is not null then
    delete from public.platform_people pp
    where pp.user_id in (select user_id from _reset_user_ids);
  end if;
  if to_regclass('public.user_transponders') is not null then
    delete from public.user_transponders ut
    where ut.user_id in (select user_id from _reset_user_ids);
  end if;
end $$;

alter table public.club_admin_grants disable trigger club_admin_grants_enforce_trigger;

delete from public.club_admin_grants g
where g.user_id in (select user_id from _reset_user_ids);

delete from public.notifications n
where n.user_id in (select user_id from _reset_user_ids);

delete from public.push_subscriptions ps
where ps.user_id in (select user_id from _reset_user_ids);

delete from public.household_memberships hm
where hm.id in (select membership_id from _reset_memberships);

delete from public.profiles p
where p.id in (select user_id from _reset_user_ids)
   or lower(trim(p.email)) = lower(trim('jmolle@commandaustralia.com.au'));

delete from auth.users u
where u.id in (select user_id from _reset_user_ids)
   or lower(trim(u.email)) = lower(trim('jmolle@commandaustralia.com.au'));

alter table public.club_admin_grants enable trigger club_admin_grants_enforce_trigger;

commit;

-- ---------------------------------------------------------------------------
-- Verify
-- ---------------------------------------------------------------------------
select count(*) as auth_users_remaining
from auth.users
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));

select count(*) as memberships_remaining
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle@commandaustralia.com.au'));