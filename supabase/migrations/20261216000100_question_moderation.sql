-- PRD section 9, FR-MOD-014 and FR-MOD-015: a question's status changes only
-- along the section 9 table, with a revision check so concurrent moderators
-- never silently overwrite each other, and every accepted change is recorded
-- with the staff member who made it.

create table public.question_activity (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  session_id uuid not null,
  question_id uuid not null references public.questions(id) on delete cascade,
  -- No foreign key: the record survives the removal of the staff account.
  actor_id uuid not null,
  from_status public.question_status not null,
  to_status public.question_status not null,
  created_at timestamptz not null default now()
);
create index question_activity_by_question on public.question_activity (question_id);
create index question_activity_by_session on public.question_activity (session_id, created_at);
comment on table public.question_activity is
  'Audit trail of question status changes. Written only by public.transition_question; staff read it for sessions they can access.';

alter table public.question_activity enable row level security;
revoke all on public.question_activity from public, anon, authenticated;
grant select on public.question_activity to authenticated;
create policy staff_question_activity on public.question_activity for select to authenticated
  using (private.can_access_session(session_id));

create function private.transition_question(target_question_id uuid, expected_revision integer, desired_status public.question_status)
returns public.questions language plpgsql security definer set search_path = '' as $$
declare
  target public.questions;
  previous_status public.question_status;
begin
  select * into target from public.questions where id = target_question_id;
  if not found or not private.can_access_session(target.session_id) then
    raise exception using errcode = '42501', message = 'Question is not available';
  end if;
  if expected_revision is null or expected_revision < 0 or desired_status is null then
    raise exception using errcode = '22023', message = 'Invalid question transition';
  end if;

  select * into target from public.questions where id = target_question_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Question is not available';
  end if;
  if target.revision <> expected_revision then
    raise exception using errcode = '40001', message = 'Question changed; refresh before retrying';
  end if;
  if (target.status, desired_status) not in (
    ('new', 'selected'), ('new', 'dismissed'),
    ('selected', 'answered'), ('selected', 'new'), ('selected', 'dismissed'),
    ('answered', 'selected'),
    ('dismissed', 'new')
  ) then
    raise exception using errcode = '22023', message = 'Invalid question transition';
  end if;

  previous_status := target.status;
  update public.questions set status = desired_status where id = target.id returning * into target;
  insert into public.question_activity (organisation_id, session_id, question_id, actor_id, from_status, to_status)
  values (target.organisation_id, target.session_id, target.id, (select auth.uid()), previous_status, desired_status);
  return target;
end;
$$;

-- PostgREST exposes only this invoker wrapper; the implementation checks access.
create function public.transition_question(target_question_id uuid, expected_revision integer, desired_status public.question_status)
returns public.questions language sql security invoker set search_path = '' as $$
  select private.transition_question(target_question_id, expected_revision, desired_status);
$$;

revoke all on function private.transition_question(uuid, integer, public.question_status) from public, anon, authenticated;
revoke all on function public.transition_question(uuid, integer, public.question_status) from public, anon, authenticated;
grant execute on function private.transition_question(uuid, integer, public.question_status) to authenticated;
grant execute on function public.transition_question(uuid, integer, public.question_status) to authenticated;
