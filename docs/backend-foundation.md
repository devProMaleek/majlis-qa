# Backend foundation — setup and review

Implemented 23 November 2026. This milestone adds real local Supabase authentication, database migrations and organisation/session access controls. The original attendee, moderator and admin previews remain sample-only.

## Run the local backend

From the application root in VS Code, with Node.js 24 and Docker running:

```sh
npm ci
npm run backend:start
npm run backend:env
npm run db:migrate
npm run backend:seed
npm run dev
```

If your local stack was started before Realtime was enabled in `supabase/config.toml`, restart it once with `npm run backend:stop` and then `npm run backend:start`: the CLI reads that file only when the stack starts, and stopping keeps the development data.

`backend:start` targets only this app's `majlis-qa-foundation` local project. It applies migrations on first startup. `db:migrate` applies any later pending migrations. The first start downloads the Supabase images. The CLI stores its own state in ignored `work/supabase-cli` inside this app, without creating a Supabase home directory elsewhere.

`backend:env` writes ignored `.env.local` and `.env.test.local` files and prints no keys. It accepts only the isolated local URL and refuses to replace hand-written environment files. The app receives only its public URL and publishable key; the elevated key exists solely in the local test file for provisioning fake accounts. By default, test/seed tooling accepts only this local stack (`http://127.0.0.1:54391` and `127.0.0.1:54392/postgres`). With `TEST_TARGET=staging` it accepts only the hosted staging project's API and session pooler, and it always refuses the production project; see [staging-tests.md](staging-tests.md).

| Service | Local address |
| --- | --- |
| App | http://127.0.0.1:3000 |
| Staff sign-in | http://127.0.0.1:3000/auth/sign-in |
| Staff workspace | http://127.0.0.1:3000/staff |
| Supabase API | http://127.0.0.1:54391 |
| PostgreSQL | 127.0.0.1:54392 |
| Supabase Studio | http://127.0.0.1:54393 |
| Local mail viewer | http://127.0.0.1:54394 |

Studio, Auth, PostgreSQL and the Data API run locally. Storage, Edge Functions and analytics are disabled because this milestone does not use them. Realtime runs so moderator screens can be told when questions change. Stop only this local stack with `npm run backend:stop`; it preserves the development data.

## Local review accounts

These are invented accounts on the isolated local stack, not hosted users. `backend:env` generates a random development-only password and stores it as `TEST_REVIEW_PASSWORD` in the ignored `.env.test.local` file. Read that value locally in your editor to sign in to any account below. No password is checked into source or printed by the setup command.

| Email | Expected access |
| --- | --- |
| `admin@majlis.example.test` | Deen Communications organisation admin |
| `moderator@majlis.example.test` | Deen Communications; Understanding Our Deen assignment only |
| `other-admin@majlis.example.test` | Other Test Organisation only |
| `unassigned@majlis.example.test` | Deen Communications moderator without an assignment; no private questions |
| `outsider@majlis.example.test` | Auth account without membership; no organisation access |

`backend:seed` creates or resets only these local review accounts using `TEST_REVIEW_PASSWORD` and upserts their fixture records. It does not send invitation emails. Backend API tests also provision/reset these same fake accounts, so use them only for local review. There is no fallback password; a missing or invalid value stops seeding before account changes. Rerunning `backend:env` preserves the generated password. To rotate it deliberately, remove only the `TEST_REVIEW_PASSWORD` line from `.env.test.local`, rerun `backend:env`, then rerun `backend:seed`.

## Database and access model

The first two migrations create organisations, organisation memberships, events, lecture sessions, moderator assignments and private questions. Composite foreign keys bind sessions to their event/organisation, questions to the exact session/event/organisation, and assignments to both a session and a current organisation membership.

| Operation | Anonymous / outsider | Organisation admin | Moderator |
| --- | --- | --- | --- |
| Published organisation/event and open-session metadata | Publicly readable | Publicly readable | Publicly readable |
| Unpublished event/session metadata | Denied | Own organisation | Assigned event/session only |
| Private questions | Denied | Own organisation | Assigned sessions only |
| Membership directory | Anonymous denied; outsider empty | Own organisation | Own membership only |
| Assignment directory | Anonymous denied; outsider empty | Own organisation | Own assignments only |
| Create/edit event/session metadata | Denied | Own organisation, permitted columns | Denied |
| Open/close a session | Denied | Checked RPC with expected revision | Assigned sessions, same checked RPC |
| Membership/assignment changes | Denied | No client writes in this milestone | Denied |
| Submit a question | `submit_question` RPC only | `submit_question` RPC only | `submit_question` RPC only |
| Change a question's status | Denied | `transition_question` RPC, own organisation | `transition_question` RPC, assigned sessions |
| Question activity (audit trail) | Denied | Own organisation, read only | Assigned sessions, read only |
| Session activity (audit trail) | Denied | Own organisation, read only | Assigned sessions, read only |
| Download an event's questions | Denied | `export_event_questions` RPC, own organisation | `export_event_questions` RPC, assigned sessions only |
| Question exports (audit trail) | Denied | Own organisation, read only | Denied (reads return nothing) |
| Edit/delete questions | Denied | No client writes in this milestone | Denied |

