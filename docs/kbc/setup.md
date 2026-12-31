# KBC 2026 setup, rehearsal and retention

Templates for setting up KBC 2026 (25 to 27 December 2026) in the database, rehearsing it, and deleting its questions afterwards. There are no admin screens for events, lectures or staff yet, so this is done with reviewed SQL, as the first organisation admin was.

- **Who runs it:** the product owner, in the Supabase SQL editor (or psql), after approving each run. Staging first (hosted checkpoint H6), then the rehearsal (H8) and production (H9); see the plan's "Hosted checkpoints".
- **On staging,** the review accounts' sample data already has a published `dcl/kbc-2026`. In the staging copy, replace `kbc-2026` with `kbc-2026-staging` and the short code `'kbc'` with `'kbc-staging'` throughout.
- **Filled copies stay outside this repository.** Moderators' emails and Auth IDs never enter it.
- **Placeholders** look like `:'moderator_1_email'`. psql fills them from `-v moderator_1_email=…`. The SQL editor doesn't, so in your filled copy replace each one with the quoted value, for example `'name@example.org'`. Write an apostrophe inside a value twice: `'Qur''an and Sunnah'`. A placeholder left in is a syntax error, so a half-filled block never runs.
- **With the Supabase CLI,** `supabase db query` runs one statement at a time, so the blocks that start with `begin;` don't run as they are. In your filled copy, delete the `begin;` and `commit;` lines, wrap everything that was between them as below, and run the query after `commit;` separately. It still saves everything or nothing. All ten blocks were tried this way on the local stack on 29 December 2026, and KBC 2026 was set up with blocks of this kind ([results](results.md#how-it-was-set-up)).

  ```sql
  do $kbc$
  begin
    -- Everything between begin; and commit;, unchanged, including its own do $$ … $$; check.
  end $kbc$;
  ```

- **Each block checks itself.** If anything is wrong it stops with a message saying what, and nothing is saved; fix the copy and run the whole block again. A block that succeeds ends with one query whose result is the thing to read, or says which check to run next, so its outcome shows even where the editor displays only the last statement's result.

## 0. Before starting

On the project you are about to change:

```sql
select
  (select count(*) from supabase_migrations.schema_migrations) as migrations,
  (select max(version) from supabase_migrations.schema_migrations) as latest_migration,
  exists (select 1 from public.organisations where slug = 'dcl') as dcl_exists,
  exists (
    select 1 from public.events e
    join public.organisations o on o.id = e.organisation_id
    where o.slug = 'dcl' and e.slug = 'kbc-2026'
  ) as kbc_exists;
-- Expect 7, 20261216000200, true, false (true once section 1 has run).
```

The moderators' Auth accounts must exist and be confirmed. The product owner creates them in the Supabase dashboard (Authentication → Users → Add user, with "Auto Confirm User"). An account on its own grants no access to anything.

## 1. Event and lectures

Creates KBC 2026, unpublished, with the short address `/kbc` and twelve placeholder lectures, four a day, in order. Attendees can't see it until section 4.

```sql
begin;

do $$
begin
  if not exists (select 1 from public.organisations where slug = 'dcl') then
    raise exception 'Deen Communications (dcl) does not exist here. Nothing was saved.';
  end if;
  if exists (
    select 1 from public.events e
    join public.organisations o on o.id = e.organisation_id
    where o.slug = 'dcl' and e.slug = 'kbc-2026'
  ) then
    raise exception 'kbc-2026 already exists here (on staging, see the note at the top). Nothing was saved.';
  end if;
end $$;

with event as (
  insert into public.events (organisation_id, name, slug, short_code, starts_on, ends_on)
  select o.id, 'KBC 2026', 'kbc-2026', 'kbc', date '2026-12-25', date '2026-12-27'
  from public.organisations o
  where o.slug = 'dcl'
  returning id, organisation_id
)
insert into public.lecture_sessions (organisation_id, event_id, title, position)
select event.organisation_id, event.id,
  format('Day %s · Lecture %s', (n - 1) / 4 + 1, (n - 1) % 4 + 1), n
from event, generate_series(1, 12) as n;

commit;

select s.position, s.title, s.status
from public.lecture_sessions s
join public.events e on e.id = s.event_id
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-2026'
order by s.position;
-- Expect 12 rows, Day 1 · Lecture 1 to Day 3 · Lecture 4, all scheduled.
```

### When the programme arrives

Set each lecture's title and lecturer by its position (1 to 12). Add a line per lecture; leave out the ones that don't change.

