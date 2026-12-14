-- Attendee lookups (PRD FR-QST-001 to FR-QST-003) and short typed addresses
-- such as /kbc. Short codes are set by reviewed setup SQL; staff have no
-- column grant for them.
alter table public.events add column short_code text unique check (
  short_code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  and char_length(short_code) <= 40
  and short_code not in ('auth', 'staff', 'preview', 'e', 'api')
);

-- The published event and its open session, or null. Invoker rights: RLS
-- decides what is visible, and the explicit publication check keeps staff
-- from seeing their unpublished events through this attendee lookup.
create function public.attendee_event_state(organisation_slug text, event_slug text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'event', jsonb_build_object('id', e.id, 'name', e.name, 'description', e.description),
    'session', (
      select jsonb_build_object('id', s.id, 'title', s.title, 'lecturer_name', s.lecturer_name)
      from public.lecture_sessions s
      where s.event_id = e.id and s.status = 'open'
    )
  )
  from public.events e
  join public.organisations o on o.id = e.organisation_id
  where o.slug = attendee_event_state.organisation_slug
    and e.slug = attendee_event_state.event_slug
    and e.published_at is not null;
$$;

create function public.resolve_short_code(code text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('organisation_slug', o.slug, 'event_slug', e.slug)
  from public.events e
  join public.organisations o on o.id = e.organisation_id
  where e.short_code = lower(btrim(resolve_short_code.code))
    and e.published_at is not null;
$$;

revoke all on function public.attendee_event_state(text, text) from public, anon, authenticated;
revoke all on function public.resolve_short_code(text) from public, anon, authenticated;
grant execute on function public.attendee_event_state(text, text) to anon, authenticated;
grant execute on function public.resolve_short_code(text) to anon, authenticated;
