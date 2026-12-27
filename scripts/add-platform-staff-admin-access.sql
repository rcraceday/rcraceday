-- Club-controlled RCRaceday staff admin access (default off, 7-day expiry when enabled).
-- Run after scripts/admin-two-tier-superuser.sql and scripts/create-club-admin-grants.sql.
--
-- Superusers only receive club admin RLS / RPC rights when
-- clubs.platform_staff_admin_expires_at > now().

alter table public.clubs
  add column if not exists platform_staff_admin_expires_at timestamptz,
  add column if not exists platform_staff_admin_enabled_at timestamptz,
  add column if not exists platform_staff_admin_enabled_by uuid references public.profiles (id) on delete set null;

comment on column public.clubs.platform_staff_admin_expires_at is
  'When set and in the future, RCRaceday superusers may use Admin for this club.';
comment on column public.clubs.platform_staff_admin_enabled_at is
  'Last time a club Settings admin enabled staff admin access.';
comment on column public.clubs.platform_staff_admin_enabled_by is
  'Profile id of the club admin who last enabled staff admin access.';

create table if not exists public.club_platform_staff_access_events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  actor_user_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type in ('enabled', 'revoked', 'extended')),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists club_platform_staff_access_events_club_id_idx
  on public.club_platform_staff_access_events (club_id, created_at desc);

alter table public.club_platform_staff_access_events enable row level security;

drop policy if exists "club_platform_staff_access_events_select_settings"
  on public.club_platform_staff_access_events;
create policy "club_platform_staff_access_events_select_settings"
  on public.club_platform_staff_access_events
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'settings'));

create or replace function public.platform_staff_admin_active(p_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.clubs c
    where c.id = p_club_id
      and c.platform_staff_admin_expires_at is not null
      and c.platform_staff_admin_expires_at > now()
  );
$$;

create or replace function public.user_is_platform_staff_for_club(p_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_is_platform_superuser()
    and public.platform_staff_admin_active(p_club_id);
$$;

create or replace function public.user_has_club_admin_permission(
  p_club_id uuid,
  p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_is_platform_staff_for_club(p_club_id)
  or coalesce(
    (
      select (g.permissions ->> p_permission)::boolean
      from public.club_admin_grants g
      where g.club_id = p_club_id
        and g.user_id = auth.uid()
    ),
    false
  );
$$;

create or replace function public.user_has_any_club_admin_access(p_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_is_platform_staff_for_club(p_club_id)
  or exists (
    select 1
    from public.club_admin_grants g
    where g.club_id = p_club_id
      and g.user_id = auth.uid()
      and (
        select bool_or(coalesce((value)::text = 'true', false))
        from jsonb_each_text(g.permissions) as t(key, value)
      )
  );
$$;

-- Global superuser flag (profile updates, etc.) — not club admin data.
create or replace function public.user_is_full_club_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_is_platform_superuser();
$$;

-- Deprecated: do not use for new policies (no club_id). Prefer permission helpers.
create or replace function public.user_is_club_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select false;
$$;

create or replace function public.clubs_protect_platform_staff_access()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    new.platform_staff_admin_expires_at is distinct from old.platform_staff_admin_expires_at
    or new.platform_staff_admin_enabled_at is distinct from old.platform_staff_admin_enabled_at
    or new.platform_staff_admin_enabled_by is distinct from old.platform_staff_admin_enabled_by
  )
  and coalesce(current_setting('app.platform_staff_access_rpc', true), '') <> '1' then
    raise exception 'platform_staff_access_use_rpc';
  end if;
  return new;
end;
$$;

drop trigger if exists clubs_protect_platform_staff_access_trigger on public.clubs;
create trigger clubs_protect_platform_staff_access_trigger
  before update on public.clubs
  for each row
  execute function public.clubs_protect_platform_staff_access();

create or replace function public._platform_staff_access_rpc_begin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('app.platform_staff_access_rpc', '1', true);
end;
$$;

create or replace function public.enable_platform_staff_admin(p_club_id uuid)
returns public.clubs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz := now() + interval '7 days';
  v_club public.clubs;
  v_event text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if not public.user_has_club_admin_permission(p_club_id, 'settings') then
    raise exception 'permission_denied';
  end if;

  perform public._platform_staff_access_rpc_begin();

  v_event := case
    when public.platform_staff_admin_active(p_club_id) then 'extended'
    else 'enabled'
  end;

  update public.clubs
  set
    platform_staff_admin_expires_at = v_expires,
    platform_staff_admin_enabled_at = now(),
    platform_staff_admin_enabled_by = auth.uid()
  where id = p_club_id
  returning * into v_club;

  if not found then
    raise exception 'club_not_found';
  end if;

  insert into public.club_platform_staff_access_events (
    club_id,
    actor_user_id,
    event_type,
    expires_at
  )
  values (p_club_id, auth.uid(), v_event, v_expires);

  return v_club;
end;
$$;

create or replace function public.revoke_platform_staff_admin(p_club_id uuid)
returns public.clubs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club public.clubs;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if not public.user_has_club_admin_permission(p_club_id, 'settings') then
    raise exception 'permission_denied';
  end if;

  perform public._platform_staff_access_rpc_begin();

  update public.clubs
  set
    platform_staff_admin_expires_at = null,
    platform_staff_admin_enabled_at = null,
    platform_staff_admin_enabled_by = null
  where id = p_club_id
  returning * into v_club;

  if not found then
    raise exception 'club_not_found';
  end if;

  insert into public.club_platform_staff_access_events (
    club_id,
    actor_user_id,
    event_type,
    expires_at
  )
  values (p_club_id, auth.uid(), 'revoked', null);

  return v_club;
end;
$$;

revoke all on function public.enable_platform_staff_admin(uuid) from public;
grant execute on function public.enable_platform_staff_admin(uuid) to authenticated;
revoke all on function public.revoke_platform_staff_admin(uuid) from public;
grant execute on function public.revoke_platform_staff_admin(uuid) to authenticated;

-- Caller scope: superuser only when club has enabled access.
create or replace function public.club_admin_grants_caller_scope(p_club_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.user_is_platform_staff_for_club(p_club_id)
     or public.user_has_club_admin_permission(p_club_id, 'settings') then
    return 'full';
  end if;
  if public.user_has_club_admin_permission(p_club_id, 'membership') then
    return 'limited';
  end if;
  return 'none';
end;
$$;

create or replace function public.mark_club_messages_read_for_admin(
  p_club_id uuid,
  p_membership_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer;
begin
  if not public.user_has_club_admin_permission(p_club_id, 'messages') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  update public.club_messages
  set read_by_admin_at = now()
  where club_id = p_club_id
    and membership_id = p_membership_id
    and sender_role = 'member'
    and read_by_admin_at is null;

  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

-- Patch legacy blanket policies (superuser without club consent must not pass).

drop policy if exists "household_memberships_select_club_admin" on public.household_memberships;
create policy "household_memberships_select_club_admin"
  on public.household_memberships
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'membership'));

drop policy if exists "drivers_select_club_admin" on public.drivers;
create policy "drivers_select_club_admin"
  on public.drivers
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'drivers'));

