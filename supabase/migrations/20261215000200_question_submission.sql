-- Attendee submission boundary (PRD BR-015, BR-016, FR-QST-008 to FR-QST-014).
-- Questions are written only through public.submit_question, which checks the
-- body, the session, idempotency and the rate limits in one transaction.

-- One row of tunable limits. The per-address limit is off until address_header
-- names a request header that attendees cannot forge (see docs/kbc/setup.md).
create table private.submission_limits (
  id boolean primary key default true check (id),
  device_limit integer not null default 3 check (device_limit > 0),
  device_window interval not null default interval '5 minutes' check (device_window > interval '0'),
  address_header text check (address_header ~ '^[a-z0-9-]+$'),
  address_limit integer not null default 600 check (address_limit > 0),
  address_window interval not null default interval '5 minutes' check (address_window > interval '0'),
  -- Random per-database salt, so stored keys cannot be reversed by hashing
  -- every device ID or IPv4 address.
  hash_salt bytea not null default (uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()))
);
insert into private.submission_limits default values;

-- Accepted submissions per device or address, as salted SHA-256 keys. An
-- attempt's time matches its question's, so rows are kept only for the
-- rate-limit window: submit_question deletes expired rows as it goes. Only
-- the database owner can read them.
create table private.submission_attempts (
  kind text not null check (kind in ('device', 'address')),
  key_hash bytea not null,
  accepted_at timestamptz not null default now()
);
create index submission_attempts_window on private.submission_attempts (kind, key_hash, accepted_at);
create index submission_attempts_expiry on private.submission_attempts (accepted_at);

revoke all on private.submission_limits, private.submission_attempts from public, anon, authenticated;

create function private.request_client_address()
returns text language sql stable set search_path = '' as $$
  select nullif(btrim(nullif(current_setting('request.headers', true), '')::jsonb ->> l.address_header), '')
  from private.submission_limits l
  where l.address_header is not null;
$$;

create function private.submit_question(
  target_session_id uuid,
  client_submission_id uuid,
  client_device_id uuid,
  question_body text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  trimmed_body text := regexp_replace(coalesce(question_body, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  target public.lecture_sessions;
  limits private.submission_limits;
  device_key bytea;
  address_key bytea;
  client_address text;
  recent_count integer;
  oldest_recent timestamptz;
begin
  if target_session_id is null or client_submission_id is null or client_device_id is null
     or question_body is null or char_length(trimmed_body) not between 10 and 1000 then
    return jsonb_build_object('result', 'invalid');
  end if;

  -- Serialise each device so parallel requests cannot race past its limit.
  perform pg_advisory_xact_lock(hashtextextended('submit:' || client_device_id::text, 0));

  -- Idempotency comes first: a stored submission is still reported as accepted
  -- after its session closes, so a retry never looks like a rejection.
  if exists (
    select 1 from public.questions q
    where q.session_id = target_session_id and q.submission_id = client_submission_id
  ) then
    return jsonb_build_object('result', 'accepted');
  end if;

  -- FOR SHARE conflicts with set_session_status's FOR UPDATE, so a lecture
  -- cannot close between this check and the insert below.
  select s.* into target
  from public.lecture_sessions s
  join public.events e on e.id = s.event_id and e.organisation_id = s.organisation_id
  where s.id = target_session_id and e.published_at is not null
  for share of s;
  if not found or target.status <> 'open' then
    return jsonb_build_object('result', 'session_closed');
  end if;

  select * into limits from private.submission_limits;

  device_key := sha256(limits.hash_salt || convert_to(client_device_id::text, 'UTF8'));
  select count(*), min(a.accepted_at) into recent_count, oldest_recent
  from private.submission_attempts a
  where a.kind = 'device' and a.key_hash = device_key and a.accepted_at > now() - limits.device_window;
  if recent_count >= limits.device_limit then
    return jsonb_build_object(
      'result', 'rate_limited',
      'retry_after_seconds', greatest(1, ceil(extract(epoch from oldest_recent + limits.device_window - now())))::integer
    );
  end if;

  client_address := private.request_client_address();
  if client_address is not null then
    address_key := sha256(limits.hash_salt || convert_to(client_address, 'UTF8'));
    -- Devices behind one address serialise here, so two of them cannot both
    -- take its last slot. Always taken after the device lock: no deadlock.
    perform pg_advisory_xact_lock(hashtextextended('submit-address:' || encode(address_key, 'hex'), 0));
    select count(*), min(a.accepted_at) into recent_count, oldest_recent
    from private.submission_attempts a
    where a.kind = 'address' and a.key_hash = address_key and a.accepted_at > now() - limits.address_window;
    if recent_count >= limits.address_limit then
      return jsonb_build_object(
        'result', 'rate_limited',
        'retry_after_seconds', greatest(1, ceil(extract(epoch from oldest_recent + limits.address_window - now())))::integer
      );
    end if;
  end if;

  insert into public.questions (organisation_id, event_id, session_id, submission_id, body)
  values (target.organisation_id, target.event_id, target.id, client_submission_id, trimmed_body)
  on conflict (session_id, submission_id) do nothing;
  if not found then
    -- Another device stored the same submission ID first; it is still stored.
    return jsonb_build_object('result', 'accepted');
  end if;

  -- Remove a bounded batch of expired attempts; SKIP LOCKED keeps parallel
  -- submissions from waiting on each other's cleanup.
  delete from private.submission_attempts
  where ctid in (
    select a.ctid from private.submission_attempts a
    where a.accepted_at < now() - greatest(limits.device_window, limits.address_window)
    limit 100
    for update skip locked
  );

  insert into private.submission_attempts (kind, key_hash) values ('device', device_key);
  if address_key is not null then
    insert into private.submission_attempts (kind, key_hash) values ('address', address_key);
  end if;
  return jsonb_build_object('result', 'accepted');
end;
$$;

-- PostgREST exposes only this invoker wrapper. Anonymous attendees need usage
-- on the private schema to reach the checked implementation; nothing else in
-- it is executable by anon, and the Data API never exposes the private schema.
create function public.submit_question(
  target_session_id uuid,
  client_submission_id uuid,
  client_device_id uuid,
  question_body text
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.submit_question(target_session_id, client_submission_id, client_device_id, question_body);
$$;

revoke all on function private.request_client_address() from public, anon, authenticated;
revoke all on function private.submit_question(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.submit_question(uuid, uuid, uuid, text) from public, anon, authenticated;
grant usage on schema private to anon;
grant execute on function private.submit_question(uuid, uuid, uuid, text) to anon, authenticated;
grant execute on function public.submit_question(uuid, uuid, uuid, text) to anon, authenticated;

comment on table public.questions is 'Private staff-only question records. Attendees write only through public.submit_question; there are no direct client writes.';
