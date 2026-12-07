# Current status

Last updated 5 December 2026 (task M0-002). This page describes what exists today. Historical milestone records stay in `.10x/` and `docs/review.md`. For the full assessment behind these notes, see the M0-001 repository audit in [PR #5](https://github.com/devProMaleek/majlis-qa/pull/5), which adds it as `docs/m0-001-repository-audit.md`. The risk IDs below (H1, M5 and so on) refer to that audit.

## Product requirements

PRD v1.0 has been approved by the product owner but **is not yet in this repository**. Once it is supplied verbatim, it will live at `docs/PRD.md` and become the authoritative product specification. Until then, compare nothing against remembered or summarised requirements; follow-up F1 below tracks it.

## What works and what is a preview

| Area | State |
| --- | --- |
| Staff sign-in (`/auth/sign-in`), session refresh, sign-out | Real. Supabase Auth with email and password; public sign-up is off. |
| Staff page (`/staff`) | Real, read-only. Shows the signed-in user's organisation memberships and assigned sessions through RLS. |
| Database: organisations, memberships, events, lecture sessions, moderator assignments, questions | Real schema with grants and RLS on every table. Organisations and organisation admins can only be created with privileged SQL. An organisation admin can create and edit events and lecture sessions through the Data API (grants and RLS allow it, and the backend tests cover it), but there is no admin UI for it. |
| Opening and closing a lecture session | Database function only (`set_session_status`, admins only, one open session per event). No UI calls it. |
| Attendee page (`/e/[organisationSlug]/[eventSlug]`) | **Non-functional preview.** Only the hardcoded sample `dcl/kbc-2026` resolves, the submit button is disabled and nothing is sent. `/` redirects to it. |
| Moderator and admin screens (`/preview/moderator`, `/preview/admin`, `/preview/design-system`) | Previews with invented sample data and disabled actions. |
| Question submission, moderation actions, Realtime, staff invitations, publishing, QR codes | Not implemented. |

**The public event URL is not operational.** `https://majlis-qa.vercel.app/e/dcl/kbc-2026` serves the sample preview, and production is behind Vercel Authentication, so attendees could not open it anyway (F2). Do not publish or print a QR code for it, and do not describe the attendee journey as working.

## Environments

| Environment | What it is | Data |
| --- | --- | --- |
| Local | This app's isolated Supabase stack (`majlis-qa-foundation`, ports 54391–54394), started with `npm run backend:start`. See [backend-foundation.md](backend-foundation.md). | Generated review accounts and invented records |
| Staging | Supabase project `majlis-qa-staging` (us-east-1, Free plan). Used by Vercel preview deployments and by `npm run test:backend:staging`. See [staging-tests.md](staging-tests.md). | Invented test data only |
| Production | Vercel project `majlis-qa` (https://majlis-qa.vercel.app, deployed from `main`, behind Vercel Authentication) and Supabase project `supabase-apricot-grass` (us-east-1, Free plan). See [deployment.md](deployment.md). | One organisation (Deen Communications, `dcl`) and its first admin; no events, sessions or questions |

## Completed milestones

| Date (2026) | Milestone | Record |
| --- | --- | --- |
| 23 November | Responsive application-shell previews | ADR 001, [review.md](review.md) |
| 23 November | Backend foundation: schema, RLS, staff sign-in, local test harness (PR #1) | ADR 002, [backend-foundation.md](backend-foundation.md) |
| 29 November | Vercel project and Deployment Protection; production Supabase migrated and its Auth/API settings applied | [deployment.md](deployment.md) |
| 30 November | First organisation admin; staging Supabase project; backend suite passing against staging (PRs #3, #4) | [deployment.md](deployment.md), [staging-tests.md](staging-tests.md) |
| 1 December | Claude Code project setup (PR #2); M0-001 repository audit (PR #5, open) | `CLAUDE.md`; the audit in [PR #5](https://github.com/devProMaleek/majlis-qa/pull/5) |
| 5 December | M0-002: CI workflow, `cross-spawn` lockfile update, documentation alignment | This page |

## Tests and CI

| Suite | Command | Where it runs |
| --- | --- | --- |
| Unit (26 tests) | `npm run test:unit` | Locally and in CI |
| Backend (30 tests against real PostgreSQL, Auth and Data API) | `npm run test:backend` | Locally and in CI, against the isolated local stack |
| Backend against hosted staging | `npm run test:backend:staging` | By hand only; needs staging credentials (see [staging-tests.md](staging-tests.md)) |
| Browser (68 runs: 17 tests at 4 Chromium viewport widths) | `npm run test:e2e` | Locally and in CI |
| Lint, typecheck, production build | `npm run lint`, `npm run typecheck`, `npm run build` | Locally and in CI |

**CI** (`.github/workflows/ci.yml`) runs on every pull request to `main`, in two jobs:

- **Checks:** install from the lockfile, typecheck, lint, unit tests, and a production build without Supabase settings.
- **Backend and browser:** start the isolated local Supabase stack inside the runner, generate local environment files, seed the review accounts, run the backend tests, build against the local stack, then run the browser tests.

It uses no repository secrets and never reaches a hosted Supabase project. A failing step fails the run. Check the pull request's own checks for results; this page does not record them.

**Not in CI yet:**

- the staging suite, which is deliberately manual because it needs staging credentials
- Safari/WebKit and Firefox browser projects, which are not configured
- load tests, which do not exist yet
- a dependency-audit gate

## Design references

- **Figma file:** https://www.figma.com/design/Hy3mVWRxNcOPgTglY5yMyY
- **Approved visuals:** the `FINAL` frames `12:65`, `12:103`, `12:136`, `12:194`, `12:235` and `12:298`.
- **UX specifications:** the `ARCHIVE` frames are historical journey specifications, not the approved appearance.
- **Current screens:** these were built from ARCHIVE frames and have not yet been rebuilt to FINAL (F6).

Details are in [design-audit.md](design-audit.md).

## Follow-up items

Conflicts with the PRD can only be listed once the PRD is in the repository (F1). The items below are known gaps against the product direction in the M0 task briefs and the M0-001 audit. Each needs its own task; none is fixed here.

| ID | Follow-up | Notes |
| --- | --- | --- |
| F1 | Add the approved PRD verbatim as `docs/PRD.md`, point `README.md` and `CLAUDE.md` at it, then record every conflict between the implementation and the PRD | Blocked: the PRD text has not been supplied |
| F2 | Make the production event page reachable without a Vercel login while previews stay protected, or serve it another way; choose the domain the QR code will use | Audit risk H6. Decide before the attendee task |
| F3 | Replace the sample attendee route and the `/` redirect with real event lookup before any QR code is produced | Audit risk M5 |
| F4 | Remove the unused integration secrets from the production (and preview) runtime | Exact changes in [deployment.md](deployment.md#environment-variables). Needs separate approval; not done |
| F5 | Resolve the development-only `minimatch` advisories (GHSA-cf2h-pxjq-68xw high, GHSA-c859-jr93-m5j4 moderate, GHSA-3924-r96c-gp9w low). Partly caused by this repository's own `overrides` entry pinning `@ts-morph/common`'s `minimatch` to 11.0.1 | Production dependencies have no findings |
| F6 | Rebuild the attendee, moderator and admin screens to the FINAL frames | Audit risk H1 |
| F7 | Custom SMTP for invitations and password recovery; review CAPTCHA and admin MFA | Audit risk H4, finding D7 |
| F8 | Decide hosting region and Supabase plan for the live event | Audit risks M1, H5 |
| F9 | Build the missing journeys: event administration and publishing, anonymous submission with rate limits and safe retries, moderation transitions, Realtime, invitations, QR | Audit section 10 |
| F10 | Add WebKit/Safari to the browser tests, plus monitoring, a load test and a live-event runbook | Audit risks M7, H5 |