Questions are written only through `public.submit_question`, which anyone can call, signed in or not. In one transaction it trims the body and requires 10 to 1,000 characters. It returns `accepted` for a retry of a stored submission ID, even after the lecture closes. It requires an open session of a published event, holding a share lock that serialises with `set_session_status`. It also applies the shared rate limits in `private.submission_limits`: 3 accepted questions per 5 minutes per device, plus a per-address limit that stays off until `address_header` names a header attendees cannot forge. Accepted attempts are counted in `private.submission_attempts` under SHA-256 keys salted with a random per-database value. An attempt's time matches its question's, so attempts are kept only for the rate-limit window: each accepted submission deletes a batch of expired rows. Only the database owner can read them. `public.attendee_event_state` and `public.resolve_short_code` give attendees the published event, its open session and short addresses, under the caller's RLS.

Moderators change a question's status only through `public.transition_question`, which checks the caller can access the session, locks the question, compares the expected revision (`40001` if it changed) and allows only the PRD section 9 transitions (`22023` otherwise). Each accepted change adds a row to `public.question_activity` with the staff member, the old and new status and the time; nobody can write that table directly. `public.questions` is deliberately not in any Realtime publication: Realtime sends table changes to every subscriber, including anonymous ones that RLS refuses (with the record removed), and does not apply RLS to deletes. Instead, a trigger sends a private Realtime broadcast for every insert, update and delete, on the topic `questions:<session id>` with the event `changed`. The message carries only the question's ID and revision, never its text. A policy on `realtime.messages` lets a signed-in user join that private topic only if `private.can_access_session` allows them, so organisation admins and the lecture's assigned moderators can join; everyone else is refused with "Unauthorized". Realtime checks this when a client joins and again when its access token is refreshed, not on every message, so a moderator removed from a lecture can keep receiving these content-free signals until their token next refreshes (at most an hour). Reading the questions themselves is refused at once by RLS. There is no insert policy, so no client can send on these topics. A failed signal is only a warning, so it never blocks storing or moderating a question. Screens treat a signal only as a cue to reload from the database. Locally, Realtime starts streaming these broadcasts only after the first private channel joins, so a change in the first second or so can be missed. A screen should therefore reload once it has joined, and again shortly after.

Membership changes and question edits are intentionally not client writes. Staff provisioning and invitations require their own validated server boundary in a later milestone. A TypeScript `Insert`/`Update` type does not imply that PostgreSQL grants the corresponding operation.

`public.export_event_questions` returns every question from an event's lectures that the caller can access, as one JSON value, because the Data API cuts a list of rows off at 1,000 without an error. An event the caller has no lecture in gets the same refusal (`42501`) as one that doesn't exist. Each download that holds questions adds a row to `public.question_exports` with the staff member, the lectures, the number of questions and the time, never the questions. The staff page's download route (`/staff/events/[eventId]/questions`) turns the answer into an Excel file on the server; every question is written as text in cells with Excel's Text format, so one that starts with "=" doesn't become a formula, even if someone edits the cell.

Permissions come from current database memberships and assignments, not editable Auth metadata or role fields in the browser. Revoking membership removes assignments through foreign-key cascades. Revoked membership/assignment access is denied even with the same unexpired JWT.

The `private` schema is not exposed by the Data API. Anonymous clients have usage on it only so the public `submit_question` wrapper can reach its checked implementation; no other private function is executable by `anon`. All SECURITY DEFINER functions live there with `search_path = ''`, schema-qualified references and explicit execution grants. The public session-state RPC is SECURITY INVOKER; its private implementation independently verifies that the caller is a current organisation admin or the session's assigned moderator. `public.can_moderate_session` reports the same check so screens can decide what to show.

Organisation and event slugs are immutable, giving each event a stable route identity. A partial unique index enforces one open lecture session per event. The state RPC locks the event row, checks the session revision and refuses to open another session while one is open. The error's detail names the open lecture only if the caller could read it anyway: it is public while its event is published, otherwise only its organisation's admins and assigned moderators see it. Each change of status adds a row to `public.session_activity` with the staff member, the old and new status and the time; an unchanged status records nothing, and nobody can write that table directly. It never silently closes or switches an existing session. Closed sessions can be manually reopened after competing open sessions are closed; there is no automatic schedule activation.