```sql
begin;

create temporary table kbc_programme (
  position integer primary key check (position between 1 and 12),
  title text not null,
  lecturer_name text
) on commit drop;
insert into kbc_programme (position, title, lecturer_name) values
  (1, :'lecture_1_title', :'lecture_1_lecturer'),
  (2, :'lecture_2_title', :'lecture_2_lecturer');

do $$
declare
  missing text;
begin
  select string_agg(p.position::text, ', ' order by p.position) into missing
  from kbc_programme p
  where not exists (
    select 1 from public.lecture_sessions s
    join public.events e on e.id = s.event_id
    join public.organisations o on o.id = e.organisation_id
    where o.slug = 'dcl' and e.slug = 'kbc-2026' and s.position = p.position
  );
  if missing is not null then
    raise exception 'KBC 2026 has no lecture at position %. Nothing was saved.', missing;
  end if;
end $$;

update public.lecture_sessions s
set title = p.title, lecturer_name = p.lecturer_name
from kbc_programme p, public.events e, public.organisations o
where s.event_id = e.id and o.id = e.organisation_id
  and o.slug = 'dcl' and e.slug = 'kbc-2026' and s.position = p.position;

commit;

select s.position, s.title, s.lecturer_name
from public.lecture_sessions s
join public.events e on e.id = s.event_id
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-2026'
order by s.position;
```

If the programme has fewer than twelve lectures, delete the unused placeholders at the end, before anyone is assigned to them:

```sql
begin;

create temporary table kbc_keep (
  lecture_count integer not null check (lecture_count between 1 and 12)
) on commit drop;
insert into kbc_keep (lecture_count) values (:'lecture_count');

do $$
declare
  busy text;
begin
  if not exists (
    select 1 from public.events e
    join public.organisations o on o.id = e.organisation_id
    where o.slug = 'dcl' and e.slug = 'kbc-2026'
  ) then
    raise exception 'KBC 2026 does not exist here. Nothing was deleted.';
  end if;
  select string_agg(s.position::text, ', ' order by s.position) into busy
  from public.lecture_sessions s
  join public.events e on e.id = s.event_id
  join public.organisations o on o.id = e.organisation_id
  where o.slug = 'dcl' and e.slug = 'kbc-2026'
    and s.position > (select lecture_count from kbc_keep)
    and (s.status <> 'scheduled'
      or exists (select 1 from public.questions q where q.session_id = s.id)
      or exists (select 1 from public.moderator_assignments a where a.session_id = s.id));
  if busy is not null then
    raise exception 'Lecture % has been opened, has questions or has moderators. Nothing was deleted.', busy;
  end if;
end $$;

delete from public.lecture_sessions s
using public.events e, public.organisations o
where s.event_id = e.id and o.id = e.organisation_id
  and o.slug = 'dcl' and e.slug = 'kbc-2026'
  and s.position > (select lecture_count from kbc_keep);

commit;

select s.position, s.title
from public.lecture_sessions s
join public.events e on e.id = s.event_id
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-2026'
order by s.position;
-- Expect positions 1 to the number of lectures.
```

## 2. Moderators

Makes each moderator a member of Deen Communications and assigns them to their lectures. The product owner's own `organisation_admin` membership already covers every lecture and needs no assignment. Add a line per moderator and per assignment; the same person can take several lectures, and a lecture can have several moderators.

```sql
begin;

create temporary table kbc_moderators (email text primary key) on commit drop;
insert into kbc_moderators (email) values
  (:'moderator_1_email'),
  (:'moderator_2_email');

create temporary table kbc_assignments (
  email text not null,
  lecture integer not null check (lecture between 1 and 12),
  primary key (email, lecture)
) on commit drop;
insert into kbc_assignments (email, lecture) values
  (:'moderator_1_email', 1),
  (:'moderator_2_email', 2);

do $$
declare
  missing text;
begin
  select string_agg(m.email, ', ') into missing
  from kbc_moderators m
  where not exists (
    select 1 from auth.users u
    where lower(u.email) = lower(m.email)
      and u.email_confirmed_at is not null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until <= now())
  );
  if missing is not null then
    raise exception 'No confirmed, unbanned Auth account for: %. Nothing was saved.', missing;
  end if;
  if exists (
    select 1 from kbc_assignments a
    where lower(a.email) not in (select lower(email) from kbc_moderators)
  ) then
    raise exception 'An assignment names someone missing from kbc_moderators. Nothing was saved.';
  end if;
  if exists (
    select 1 from kbc_assignments a
    where not exists (
      select 1 from public.lecture_sessions s
      join public.events e on e.id = s.event_id
      join public.organisations o on o.id = e.organisation_id
      where o.slug = 'dcl' and e.slug = 'kbc-2026' and s.position = a.lecture
    )
  ) then
    raise exception 'An assignment names a lecture that does not exist. Nothing was saved.';
  end if;
end $$;

-- An existing membership is left as it is, so an admin stays an admin.
insert into public.organisation_memberships (organisation_id, user_id, role)
select o.id, u.id, 'moderator'
from kbc_moderators m
join auth.users u on lower(u.email) = lower(m.email)
cross join public.organisations o
where o.slug = 'dcl'
on conflict (organisation_id, user_id) do nothing;

insert into public.moderator_assignments (organisation_id, session_id, user_id)
select s.organisation_id, s.id, u.id
from kbc_assignments a
join auth.users u on lower(u.email) = lower(a.email)
join public.organisations o on o.slug = 'dcl'
join public.events e on e.organisation_id = o.id and e.slug = 'kbc-2026'
join public.lecture_sessions s on s.event_id = e.id and s.position = a.lecture
on conflict (session_id, user_id) do nothing;

commit;
```

