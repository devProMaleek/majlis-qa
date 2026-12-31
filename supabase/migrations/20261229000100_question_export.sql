-- PRD FR-MOD-016: organisation admins and assigned moderators can download an
-- event's questions as a spreadsheet, limited to the lectures they can access,
-- and each download is recorded.

create table public.question_exports (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  event_id uuid not null references public.events(id) on delete cascade,
  -- No foreign key: the record survives the removal of the staff account.
  actor_id uuid not null,
  -- The lectures the file covered. No foreign keys, for the same reason.
  session_ids uuid[] not null,
  question_count integer not null check (question_count > 0),
  created_at timestamptz not null default now()
);
create index question_exports_by_event on public.question_exports (event_id);
create index question_exports_by_organisation on public.question_exports (organisation_id, created_at);
comment on table public.question_exports is
  'Audit trail of question downloads, without question text. Written only by public.export_event_questions; organisation admins read it.';

alter table public.question_exports enable row level security;
revoke all on public.question_exports from public, anon, authenticated;
grant select on public.question_exports to authenticated;
create policy admin_question_exports on public.question_exports for select to authenticated
  using (private.is_organisation_admin(organisation_id));

-- Returns one JSON value rather than rows, because the Data API cuts a set of
-- rows off at its row limit (1,000) without an error.
create function private.export_event_questions(target_event_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target public.events;
  allowed uuid[];
  total integer;
  exported jsonb;
begin
  select array_agg(s.id order by s.position, s.id) into allowed
  from public.lecture_sessions s
  where s.event_id = target_event_id and private.can_access_session(s.id);
  -- The same answer for an unknown event and one the caller has no lecture in.
  if allowed is null then
    raise exception using errcode = '42501', message = 'Event is not available';
  end if;
  select * into target from public.events where id = target_event_id;

  -- One statement, so the count and the questions describe the same moment.
  select count(*), coalesce(
    jsonb_agg(
      jsonb_build_object('lecture', s.title, 'created_at', q.created_at, 'body', q.body, 'status', q.status)
      order by s.position, s.id, q.created_at, q.id
    ),
    '[]'::jsonb
  )
  into total, exported
  from public.questions q
  join public.lecture_sessions s on s.id = q.session_id
  where q.session_id = any(allowed);

  if total > 0 then
    insert into public.question_exports (organisation_id, event_id, actor_id, session_ids, question_count)
    values (target.organisation_id, target.id, (select auth.uid()), allowed, total);
  end if;
  return jsonb_build_object('event_slug', target.slug, 'questions', exported);
end;
$$;

-- PostgREST exposes only this invoker wrapper; the implementation checks access.
create function public.export_event_questions(target_event_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.export_event_questions(target_event_id);
$$;

revoke all on function private.export_event_questions(uuid) from public, anon, authenticated;
revoke all on function public.export_event_questions(uuid) from public, anon, authenticated;
grant execute on function private.export_event_questions(uuid) to authenticated;
grant execute on function public.export_event_questions(uuid) to authenticated;
