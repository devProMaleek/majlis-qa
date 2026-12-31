# Current status

Last updated 30 December 2026. This page describes what exists today. Historical milestone records stay in `.10x/` and `docs/review.md`. For the full assessment behind these notes, see the M0-001 repository audit in [PR #5](https://github.com/devProMaleek/majlis-qa/pull/5), which adds it as `docs/m0-001-repository-audit.md`. The risk IDs below (H1, M5 and so on) refer to that audit.

## Product requirements

[PRD v1.0](PRD.md), approved by the product owner on 30 November 2026, is the authoritative product specification. Its first pilot, the Knowledge Builder Course (KBC) in Lagos, Nigeria, ran from 25 to 27 December 2026 ([results](kbc/results.md)). The [PRD gap analysis](prd-gap-analysis.md) compares the implementation with every business rule, functional requirement and acceptance criterion. In short, attendees can send questions from the event page, and moderators open and close question time, select questions and read them out from the moderator screen. The admin screens for events, lectures and staff do not exist yet, so KBC was set up with reviewed SQL ([kbc/setup.md](kbc/setup.md)) and the acceptance criteria for those screens are not met.

## What works and what is a preview

| Area | State |
| --- | --- |
| Staff sign-in (`/auth/sign-in`), session refresh, sign-out | Real. Supabase Auth with email and password; public sign-up is off. |
| Staff page (`/staff`) | Real. Lists the lectures the signed-in user can moderate (assigned lectures, or every lecture of an organisation they administer) with each one's status and a Moderate link, then a question download for each of their events, then their organisation memberships, all through RLS. |
| Question downloads (on `/staff`) | Real. "Download questions (Excel)" gives one file for each event, with only the lectures the signed-in user can access: lecture, time, question and status. The database function `export_event_questions` decides what goes in and records each download in `question_exports`, without the questions. The migration was applied to staging and production on 31 December, before PR #22 was merged ([deployment.md](deployment.md), step 10). |
| Database: organisations, memberships, events, lecture sessions, moderator assignments, questions | Real schema with grants and RLS on every table. Organisations and organisation admins can only be created with privileged SQL. An organisation admin can create and edit events and lecture sessions through the Data API (grants and RLS allow it, and the backend tests cover it), but there is no admin UI for it. |
| Opening and closing a lecture session | Real, on the moderator screen. "Open questions" and "Close questions" (with a confirmation) call `set_session_status`, which allows organisation admins and the lecture's assigned moderators and keeps one open session per event. Each change is recorded in `session_activity`. Moderator access and the audit trail are applied to staging (14 December) and production (22 December). |
| Question submission | Database functions (`submit_question`, `attendee_event_state`, `resolve_short_code`): rate limited, with safe retries. The attendee page and short addresses call them. They are applied to staging (14 December) and production (22 December). |
| Moderation actions | Database function `transition_question`, with an audit trail in `question_activity` and private Realtime signals for the lecture's staff. Realtime checks that access when a client joins and when its access token refreshes, so a moderator removed from a lecture can receive its content-free signals for up to an hour. The moderator screen calls it. It is applied to staging (14 December) and production (22 December). |
| Attendee page (`/e/[organisationSlug]/[eventSlug]`) | Real, built to the FINAL frames `12:65` and `12:103`. Reads the published event and its open lecture from the database, checks for the open lecture through a shared answer that Vercel keeps for a few seconds ([how it works](kbc/load-test.md#shared-lecture-check)), every 30 seconds while waiting, every 2 minutes while one is open and when the attendee returns to the page, and sends questions anonymously. It confirms only after the database stores the question, keeps the draft on the device after a failed or unconfirmed send, and retries with the same submission ID. It shows sending, sent, too short, unconfirmed, offline, rate-limited, closed and unavailable states; a saved draft stays visible and can be sent while the lecture check fails. Unknown and unpublished events show the not-found page. When the lecture closes with a question still in the box, the question stays on the device and the page says when the next lecture opens; it is sent to that lecture only when the attendee taps "Send to '<lecture>'", and "Discard question" (with a confirmation) removes it. |
| Home page (`/`) and short addresses (`/[shortCode]`) | Real. `/` explains how to reach an event and links staff sign-in; it no longer redirects. A short code such as `/practice` redirects to its published event, in any letter case. |
| Moderator screen (`/staff/sessions/[sessionId]`) | Real, built to the FINAL frames `12:136` and `12:194`, with the ARCHIVE `5:54` offline behaviour. Only an organisation admin or the lecture's assigned moderator can open it; anyone else, and any malformed ID, gets the not-found page. Shows the lecture's questions with totals, status filters with counts, and a text search. New questions appear without a reload: a Realtime signal (no question text) makes the screen read the list again from the database, which it also does when it joins, every 30 seconds, when the tab becomes visible and when the network returns. A Live, Connecting, Reconnecting or Offline indicator is always shown, with the time of the last update once the list has loaded. Select, dismiss, mark answered, return to queue, reopen and restore follow the PRD section 9 table and change the screen only after the database confirms; a change another moderator made first shows a conflict message and the current state. If no reply arrives, the screen says it couldn't confirm the change rather than calling it unsaved, and it never claims a refresh that failed. A question with an action still waiting can't be acted on again, while other questions stay available. Actions pause only while the device is offline. When Realtime cannot connect, the screen says live updates are paused and still reads the list every 30 seconds. Requests give up after 10 seconds, so a stalled one cannot hold up later reloads. A lecture with more than 1,000 questions lists the newest 1,000 and says so. Under the lecture title, the lecture's status and an "Open questions" or "Close questions" button; closing asks for confirmation. Opening a lecture while another in the event is open is refused with a message naming the open one, a change from an out-of-date screen is refused and the status refreshed, and a change made elsewhere shows when the moderator comes back to the screen or the tab, or within 30 seconds. "Open reading mode" shows the selected questions one at a time in large text, full screen, in selection order, with Previous and Next (or the arrow keys), "Mark answered" and Close (or Escape); it keeps the screen awake where the browser allows. It marks one question answered at a time: that question is held, in reading mode and the list alike, until its reply arrives, and a failure names the question by its opening words. |
| Attendee sample (`/preview/attendee`) | The original sample screen, kept with the other previews. Nothing is sent. |
| Moderator and admin screens (`/preview/moderator`, `/preview/admin`, `/preview/design-system`) | Previews with invented sample data and disabled actions. |
| QR codes (`npm run qr -- <address>`) | A script writes print-ready SVG and PNG files to `artifacts/qr/`, only for an https address that answers 200 and isn't local or another `vercel.app` deployment, so a code is never made for a page behind the Vercel login or a preview. It can't tell a mistyped or unpublished event, whose pages also answer 200, so a printed proof is scanned first. The KBC code uses `/e/dcl/kbc-2026` (product owner, 14 December 2026). |
| KBC setup | Reviewed SQL templates for the event, lectures, moderators, publishing, the rehearsal and retention ([kbc/setup.md](kbc/setup.md)). Each block checks itself and saves nothing when a check fails; every block, refusals included, was tried on the local stack on 16 December 2026. KBC 2026 was set up in production on 25 December with adapted copies ([how](kbc/results.md#how-it-was-set-up)). Also a one-page live-event [runbook](kbc/runbook.md). |
| Staff invitations, publishing and event setup screens | Not implemented. For KBC they were done with the SQL above. |

**The first live event is over.** Attendees sent 158 questions through https://majlis-qa.vercel.app/kbc from 25 to 27 December, and no outage was reported. No lecture is open now, so the page shows "Questions closed". Far fewer people used it than planned for, so a full hall is still tested only on staging. The [results](kbc/results.md) list what went wrong, what to change and what is still to do.

## Environments

| Environment | What it is | Data |
| --- | --- | --- |
| Local | This app's isolated Supabase stack (`majlis-qa-foundation`, ports 54391–54394), started with `npm run backend:start`. See [backend-foundation.md](backend-foundation.md). | Generated review accounts and invented records |
| Staging | Supabase project `majlis-qa-staging` (us-east-1, Free plan). Used by Vercel preview deployments and by `npm run test:backend:staging`. Has all eight migrations (the last on 31 December). See [staging-tests.md](staging-tests.md). | Invented test data only |
| Production | Vercel project `majlis-qa` (https://majlis-qa.vercel.app, deployed from `main`, public since 23 December) and Supabase project `supabase-apricot-grass` (us-east-1, Free plan). Restored from its pause on 22 December, and has all eight migrations (the last on 31 December). See [deployment.md](deployment.md). | One organisation (Deen Communications, `dcl`), its first admin and one shared moderator account; KBC 2026 with nine lectures and 158 questions, to be deleted on or after 26 January 2027; and the temporary `kbc-rehearsal` event with two lectures and 11 questions, not yet deleted |

## Completed milestones

| Date (2026) | Milestone | Record |
| --- | --- | --- |
| 23 November | Responsive application-shell previews | ADR 001, [review.md](review.md) |
| 23 November | Backend foundation: schema, RLS, staff sign-in, local test harness (PR #1) | ADR 002, [backend-foundation.md](backend-foundation.md) |
| 29 November | Vercel project and Deployment Protection; production Supabase migrated and its Auth/API settings applied | [deployment.md](deployment.md) |
| 30 November | First organisation admin; staging Supabase project; backend suite passing against staging (PRs #3, #4) | [deployment.md](deployment.md), [staging-tests.md](staging-tests.md) |
| 1 December | Claude Code project setup (PR #2); M0-001 repository audit (PR #5, open) | `CLAUDE.md`; the audit in [PR #5](https://github.com/devProMaleek/majlis-qa/pull/5) |
| 5 December | M0-002: CI workflow, `cross-spawn` lockfile update, documentation alignment | This page |
| 14 December | PRD v1.0 added to the repository; implementation compared with it | [PRD.md](PRD.md), [prd-gap-analysis.md](prd-gap-analysis.md) |
| 14 December | Question submission and moderation backend (PRs #7, #8); their five migrations applied to staging | [backend-foundation.md](backend-foundation.md), [deployment.md](deployment.md) |
| 22 December | Full-hall load test passed on staging; the five migrations applied to production | [kbc/load-test.md](kbc/load-test.md#results), [deployment.md](deployment.md) |
| 23 December | Production opened to the public; rehearsal on production | [deployment.md](deployment.md), [kbc/results.md](kbc/results.md#how-it-was-set-up) |
| 25 to 27 December | KBC 2026, the first live event | [kbc/results.md](kbc/results.md) |
| 31 December | Question export migration applied to staging and production; the full backend suite passed against staging (PR #22) | [deployment.md](deployment.md), [staging-tests.md](staging-tests.md#results) |

## Tests and CI

| Suite | Command | Where it runs |
| --- | --- | --- |
| Unit (119 tests) | `npm run test:unit` | Locally and in CI |
| Backend (82 tests against real PostgreSQL, Auth, Data API and Realtime) | `npm run test:backend` | Locally and in CI, against the isolated local stack |
| Backend against hosted staging | `npm run test:backend:staging` | By hand only; needs staging credentials (see [staging-tests.md](staging-tests.md)) |
| KBC load test (k6 attendees, and the time for questions to appear on the moderator screen) | `npm run load:attendee`, `npm run load:latency` | By hand only, on staging, never production; needs staging credentials and Docker (see [kbc/load-test.md](kbc/load-test.md)) |
| KBC page timing (the attendee page on a slow connection) | `npm run load:page` | By hand only. It is five page loads from one browser, so it may point at production: at the rehearsal (hosted checkpoint H8) it times the rehearsal page there, which needs no bypass token (see [kbc/load-test.md](kbc/load-test.md)) |
| Browser (383 runs: 86 tests at 4 Chromium viewport widths, plus the 25 attendee tests, the 13 download tests and the accessibility-check test on WebKit as an iPhone 13; some tests run at one width only and skip the others). Axe checks WCAG 2.2 AA rules once fading controls have settled | `npm run test:e2e` | Locally and in CI |
| Lint, typecheck, production build | `npm run lint`, `npm run typecheck`, `npm run build` | Locally and in CI |

**CI** (`.github/workflows/ci.yml`) runs on every pull request to `main`, in two jobs:

- **Checks:** install from the lockfile, typecheck, lint, unit tests, and a production build without Supabase settings.
- **Backend and browser:** start the isolated local Supabase stack inside the runner, generate local environment files, seed the review accounts, run the backend tests, build against the local stack, then run the browser tests.

It uses no repository secrets and never reaches a hosted Supabase project. A failing step fails the run. Check the pull request's own checks for results; this page does not record them.

**Not in CI yet:**

- the staging suite, which is deliberately manual because it needs staging credentials
- a Firefox browser project, which is not configured
- load tests, which are run by hand against staging ([kbc/load-test.md](kbc/load-test.md))
- a dependency-audit gate

## Design references

- **Figma file:** https://www.figma.com/design/Hy3mVWRxNcOPgTglY5yMyY
- **Approved visuals:** the `FINAL` frames `12:65`, `12:103`, `12:136`, `12:194`, `12:235` and `12:298`.
- **UX specifications:** the `ARCHIVE` frames are historical journey specifications, not the approved appearance.
- **Current screens:** the attendee page follows the FINAL frames `12:65` and `12:103`, and the moderator screen follows `12:136` and `12:194`. The previews under `/preview` were built from ARCHIVE frames and have not been rebuilt to FINAL; rebuilding the admin and design-system previews is F6.

Details are in [design-audit.md](design-audit.md).

## Follow-up items

The items below are the main gaps against the PRD and the M0-001 audit. The [PRD gap analysis](prd-gap-analysis.md) has the full requirement-by-requirement comparison. Each item needs its own task; none is fixed here.

| ID | Follow-up | Notes |
| --- | --- | --- |
| F1 | Add the approved PRD verbatim as `docs/PRD.md`, point `README.md` and `CLAUDE.md` at it, then record every conflict between the implementation and the PRD | **Resolved** on 14 December 2026: [PRD.md](PRD.md) and [prd-gap-analysis.md](prd-gap-analysis.md) |
| F2 | Make the production event page reachable without a Vercel login while previews stay protected, or serve it another way; choose the domain the QR code will use | Audit risk H6. **Resolved** on 23 December 2026: Vercel's Standard Protection leaves https://majlis-qa.vercel.app public and keeps previews behind the login. The QR code uses that domain |
| F3 | Replace the sample attendee route and the `/` redirect with real event lookup before any QR code is produced | Audit risk M5. **Resolved** on 14 December 2026: the event page reads the database, `/` is a landing page and the sample moved to `/preview/attendee` |
| F4 | Remove the unused integration secrets from the production (and preview) runtime | Exact changes in [deployment.md](deployment.md#environment-variables). Needs separate approval; not done |
| F5 | Resolve the development-only `minimatch` advisories (GHSA-cf2h-pxjq-68xw high, GHSA-c859-jr93-m5j4 moderate, GHSA-3924-r96c-gp9w low). Partly caused by this repository's own `overrides` entry pinning `@ts-morph/common`'s `minimatch` to 11.0.1 | Production dependencies have no findings |
| F6 | Rebuild the admin and design-system screens to the FINAL frames (the attendee page and the moderator screen are done) | Audit risk H1. Also covers the desktop sidebar (PRD 12.5) and the PRD's error colour (PRD 12.1), which no screen has yet. The admin and design-system rebuild is deferred until after KBC ([KBC pilot deviations](prd-gap-analysis.md#kbc-pilot-deviations-prd-section-21)) |
| F7 | Custom SMTP for invitations and password recovery; review CAPTCHA and admin MFA | Audit risk H4, finding D7 |
| F8 | Keep the live event within the free hosting plans | Audit risks M1, H5. **Decided** on 16 December 2026: KBC runs on Supabase Free and Vercel Hobby, because paid plans (about $55 a month) aren't affordable for the pilot, and both Supabase projects stay in us-east-1, as the KBC design decided. The limits that matter, from Supabase's and Vercel's pages on 16 December: one Supabase allowance of 5 GB of data out a month, shared by production and staging; Supabase's smallest database server (Nano: shared CPU, 0.5 GB of memory); no automatic Supabase backups; and Vercel Hobby's monthly usage limits, where going over pauses the whole Vercel team for 30 days. Vercel's terms limit Hobby to personal or non-commercial use. Supabase pauses Free projects after about a week without activity: on 14 December 2026 both projects were paused, and only staging has been restored. The staging load test (hosted checkpoint H7) shows whether the server copes. **It failed on 21 December 2026:** after about 9 minutes staging nearly stopped answering the attendees' lecture checks, probably short of memory ([kbc/load-test.md](kbc/load-test.md#results)). On 22 December the product owner chose to have the attendee page check every 30 seconds instead of 15 and to test again. **That test failed too, on 22 December,** after about 2 and a half minutes: the server was already short of memory when it started. Data use is not a problem (0.13 GB of 5 GB so far). A bigger server needs a paid plan, which isn't affordable, so the product owner chose the same day to have Vercel answer the phones' lecture checks ([kbc/load-test.md](kbc/load-test.md#shared-lecture-check)). **With that change, and staging restarted just before, the full test passed the same afternoon:** all 2,164 requests were answered and all 501 questions reached the moderators. The admin restarted production's Supabase project each morning of KBC ([runbook](kbc/runbook.md#before-each-day)). **KBC stayed far inside the free limits** ([figures](kbc/results.md#hosting)) |
| F9 | Build the missing PRD milestones M2 to M5: staff management with invitations, event publishing and archiving, anonymous submission with rate limits and safe retries, moderation transitions with an audit trail, Realtime, QR codes | Audit section 10; PRD sections 8 and 16 |
| F10 | Add monitoring, a load test and a live-event runbook (WebKit browser tests were added on 14 December 2026) | Audit risks M7, H5. The product owner expects over 1,000 attendees per lecture (14 December 2026). The KBC [runbook](kbc/runbook.md) and [load-test scripts](kbc/load-test.md) are written and the scripts tried locally (16 December 2026); the staging run is hosted checkpoint H7, which failed on 21 December and the morning of 22 December, then passed that afternoon (F8). For KBC, monitoring stays with the Vercel and Supabase dashboards |
| F11 | Resolve three conflicts with the PRD: let assigned moderators open and close their sessions (FR-SES-005, FR-SES-006, section 11); raise the question minimum to 10 characters (FR-QST-007); check WCAG 2.2 AA rules in the accessibility tests (section 13.5) | **Resolved** on 14 December 2026: the 10-character minimum (PR #7) and moderator session control (PR #8) are database migrations, and the accessibility tests check WCAG 2.2 AA rules. See the [gap analysis](prd-gap-analysis.md) |
| F12 | Add a platform administrator role with authorised, audited access to questions (section 5.4), and document a retention and deletion policy (section 13.4; 30 days after the event is proposed) | Privileged database access is currently unrestricted and unaudited; for KBC it stays with the product owner. **Retention for KBC is documented:** its questions and their activity are deleted with reviewed SQL on or after 26 January 2027, unless the organisers ask otherwise ([kbc/setup.md](kbc/setup.md#7-retention)). Deletion is not automated, and later events need their own decision |
