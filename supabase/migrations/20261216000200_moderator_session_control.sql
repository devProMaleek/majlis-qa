-- KBC pilot: moderators sit with the lecturer, so assigned moderators open and
-- close question time for their own lectures. Organisation admins still can.
-- The function keeps its signature, locking and errors. When another lecture
-- is open, the 23505 error names it in DETAIL (PostgREST returns `details`)
-- if the caller may read that lecture.
create or replace function private.set_session_status(target_session_id uuid, expected_revision integer, desired_status public.session_status)
returns public.lecture_sessions language plpgsql security definer set search_path = '' as $$
declare
  target public.lecture_sessions;
  open_session public.lecture_sessions;
  open_is_public boolean;
begin
  select * into target from public.lecture_sessions where id = target_session_id;
  if not found or not private.can_access_session(target.id) then
    raise exception using errcode = '42501', message = 'Session is not available';
  end if;
  if expected_revision is null or expected_revision < 0 or desired_status is null or desired_status not in ('open', 'closed') then
    raise exception using errcode = '22023', message = 'Invalid session transition';
  end if;
  perform 1 from public.events where id = target.event_id for update;
  select * into target from public.lecture_sessions where id = target_session_id for update;
  if target.revision <> expected_revision then
    raise exception using errcode = '40001', message = 'Session changed; refresh before retrying';
  end if;
  if target.status = desired_status then return target; end if;
  if desired_status = 'open' then
    select s.* into open_session from public.lecture_sessions s
    where s.event_id = target.event_id and s.id <> target.id and s.status = 'open';
    if found then
      -- Name the open lecture only to callers who could read it anyway: it is
      -- public while its event is published, otherwise staff-only.
      select e.published_at is not null into open_is_public from public.events e where e.id = open_session.event_id;
      if open_is_public or private.can_access_session(open_session.id) then
        raise exception using errcode = '23505', message = 'Another session is already open', detail = open_session.title;
      end if;
      raise exception using errcode = '23505', message = 'Another session is already open';
    end if;
  end if;
  update public.lecture_sessions set status = desired_status where id = target_session_id returning * into target;
  return target;
end;
$$;

-- Lets the moderator screen decide what to show; every write is still checked.
create function public.can_moderate_session(target_session_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select private.can_access_session(target_session_id);
$$;

revoke all on function public.can_moderate_session(uuid) from public, anon, authenticated;
grant execute on function public.can_moderate_session(uuid) to authenticated;
