-- Event Defaults / Event pricing defaults save writes club_event_types.defaults.
-- add-event-type-defaults.sql used deprecated user_is_club_admin() (always false after
-- add-platform-staff-admin-access.sql). Re-point updates at club-scoped grants.

drop policy if exists "club_event_types_update_admin" on public.club_event_types;
create policy "club_event_types_update_admin"
  on public.club_event_types
  for update
  to authenticated
  using (
    public.user_has_club_admin_permission(club_id, 'settings')
    or public.user_has_club_admin_permission(club_id, 'events')
  )
  with check (
    public.user_has_club_admin_permission(club_id, 'settings')
    or public.user_has_club_admin_permission(club_id, 'events')
  );

notify pgrst, 'reload schema';