drop policy if exists "club_members_select_club_admin" on public.club_members;
create policy "club_members_select_club_admin"
  on public.club_members
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.household_memberships hm
      where hm.id = club_members.membership_id
        and public.user_has_club_admin_permission(hm.club_id, 'membership')
    )
  );

drop policy if exists "household_memberships_admin_write" on public.household_memberships;
create policy "household_memberships_admin_write"
  on public.household_memberships
  for all
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'membership'))
  with check (public.user_has_club_admin_permission(club_id, 'membership'));

drop policy if exists "club_members_admin_write" on public.club_members;
create policy "club_members_admin_write"
  on public.club_members
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.household_memberships hm
      where hm.id = club_members.membership_id
        and public.user_has_club_admin_permission(hm.club_id, 'membership')
    )
  )
  with check (
    exists (
      select 1
      from public.household_memberships hm
      where hm.id = club_members.membership_id
        and public.user_has_club_admin_permission(hm.club_id, 'membership')
    )
  );

drop policy if exists "drivers_admin_write" on public.drivers;
create policy "drivers_admin_write"
  on public.drivers
  for all
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'drivers'))
  with check (public.user_has_club_admin_permission(club_id, 'drivers'));

drop policy if exists "championships_select_admin" on public.championships;
create policy "championships_select_admin"
  on public.championships
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'championships'));

drop policy if exists "championships_insert_admin" on public.championships;
create policy "championships_insert_admin"
  on public.championships
  for insert
  to authenticated
  with check (public.user_has_club_admin_permission(club_id, 'championships'));

drop policy if exists "championships_update_admin" on public.championships;
create policy "championships_update_admin"
  on public.championships
  for update
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'championships'))
  with check (public.user_has_club_admin_permission(club_id, 'championships'));

drop policy if exists "championships_delete_admin" on public.championships;
create policy "championships_delete_admin"
  on public.championships
  for delete
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'championships'));

drop policy if exists "club_news_select_admin" on public.club_news;
create policy "club_news_select_admin"
  on public.club_news
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'news'));

drop policy if exists "club_news_insert_admin" on public.club_news;
create policy "club_news_insert_admin"
  on public.club_news
  for insert
  to authenticated
  with check (public.user_has_club_admin_permission(club_id, 'news'));

drop policy if exists "club_news_update_admin" on public.club_news;
create policy "club_news_update_admin"
  on public.club_news
  for update
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'news'))
  with check (public.user_has_club_admin_permission(club_id, 'news'));

drop policy if exists "club_news_delete_admin" on public.club_news;
create policy "club_news_delete_admin"
  on public.club_news
  for delete
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'news'));

drop policy if exists "event_results_select_admin" on public.event_results;
create policy "event_results_select_admin"
  on public.event_results
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'archives'));

drop policy if exists "event_results_insert_admin" on public.event_results;
create policy "event_results_insert_admin"
  on public.event_results
  for insert
  to authenticated
  with check (public.user_has_club_admin_permission(club_id, 'archives'));

drop policy if exists "event_results_update_admin" on public.event_results;
create policy "event_results_update_admin"
  on public.event_results
  for update
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'archives'))
  with check (public.user_has_club_admin_permission(club_id, 'archives'));

drop policy if exists "event_results_delete_admin" on public.event_results;
create policy "event_results_delete_admin"
  on public.event_results
  for delete
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'archives'));

-- Re-deploy admin_remove_user_from_club from scripts/admin-remove-user-from-club.sql after this script.