Then run the check in section 3 and read the moderators against each lecture.

To take a moderator off a lecture (they keep their membership and any other lectures):

```sql
begin;

create temporary table kbc_removal (email text not null, lecture integer not null) on commit drop;
insert into kbc_removal (email, lecture) values (:'moderator_email', :'position');

do $$
begin
  if not exists (
    select 1 from public.moderator_assignments a
    join public.lecture_sessions s on s.id = a.session_id
    join public.events e on e.id = s.event_id
    join public.organisations o on o.id = e.organisation_id
    join auth.users u on u.id = a.user_id
    join kbc_removal r on lower(u.email) = lower(r.email) and s.position = r.lecture
    where o.slug = 'dcl' and e.slug = 'kbc-2026'
  ) then
    raise exception 'That moderator is not assigned to that lecture. Nothing was changed.';
  end if;
end $$;

delete from public.moderator_assignments a
using public.lecture_sessions s, public.events e, public.organisations o, auth.users u, kbc_removal r
where a.session_id = s.id and s.event_id = e.id and e.organisation_id = o.id
  and a.user_id = u.id and lower(u.email) = lower(r.email) and s.position = r.lecture
  and o.slug = 'dcl' and e.slug = 'kbc-2026';

commit;
```

This doesn't stop an organisation admin from moderating: their membership lets them open every lecture, assigned or not. To take that away, change or remove the membership.

Removing someone's membership of Deen Communications removes all their assignments with it, and takes effect on their next request.

## 3. Checks

Run after sections 1 and 2, and again on each morning of the event. One row per lecture:

```sql
select s.position, s.title, s.lecturer_name, s.status,
  coalesce((
    select string_agg(u.email, ', ' order by u.email)
    from public.moderator_assignments a
    join auth.users u on u.id = a.user_id
    where a.session_id = s.id
  ), 'none') as moderators,
  count(*) filter (where s.status = 'open') over () as open_lectures,
  (
    select count(*) from public.organisation_memberships m
    where m.organisation_id = o.id and m.role = 'moderator'
      and not exists (
        select 1 from public.moderator_assignments a2
        join public.lecture_sessions s2 on s2.id = a2.session_id
        where a2.user_id = m.user_id and s2.event_id = e.id
      )
  ) as moderators_without_a_lecture
from public.lecture_sessions s
join public.events e on e.id = s.event_id
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-2026'
order by s.position;
```

Expect positions with no gaps, the right moderators against each lecture (none should say `none`), `open_lectures` 0 or 1 (the database allows at most one), and usually 0 `moderators_without_a_lecture`. The emails show only in the editor; don't copy them into the repository.

## 4. Publish

Publishing makes the event page and `/kbc` work for attendees. Nobody can send a question until a lecture is opened from the moderator screen. As PRD section 19 asks, the block refuses to publish an event without a lecture or without a moderator who can sign in.

```sql
begin;

do $$
declare
  kbc_event uuid;
begin
  select e.id into kbc_event
  from public.events e
  join public.organisations o on o.id = e.organisation_id
  where o.slug = 'dcl' and e.slug = 'kbc-2026' and e.published_at is null;
  if kbc_event is null then
    raise exception 'No unpublished kbc-2026 here: it is missing or already published. Nothing was changed.';
  end if;
  if not exists (select 1 from public.lecture_sessions s where s.event_id = kbc_event) then
    raise exception 'KBC 2026 has no lectures. Nothing was changed.';
  end if;
  if not exists (
    select 1 from public.moderator_assignments a
    join public.lecture_sessions s on s.id = a.session_id
    join auth.users u on u.id = a.user_id
    where s.event_id = kbc_event and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'No lecture has a moderator with a confirmed, unbanned account. Nothing was changed.';
  end if;
end $$;

update public.events e
set published_at = now()
from public.organisations o
where o.id = e.organisation_id and o.slug = 'dcl' and e.slug = 'kbc-2026'
  and e.published_at is null;

commit;
```

