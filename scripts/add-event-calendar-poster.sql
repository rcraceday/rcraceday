-- Calendar poster events: show on the club calendar without opening nominations here.
-- Optional link to another club's event page (e.g. state titles hosted elsewhere).

alter table public.events
  add column if not exists is_calendar_poster boolean not null default false;

alter table public.events
  add column if not exists external_event_url text;

comment on column public.events.is_calendar_poster is
  'When true, event appears on calendar/details as informational only; no nominations on this club.';

comment on column public.events.external_event_url is
  'Optional public URL (e.g. host club event page) shown when is_calendar_poster is true.';