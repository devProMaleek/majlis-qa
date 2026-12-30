# PRD gap analysis

Compares the implementation with [PRD v1.0](PRD.md) as of 16 December 2026: `main` after PR F (#14), with the seven migrations in `supabase/migrations/`, the screens under `src/` and the tests under `tests/`. It records discrepancies only; nothing here has been implemented. Requirement IDs (BR, FR, AC) are the PRD's own.

Updated 14 December 2026 for the attendee page (PR C): the public question submission (FR-QST) rows, the three resolved conflicts in the summary, and the accessibility row.

Updated 15 December 2026 for the moderator screen (PR D): the summary, BR-019 and BR-020, the moderation (FR-MOD) rows, the moderator role, Question Activity, the moderator screen, Realtime, M5 and AC-011 to AC-014.

Updated 15 December 2026 for session controls and reading mode (PR E): the summary, BR-007, FR-SES-005 to FR-SES-010, FR-QST-002 to FR-QST-004, FR-MOD-011, the moderator role, the moderator screen, M3, M5 and AC-003.

Updated 16 December 2026 for KBC readiness (PR F): the summary, BR-004, privacy, load, M6, AC-004, and the new [KBC pilot deviations](#kbc-pilot-deviations-prd-section-21) section.

Updated 16 December 2026 in a full refresh against the code, migrations and tests after PR F: the opening paragraph, the summary, BR-005, BR-009 to BR-011, BR-015 to BR-018, FR-QST-014, the attendee role, the design source and attendee screen notes, M3, M4, AC-005 to AC-009, AC-016, AC-017 and the CAPTCHA row of the KBC pilot deviations. Every other row was checked and still holds.

Updated 27 December 2026 after KBC 2026 ([results](kbc/results.md)): the summary, BR-004, FR-QST-001, load, M3 to M7, AC-004 to AC-009 and AC-012 to AC-014. The other rows were not checked again.

Updated 30 December 2026 for question downloads: FR-MOD-016, AC-019, the two staff roles, the data model, the security row and AC-015. The migration is not yet applied to staging or production.

## Summary

- **Matches the PRD:** the data model's core entities, tenant isolation, one open session per event, the session and question status values, manual session state changes protected against conflicting requests, staff-only question reads, anonymous question submission (confirmed only once stored and safe to retry; its rate limit is partial, see FR-QST-014), moderation with an audit trail and live updates, disabled public sign-up, the visual tokens and Inter typography.
- **Used live:** the attendee page, moderator screen and session controls were used in production at KBC 2026, from 25 to 27 December 2026. Attendees sent 158 questions ([results](kbc/results.md)).
- **Prepared in the database but not usable yet:** event and session creation by organisation admins through the Data API; no screen calls it.
- **Missing:** the admin screens (publishing and archiving, invitations, staff management; staff open and close sessions from the moderator screen), QR code management in the app (a script makes the printed code), the platform administrator role, automated retention (the KBC policy is documented), and monitoring.
- **Conflicts to resolve:**
  - ~~Moderators cannot open or close sessions, although the PRD lets assigned moderators do so.~~ Resolved: assigned moderators can (PR #8).
  - ~~The database accepts 1-character questions, while the PRD minimum is 10.~~ Resolved: the minimum is 10 (PR #7).
  - ~~The accessibility tests check WCAG 2.1 AA, while the PRD targets WCAG 2.2 AA.~~ Resolved: the tests check WCAG 2.2 AA rules (PR C).
  - The error colour differs from the PRD's.
  - There is no desktop sidebar.
  - Hosting sits in us-east-1 for a pilot in Lagos.

## Business rules

| Rule | State | Notes |
| --- | --- | --- |
| BR-001 to BR-003 (organisations own events; events own sessions) | Met | Foreign keys, including composite keys that block cross-tenant links (`database.test.ts`). |
| BR-004 Stable public QR-code URL | Partly | `/e/{organisationSlug}/{eventSlug}` uses slugs that cannot change, even with privileged SQL, and reads the published event from the database. `npm run qr` makes print-ready SVG and PNG files for that address, only after checking it answers 200 rather than redirecting to the Vercel login. The KBC code was made with it on 25 December 2026, once the event was published in production. There is no QR management in the app. |
| BR-005 Public page resolves the active session | Met | The event page shows the published event and its open lecture's title and lecturer, from the database (`attendee_event_state`) through a shared answer that can be up to about 30 seconds old, or 5 minutes if the database stops answering. It checks again every 30 seconds while waiting for a lecture, every 2 minutes while one is open, and when the attendee returns to the page, so it follows a lecture opened from the moderator screen without a reload (`attendee.spec.ts`, `session-control.spec.ts`, `submission.test.ts`). |
| BR-006 One session accepting questions | Met | Partial unique index plus `set_session_status`, tested under concurrent activation (`concurrency.test.ts`). |
| BR-007 Manual opening and closing | Met | Only `set_session_status` changes status; there is no automatic scheduling. The moderator screen's "Open questions" and "Close questions" buttons call it. |
| BR-008 Publishing does not open sessions | Met by design | `published_at` and session status are independent. There is no publish action yet (see FR-EVT-006). |
| BR-009 No attendee registration | Met | The attendee page needs no sign-in and asks for no personal details, and anonymous Auth sign-in is disabled. A question is sent with a submission ID and a random device ID made on the phone (`draft-store.test.ts`); the database keeps the device ID only as a salted hash for the rate limit, never with the question (`submission.test.ts`). |
| BR-010, BR-011 Correct session; no silent move | Met | Questions reference session, event and organisation together, and `session_id` cannot be updated. `submit_question` stores a question only in the lecture it names, and refuses it if that lecture is not open rather than moving it (`submission.test.ts`). On the attendee page a draft stays with the lecture it was started in; when another lecture opens, it goes there only after the attendee taps "Send to '<lecture>'" (`session-control.spec.ts`, `attendee.spec.ts`). |
| BR-012 to BR-014 Questions private and tenant-isolated | Met for the Data API | Anonymous and outsider reads are denied; admins see their organisation's questions; moderators see only assigned sessions (`database.test.ts`, `api.test.ts`). |
| BR-015, BR-016 Durable persistence; no duplicates on retry | Met | The attendee page confirms a question only after `submit_question` replies that it is stored. A retry with the same submission ID stores nothing new, even after the lecture has closed, and `unique (session_id, submission_id)` backs this in the table (`submission.test.ts`, `attendee.spec.ts`). |
| BR-017, BR-018 Closing and reopening keep questions | Met by design | Status changes never touch questions, and a closed session can be reopened. Closing refuses new questions, including one sent while the lecture is closing, and a question stored before the close is kept (`submission.test.ts`, `concurrency.test.ts`). No test reopens a lecture and checks its earlier questions. |
| BR-019 Moderator status changes persisted and validated | Met | `transition_question` allows only the section 9 changes, checks the expected revision and records each change; direct writes to `questions` are denied (`moderation.test.ts`, `database.test.ts`). |
| BR-020 Realtime is not the authoritative store | Met | Realtime signals carry only a question ID and revision. The moderator screen reads questions from the database after each signal, when it joins, every 30 seconds, when the tab becomes visible and when the network returns. |

## Functional requirements

### Organisation management (FR-ORG)

| Requirement | State | Notes |
| --- | --- | --- |
| FR-ORG-001 Platform administrators provision organisations | Partly | Done with reviewed privileged SQL. No platform administrator role exists (see Roles). |
| FR-ORG-002 Unique ID and public slug | Met | |
| FR-ORG-003 Admins update organisation details | Partly | The Data API allows admins to update the organisation name only. No UI. |
| FR-ORG-004, FR-ORG-005 Email invitations accepted before access | Not met | No invitation table, flow or email delivery. Production Auth still uses Supabase's built-in email sender (no custom SMTP). |
| FR-ORG-006 Admins manage staff roles and assignments | Not met | Memberships and assignments have no browser write grants, deliberately, so only privileged SQL can change them. |
| FR-ORG-007 Organisation isolation | Met | See BR-012 to BR-014. |

### Event management (FR-EVT)

| Requirement | State | Notes |
| --- | --- | --- |
| FR-EVT-001, FR-EVT-002, FR-EVT-004 Create events as drafts; many per organisation | Partly | Admins can insert events through the Data API, and an event without `published_at` is a draft. No UI. |
| FR-EVT-003 Title, slug, dates, optional description | Met | Stored as `name`, `slug`, `starts_on`, `ends_on`, `description`. |
| FR-EVT-005, FR-EVT-009 Stable identifier; slug unique within organisation | Met | |
| FR-EVT-006 Publish after required information is supplied | Not met | `published_at` cannot be written through the Data API (tested), so publishing needs privileged SQL. The section 19 publication checks (valid details, at least one session, a usable moderator assignment) are not enforced. |
| FR-EVT-007, FR-EVT-008 Archive; archiving blocks submissions | Not met | No archive state exists. A published event stays public. |

### Lecture sessions (FR-SES)

| Requirement | State | Notes |
| --- | --- | --- |
| FR-SES-001 to FR-SES-003 Create sessions with title, order, optional lecturer | Partly | Admins can insert and edit sessions through the Data API (`title`, `position`, `lecturer_name`). No UI. |
| FR-SES-004 Scheduled, Open, Closed lifecycle | Met | `session_status` enum. |
| FR-SES-005, FR-SES-006 Authorised staff open and close | Met | `set_session_status` accepts organisation admins and the lecture's assigned moderators (PR #8, backend tests). The moderator screen offers "Open questions" and "Close questions", with a confirmation before closing (`session-control.spec.ts`). |
| FR-SES-007, FR-SES-008 Reject a second open session; concurrency-safe | Met | Event row lock and revision check; tested. On screen, a second open is refused with a message naming the lecture still open, and a change from an out-of-date screen is refused and the status refreshed (`session-control.spec.ts`). |
| FR-SES-009, FR-SES-010 Questions kept after closure; reopening allowed | Met | See BR-017, BR-018. A closed lecture shows "Open questions" on the moderator screen, and its questions stay listed. |

### Public question submission (FR-QST)

| Requirement | State | Notes |
| --- | --- | --- |
| FR-QST-001 Public page without authentication | Met | The page needs no sign-in (browser tests run it anonymously against the local stack). Production opens without a Vercel login since 23 December 2026 (`docs/deployment.md`), and attendees sent 158 questions through it at KBC 2026 without signing in ([results](kbc/results.md)). |
| FR-QST-002, FR-QST-003 Event and session details; unavailable state | Partly | The page shows the published event and the open lecture's title and lecturer, and "Questions are closed right now." when nothing is open (browser tests). It checks again every 30 seconds while waiting, every 2 minutes while a lecture is open, and when the attendee returns to the page; a browser test closes one lecture and opens the next from the moderator screen, and the attendee page follows without a reload (`session-control.spec.ts`). |
| FR-QST-004, FR-QST-008 to FR-QST-012 Submission, confirmation, draft retention, idempotency, server-side session checks | Partly | Browser tests show: confirmation only after the row is stored; the draft kept after a failed or unconfirmed send, across a reload and while offline, and cleared after a confirmed send; a retry after an unconfirmed send stores exactly one question, including when the lecture closed before the retry; an edited draft is sent as a new question; a draft the server reports as closed, rate limited or invalid is kept and gets a new submission ID next time; once the server reports a lecture closed, its draft cannot be sent again until a later lecture check shows that lecture open, even after a reload; an edit that only changes surrounding whitespace keeps the same ID (unit test); a saved draft stays visible and can be sent while the lecture check fails. The database rejects closed, scheduled, unpublished and unknown sessions (backend tests). A draft stays with the lecture it was started in: when another lecture opens, it is sent there only after the attendee taps "Send to '<lecture>'", and it can be discarded with a confirmation (`session-control.spec.ts`, `attendee.spec.ts`). |
| FR-QST-005 to FR-QST-007 Non-whitespace content, 10 to 1,000 characters | Met | The database requires 10 to 1,000 characters once surrounding whitespace is removed, counted as Unicode code points (backend tests). The page trims and counts the same way, checked against the database for each whitespace character (backend test), refuses a too-short question without sending it, and its box uses `dir="auto"` (browser tests). |
| FR-QST-013 Attendees cannot read questions | Met | Anonymous reads of `questions` are denied (tested). |
| FR-QST-014 Server-side abuse limits | Partly | The database accepts 3 questions per 5 minutes per device, shared by every request (backend tests); the page shows how long to wait and keeps the draft (browser test). The device ID comes from the caller: the page keeps one in the browser's storage, so clearing that storage, or calling `submit_question` directly with a new ID each time, starts a fresh count. The per-address limit, which the caller cannot choose, applies only when a trusted address header is configured, and none is. |

### Moderation (FR-MOD) and status transitions (section 9)

| Requirement | State | Notes |
| --- | --- | --- |
| FR-MOD-001 View questions for authorised sessions | Met | `/staff/sessions/{id}` opens only for the lecture's assigned moderators and its organisation's admins; RLS limits the reads (`auth.spec.ts`, backend tests). |
| FR-MOD-002, FR-MOD-012, FR-MOD-013 Live updates, connection status, reconciliation | Met | New questions appear within seconds without a reload. The screen shows Live, Connecting, Reconnecting or Offline and the last update time, and reads the list again after reconnecting (`moderator.spec.ts`). |
| FR-MOD-003, FR-MOD-004, FR-MOD-006 Filters, search, selected queue | Met | Status filters with counts (All, New, Selected, Answered, Dismissed) and a search of question text. The Selected filter lists questions in the order they were selected. |
| FR-MOD-011 Reading mode | Met | "Open reading mode" shows the selected questions one at a time in large text, full screen, with Previous, Next, "Mark answered" and Close; arrow keys move between questions and Escape closes it (`moderator.spec.ts`). The ARCHIVE frame's font-size buttons are not built (see the design audit). |
| FR-MOD-005, FR-MOD-007 to FR-MOD-010 Select, answer, dismiss, restore, reopen | Met | The screen offers only the section 9 actions for each status, with the section 9 names, and `transition_question` enforces the same table (`moderator.spec.ts`, `moderation.test.ts`). |
| FR-MOD-014 No silent overwrites | Met | Each action sends the revision the moderator saw; a stale one is refused, the list is refreshed and the screen says another moderator changed the question (`moderator.spec.ts`, `concurrency.test.ts`). |
| FR-MOD-015 Audit trail | Met | Each status change is recorded in `question_activity` (`moderation.test.ts`). |
| FR-MOD-016 Download questions | Met locally | The staff page gives one Excel file for each event. `export_event_questions` limits it to the lectures the caller can access and records each download in `question_exports` (`export.test.ts`, `export.spec.ts`). Not yet on staging or production. |

## Roles and permissions (section 11)

- **Platform administrator:** no role exists. Organisations and admins are provisioned with privileged SQL, and anyone holding database credentials can read questions without restriction or audit. The PRD requires that access to be exceptional, authorised, restricted and audited (section 5.4).
- **Organisation admin:** can read their organisation's records, create and edit events and sessions, open or close sessions, and download an event's questions. Cannot publish, archive, invite or assign without privileged SQL.
- **Assigned moderator:** can read and moderate the questions of assigned sessions on the moderator screen. Can open and close them on the moderator screen, and download their questions from the staff page.
- **Attendee:** can read published event metadata and the open session, and send anonymous questions to the open session through `submit_question`, limited per device; cannot read questions.

## Data model (section 14)

Present: Organisation, Organisation Membership, Event, Lecture Session, Moderator Assignment, Question. Staff profiles are Supabase Auth users; there is no separate profile table. Question Activity and Session Activity record status changes, and Question Exports records downloads. Missing: **Staff Invitation**.

## Interface (section 12)

- **Visual foundations:** primary, text, background, surface, border, success and warning colours match the PRD exactly, and Inter is the typeface. The error colour is `#b91c1c`, darker than the PRD's `#DC2626`.
- **Responsive layout:** the Tailwind breakpoints match the PRD's bands (640 and 1024 px), and browser tests run at 320, 390, 768 and 1440 px. There is no desktop sidebar at 1024 px and above; every screen uses the same top navigation.
- **Design source:** the attendee page and the moderator screen are built to FINAL frames, the approved direction. The previews (admin, design system, and the sample attendee and moderator screens) still follow ARCHIVE frames; rebuilding the admin and design-system screens is follow-up F6, deferred until after KBC (see [KBC pilot deviations](#kbc-pilot-deviations-prd-section-21)).
- **Attendee screen:** real, at `/e/{organisationSlug}/{eventSlug}`, built to the FINAL frames: the event name and description, the open lecture's title and lecturer, the question box with a character counter, the send button, the privacy note, and status messages for sending, sent, too short, unconfirmed, offline, rate limited and closed. Short codes such as `/practice` redirect to it. `/preview/attendee` keeps the earlier sample screen.
- **Moderator screen:** real, at `/staff/sessions/{id}`, built to the FINAL frames: totals, status filters with counts, search, the question list with actions on phones, and a detail panel with actions on laptops. It shows the connection state and the last update time, and pauses actions while offline. It also opens and closes the lecture and has a full-screen reading mode for selected questions. `/preview/moderator` keeps the earlier sample screen.
- **Administrator screen:** a preview of the overview, setup checklist, sessions, team and QR entry points. All actions are disabled.

## Non-functional requirements (section 13)

| Area | State |
| --- | --- |
| Performance | Not measured. Production Supabase and staging are in us-east-1; the pilot is in Lagos, and nothing has been measured from Nigerian mobile networks (follow-up F8). |
| Reliability | The attendee page keeps an unsent draft on the device and retries with the same submission ID. The moderator screen reloads from the database after reconnecting, gives up on a request after 10 seconds, and keeps reading the list every 30 seconds when Realtime cannot connect (`moderator.spec.ts`). Neither has been tried on venue networks. |
| Security | Authentication, RLS and grants are enforced and tested; SECURITY DEFINER functions are pinned and hidden. The app's browser and server code uses only the publishable key. The Vercel production runtime still holds unused elevated Supabase keys (follow-up F4). Question downloads are recorded; other administrative actions have no audit trail. |
| Privacy | Attendees are anonymous by design. Retention is documented for KBC only: its questions and their activity are deleted with reviewed SQL on or after 26 January 2027, 30 days after the event as section 19 proposes ([kbc/setup.md](kbc/setup.md#7-retention)). Deletion is not automated, and there is no general policy for later events yet. |
| Accessibility | Axe checks WCAG 2.0, 2.1 and 2.2 A and AA rules on the preview screens, the staff sign-in flow, the staff lecture list, the moderator screen, the home page and the attendee page in each state (open, sent, too short, unsent, offline, rate limited, closed, not found) at four Chromium widths, and the attendee page on WebKit as an iPhone 13. No manual screen-reader or keyboard review recorded for real workflows. |
| Monitoring | None. The PRD leaves the tool to be chosen (section 15). |
| Load | Met on staging, on 22 December 2026, with the server restarted just before; a full hall asking Vercel at once is untested. The full-hall test first failed on 21 December 2026: questions and the moderator screen passed, but staging nearly stopped answering attendees' lecture checks after about 9 minutes. Checking half as often, every 30 seconds, failed sooner on the morning of 22 December, with the server short of memory ([results](kbc/load-test.md#results)). Phones now ask Vercel instead of the database ([shared lecture check](kbc/load-test.md#shared-lecture-check)), and the test passed that afternoon. The product owner expects over 1,000 attendees per lecture at KBC (14 December 2026); the production plans are Supabase Free and Vercel Hobby. The load-test scripts and pass bar are in [kbc/load-test.md](kbc/load-test.md); the staging run is hosted checkpoint H7. KBC itself was far lighter than the test, 7 questions in its busiest minute, so it adds no evidence for a full hall ([results](kbc/results.md#hosting)). |

## Technology (section 15)

Matches the PRD: Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui, Supabase PostgreSQL and Auth, Zod, React Hook Form, Vercel, as a single application. Supabase Realtime carries private, content-free signals to the moderator screen. Monitoring is not chosen.

## Milestones (section 16)

| PRD milestone | State |
| --- | --- |
| M0 Product definition | PRD, business rules and design references are in the repository. No prioritised delivery backlog yet. |
| M1 Engineering foundation | Mostly done: project structure, local, staging and production environments, CI, shared tokens and components, staff authentication, migrations. The design system still follows ARCHIVE frames. |
| M2 Organisation management | Schema, memberships and permissions done. Provisioning by privileged SQL only; no organisation management UI. |
| M3 Events and sessions | Schema, admin Data API access and the session state function done; staff open and close sessions on the moderator screen. The stable public URL reads the published event from the database (see BR-004), and production has been open to attendees since KBC 2026 (FR-QST-001). No publishing, archiving, or event or session setup UI; for KBC these were done with reviewed SQL ([kbc/setup.md](kbc/setup.md)). |
| M4 Attendee questions | Done, and used in production at KBC 2026: the public question page, the anonymous submission function, validation, a per-device rate limit that a caller can sidestep with a new device ID (FR-QST-014), confirmation only after storage and safe retries (see FR-QST and AC-005 to AC-009). QR codes come from a script, not the app (AC-004). |
| M5 Moderation | Done: status changes with an audit trail, Realtime signals, the live moderator screen, session controls and reading mode. Status changes were tried in production at the rehearsal on 23 December 2026. At KBC itself moderators opened and closed sessions and read the list, but marked nothing as answered ([results](kbc/results.md)). |
| M6 Event readiness | In progress. CI and automated accessibility checks run on every pull request. For KBC, the QR script, setup SQL, runbook and load-test scripts are written (PR F), and the public page, plans, load test, rehearsal and setup were done by 25 December 2026. Monitoring is still missing (follow-up F10). |
| M7 KBC pilot | Done: 25 to 27 December 2026 ([results](kbc/results.md)). |

## Acceptance criteria (section 17)

| Criterion | State |
| --- | --- |
| AC-001 Admin creates and publishes an event | Not met (create through the Data API only; publishing needs privileged SQL) |
| AC-002 Multiple sessions per event | Met in the database; no UI |
| AC-003 No multiple open sessions | Met in the database (tested) and on the moderator screen, which names the lecture still open |
| AC-004 QR code links to a stable URL | Partly: a script (`npm run qr`, unit tested) made the KBC code on 25 December 2026, for an address that can't change. QR management in the app is deferred |
| AC-005 to AC-009 Anonymous submission, correct session, closed-session rejection, confirmed persistence, idempotent retry | Met: attendees send questions without signing in; each is stored in the open lecture it was sent to; a closed lecture refuses them, including one sent while it closes; confirmation follows storage; and a retry with the same submission ID stores one question (`submission.test.ts`, `concurrency.test.ts`, `attendee.spec.ts`). Attendees sent 158 questions in production at KBC 2026; retries and closed-session refusals weren't checked there |
| AC-010 Unauthorised users cannot read questions | Met for the Data API (tested); privileged database access is unaudited |
| AC-011 Moderators reach their session queue | Met (`auth.spec.ts`) |
| AC-012 to AC-014 Moderation actions, concurrency, reconnection | Met locally (`moderator.spec.ts`: a dropped socket rejoins and signals resume, and the screen catches up after going offline). In production, the rehearsal on 23 December 2026 covered Select, dismiss, mark answered, return to queue and restore, and a question sent while the moderator's phone was locked arrived. There is no record of two moderators acting at once there. Rejoining after the access token expires is not tested. |
| AC-015 Workflows on mobile widths | Partly (the attendee page, staff sign-in, lecture list, question downloads and moderator screen are tested at 320, 390, 768 and 1440 px; the admin screens are still previews) |
| AC-016 Loading, empty, error, unavailable and offline states | Partly: the attendee page and moderator screen have loading, empty or closed, error and offline states. Browser tests cover the attendee page's closed, not-found, offline, unsent, rate-limited and lecture-check-failed states (`attendee.spec.ts`) and the moderator screen's offline and failed-refresh states (`moderator.spec.ts`). The admin screens are still previews |
| AC-017 Backend rate limiting | Partly: the database enforces 3 questions per 5 minutes per device ID, including from parallel requests (`submission.test.ts`, `concurrency.test.ts`). The ID comes from the caller, so a script that sends a new one with each question is not limited, and the per-address limit is off until a trusted address header is configured (see FR-QST-014) |
| AC-018 Security, accessibility and operational readiness checks | Not met (checks not yet agreed) |
| AC-019 A download holds every question the staff member can access, and no others | Met locally (`export.test.ts` for access, `api.test.ts` for more than 1,000 questions, `export.spec.ts` for the file itself) |

## KBC pilot deviations (PRD section 21)

For KBC 2026 the product owner approved, on 14 December 2026, leaving these PRD requirements out of the pilot. They stay in the PRD, and their acceptance criteria stay open until they are built after KBC.

| Deferred | PRD requirements | How KBC runs without it |
| --- | --- | --- |
| Admin screens for events, lectures, publishing, team management and moderator assignment | FR-EVT-001 to FR-EVT-009 as screens, FR-ORG-003, FR-ORG-006, section 12.4 | Reviewed SQL run by the product owner ([kbc/setup.md](kbc/setup.md)) |
| Staff invitations and custom email | FR-ORG-004, FR-ORG-005 (follow-up F7) | The product owner creates moderator accounts in the Supabase dashboard and fixes sign-in problems on site ([kbc/runbook.md](kbc/runbook.md)) |
| Platform administrator role with audited access to questions | Section 5.4 (follow-up F12) | Direct database access stays with the product owner |
| QR code management in the app | Section 12.4 | `npm run qr` makes the print files once |
| Admin preview and design-system pages rebuilt to the FINAL frames | Sections 12.1 and 12.6 (follow-up F6) | Admins use the moderator screen, which is built to FINAL |
| Monitoring beyond the Vercel and Supabase dashboards; automated deletion after the retention period | Sections 13.4 and 15 (follow-ups F10, F12) | The dashboards; deletion with reviewed SQL on or after 26 January 2027 ([kbc/setup.md](kbc/setup.md#7-retention)) |
| CAPTCHA or other bot protection beyond the rate limit | FR-QST-014 and section 18 ask for abuse protection without naming a kind; follow-up F7 reviews CAPTCHA | 3 questions per 5 minutes per device ID. It limits the page as attendees normally use it, but not a caller that sends a new ID with each question (FR-QST-014); moderators dismiss spam |
| Hosting closer to Lagos | Follow-up F8 | Both Supabase projects stay in us-east-1 |

Acceptance criteria left open by these deviations: AC-001 (admins create and publish events in the app), the admin workflows in AC-015, and the admin and operational parts of AC-018.