Then check what an attendee sees. The first part asks as an attendee and stops if they can't see the event; the query shows the answer:

```sql
do $$
declare
  address jsonb;
  state jsonb;
begin
  set role anon;
  address := public.resolve_short_code('kbc');
  state := public.attendee_event_state('dcl', 'kbc-2026');
  reset role;
  if address is null or state is null then
    raise exception 'Attendees can''t see KBC 2026. Is it published?';
  end if;
end $$;

select public.resolve_short_code('kbc') as short_address,
       public.attendee_event_state('dcl', 'kbc-2026') as attendee_sees;
-- Expect {"event_slug": "kbc-2026", "organisation_slug": "dcl"}, and the
-- event with "session": null until a lecture is open.
```

Then open `https://majlis-qa.vercel.app/kbc` on a phone that isn't signed in: it should land on `/e/dcl/kbc-2026` without a Vercel login. The site remembers a "not found" answer for a few minutes, so if the page was opened before publishing and still says it can't find the event, wait five minutes and try again.

On staging, the production address can't show the staging event. Open `/kbc-staging` on a branch preview instead (`https://majlis-qa-git-<branch>-devpromaleeks-projects.vercel.app/kbc-staging`); previews use the staging database. They stay behind the Vercel login, so sign in to Vercel on that phone first. It should land on `/e/dcl/kbc-2026-staging`.

**Production only:** make the QR code from the event's full address, as the product owner decided on 14 December 2026 (it can't change, and it opens without the extra step `/kbc` takes), once production opens without a Vercel login. Never make one for staging or a preview:

```sh
npm run qr -- https://majlis-qa.vercel.app/e/dcl/kbc-2026
```

It writes `artifacts/qr/kbc-qr.svg` (for the printer) and `artifacts/qr/kbc-qr.png`. The command refuses an address that redirects to the Vercel login, but it can't tell a mistyped or unpublished event: those pages also answer 200. Scan a printed proof with two phones before printing more.

## 5. Rehearsal

For hosted checkpoint H8: a temporary event on production, published, with two lectures, at `/rehearsal`.

```sql
begin;

do $$
begin
  if not exists (select 1 from public.organisations where slug = 'dcl') then
    raise exception 'Deen Communications (dcl) does not exist here. Nothing was saved.';
  end if;
  if exists (
    select 1 from public.events e
    join public.organisations o on o.id = e.organisation_id
    where o.slug = 'dcl' and e.slug = 'kbc-rehearsal'
  ) then
    raise exception 'kbc-rehearsal already exists. Nothing was saved.';
  end if;
end $$;

with event as (
  insert into public.events (organisation_id, name, slug, short_code, published_at)
  select o.id, 'KBC rehearsal', 'kbc-rehearsal', 'rehearsal', now()
  from public.organisations o
  where o.slug = 'dcl'
  returning id, organisation_id
)
insert into public.lecture_sessions (organisation_id, event_id, title, position)
select event.organisation_id, event.id, format('Rehearsal · Lecture %s', n), n
from event, generate_series(1, 2) as n;

commit;

select s.position, s.title, s.status
from public.lecture_sessions s
join public.events e on e.id = s.event_id
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-rehearsal'
order by s.position;
-- Expect 2 rows.
```

To assign moderators, run section 2 with `kbc-2026` replaced by `kbc-rehearsal` throughout and lectures 1 and 2. The check in section 3 works the same way.

### Cleanup

First see what will go:

```sql
select
  (select count(*) from public.lecture_sessions s where s.event_id = e.id) as lectures,
  (select count(*) from public.moderator_assignments a
     join public.lecture_sessions s on s.id = a.session_id where s.event_id = e.id) as assignments,
  (select count(*) from public.questions q where q.event_id = e.id) as questions,
  (select count(*) from public.question_activity qa
     join public.questions q on q.id = qa.question_id where q.event_id = e.id) as question_activity,
  (select count(*) from public.session_activity sa
     join public.lecture_sessions s on s.id = sa.session_id where s.event_id = e.id) as session_activity
from public.events e
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-rehearsal';
```

Then delete the event. Its lectures go with it, and with each lecture its assignments, questions, question activity and session activity: each is tied to it by a foreign key that deletes on cascade, so either everything goes or nothing does. Moderators keep their membership of Deen Communications. The block refuses anything that doesn't look like the rehearsal.