Question storage has a per-session unique submission UUID and a body of 10 to 1,000 code points with no leading or trailing whitespace. Later migrations add the anonymous submission function and attendee lookups described above.

## Authentication

Staff use email/password accounts provisioned by a trusted administrator. Public registration and anonymous Auth sign-in are disabled in local config. Signing in alone does not grant organisation access.

`src/proxy.ts` refreshes sessions only for `/auth` and `/staff` and marks their responses private/no-store. It forwards refreshed request cookies, response cookies and the SSR library's cache headers. The server-only data access layer independently calls `auth.getUser()` and uses the requesting user's credentials for every query; it never uses an elevated key. SDK creation is explicitly at request time so its asynchronous expiry checks cannot enter Next.js prerendering. Private user data is not placed in a shared cache.

The sign-in form uses React Hook Form and Zod; the Server Action validates again. It returns generic credential errors, a pending state and a fixed `/staff` redirect. Next.js Server Actions provide the same-origin mutation boundary. Sign-out clears the current session and invalidates the staff route cache. There are no invented registration, recovery or invitation links. Password recovery and initial invitation acceptance remain future work.

## Verification

```sh
npm run lint
npm run typecheck
npm run test:unit
npm run test:backend
npm run build
npx playwright install chromium webkit
npm run test:e2e
```

CI runs the same commands on every pull request to `main` (`.github/workflows/ci.yml`). The record below is the original verification of this milestone; current suites and counts are in [status.md](status.md#tests-and-ci).

Verified on Node.js 24.20.0 on 23 November 2026:

- Lint, TypeScript and production build passed.
- **5 unit tests** passed for form validation, public-key checks and cookie configuration.
- **30 backend tests** passed against real local PostgreSQL, Supabase Auth and PostgREST. Coverage includes RLS, grants, cross-tenant relationships, role escalation, current membership/assignment access, direct-API denial, signup denial, token refresh/revocation and stale revisions. Five competing activation races each produced exactly one open session.
- **68 Chromium browser tests** passed across 1440, 768, 390 and 320px widths, including the original 40 shell tests. New coverage includes generic sign-in failure, verified-route protection, membership scoping, no-membership state, session persistence, forged-cookie denial, sign-out, automatic refresh and persistence of refreshed cookies, no-store headers, keyboard/accessibility checks and runtime errors.
- No Next.js prerendering/runtime errors appeared in the final browser run. `git diff --check` passed. Dependency audit reported zero vulnerabilities at verification time.

Browser Auth tests require the seeded local backend. If `.env.test.local` is absent, those tests are explicitly skipped; the preview-only tests still run. A verification claim for this milestone requires the full configured run with no skipped tests. Tests do not prove hosted configuration, real-device/Safari/Firefox/screen-reader coverage or event load capacity.

Review screenshots: [desktop sign-in](screenshots/backend-sign-in-desktop.png), [mobile sign-in](screenshots/backend-sign-in-mobile.png), [desktop staff workspace](screenshots/backend-staff-desktop.png), [mobile staff workspace](screenshots/backend-staff-mobile.png).

## Migrations, generated types and reset safety

The migration files are in `supabase/migrations`. Generate TypeScript definitions after schema changes with `npm run db:types`, then format the generated file using the project's formatter. Do not hand-edit generated definitions to bypass grants or RLS.

The local database was recreated once during implementation to verify the corrected initial migration from an empty state. No hosted database was touched. For future changes, add a migration after the initial schema is reviewed/applied elsewhere. Do not rewrite migrations that have been applied to shared environments.

Do not run a reset against a database with real records. To discard this isolated development database deliberately, use the local CLI reset command only after confirming the project ID and dedicated ports, then regenerate environment files and reseed. For a hosted failure later, stop the affected app feature and prepare a reviewed forward fix or restore plan; do not drop tables containing attendee questions.

## Hosted setup still required

This milestone did not link or change any hosted Supabase project, preview/staging project or Vercel deployment; the setup is locally verified and reviewable. A Vercel project and a hosted Supabase resource were created afterwards, on 29 November 2026. The hosted database was migrated and its Auth settings applied the same day, and the first organisation admin was added on 30 November 2026. The access controls were verified through the hosted API on a separate staging project with the same migrations and settings. See [deployment notes](deployment.md) for the current hosted state, the remaining hosted checklist and the approval boundary. Do not distribute the app at a real lecture yet: anonymous submissions, shared rate limits, invitation flows, full moderation and Realtime recovery are not implemented.

Sources used for implementation: [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [CLI configuration](https://supabase.com/docs/guides/local-development/cli/config) and the Next.js documentation bundled with the installed framework.