```sql
begin;

do $$
begin
  if not exists (
    select 1 from public.events e
    join public.organisations o on o.id = e.organisation_id
    where o.slug = 'dcl' and e.slug = 'kbc-rehearsal' and e.short_code = 'rehearsal'
      and (select count(*) from public.lecture_sessions s where s.event_id = e.id) <= 2
  ) then
    raise exception 'No rehearsal event with at most two lectures here. Nothing was deleted.';
  end if;
end $$;

delete from public.events e
using public.organisations o
where o.id = e.organisation_id and o.slug = 'dcl'
  and e.slug = 'kbc-rehearsal' and e.short_code = 'rehearsal';

commit;

select count(*) as rehearsal_events_left
from public.events e
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-rehearsal';
-- Expect 0.
```

## 6. Per-address limit

The database limits each device to 3 accepted questions per 5 minutes. A second limit per network address is off, because it needs a request header that attendees can't forge, and whether Supabase's Data API passes one through hasn't been checked yet (plan Task 0, hosted checkpoint H2).

Only if that check finds such a header, turn the limit on with it:

```sql
begin;
create temporary table kbc_header (name text not null check (name <> '')) on commit drop;
insert into kbc_header (name) values (:'header_name');
update private.submission_limits
set address_header = (select name from kbc_header), address_limit = 600;
commit;

select address_header, address_limit from private.submission_limits;
-- Expect the header and 600.
```

The limit is 600 accepted questions per 5 minutes from one address. It allows the expected burst from a hall behind one address (about 500 questions as question time opens) and stops one machine sending without a break. But it can block a hall: 200 phones sending their 3 questions each within 5 minutes use it up, and every phone on that address is then told to wait. The load test sends its 500-question burst from one address, so with the limit also on in staging during H7 it shows the expected burst fits; it doesn't test a hall where everyone sends their 3. Turn it on only if the organisers accept that risk. Otherwise leave it off: moderators dismiss anything that gets through, and no secret is added to the app to work around it (ADR 002).

If attendees in one place are told to wait although they have sent nothing, turn it off at once:

```sql
update private.submission_limits set address_header = null;
select address_header, address_limit from private.submission_limits;
-- Expect an empty header.
```

## 7. Retention

KBC's questions are kept for 30 days after the event (PRD section 19) and deleted with this SQL on or after 26 January 2027 (Lagos time), unless the organisers ask otherwise. Deletion isn't automated yet. The event and its lectures stay; only what attendees sent and what moderators did with it goes.

This can't delete the Excel files people have downloaded from the staff page. Anyone who needs to keep the questions should download them before that date, and everyone else should delete their copy. Download the full copy as the organisation admin: a moderator's file holds only the lectures assigned to them, which for the shared account is now just "Day 3: Questions and Answers" (46 of the 158 questions). The record of who downloaded them stays after the questions go, because it shows who may still have a copy; it holds no question text. This lists it:

```sql
select x.created_at, u.email, x.question_count
from public.question_exports x
join public.events e on e.id = x.event_id
join public.organisations o on o.id = e.organisation_id
left join auth.users u on u.id = x.actor_id
where o.slug = 'dcl' and e.slug = 'kbc-2026'
order by x.created_at;
```

First see what will go:

```sql
select
  (select count(*) from public.questions q where q.event_id = e.id) as questions,
  (select count(*) from public.question_activity qa
     join public.questions q on q.id = qa.question_id where q.event_id = e.id) as activity,
  (select count(*) from private.submission_attempts a
     where a.accepted_at < now() - interval '1 day') as old_attempts
from public.events e
join public.organisations o on o.id = e.organisation_id
where o.slug = 'dcl' and e.slug = 'kbc-2026';
```

Then delete them. Question activity goes with its question. Submission attempts are salted hashes used only for the rate limit; the database clears them as new questions arrive, and this clears any left over. The block refuses to run before 26 January 2027; if the organisers ask for earlier deletion, change that date in your copy.

```sql
begin;

do $$
begin
  if now() < timestamptz '2027-01-26 00:00:00+01' then
    raise exception 'KBC questions are kept until 26 January 2027. Nothing was deleted.';
  end if;
end $$;

delete from public.questions q
using public.events e, public.organisations o
where q.event_id = e.id and o.id = e.organisation_id
  and o.slug = 'dcl' and e.slug = 'kbc-2026';
delete from private.submission_attempts
where accepted_at < now() - interval '1 day';

commit;
```

Run the first query again: expect 0 in every column. Record the date in `docs/status.md`.
