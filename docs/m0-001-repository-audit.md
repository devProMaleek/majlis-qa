# Majlis Q&A: Task M0-001, Repository Audit

**Date:** 1 December 2026
**Auditor:** Claude Code (implementation engineer)
**Mode:** Read-only. No files, dependencies, migrations or hosted settings were changed.

> Saved to the repository on 5 December 2026, after product-management review. This is a point-in-time record: it describes `main` at `8ad7120` as of 1 December 2026 and is not updated as the code changes.
>
> **Revised on 5 December 2026 after code review**, so this differs from the version product management reviewed:
>
> - added the conflict between Vercel Deployment Protection and anonymous attendees (Risk H6, Appendix A question 13)
> - corrected the description of the `SELECT` grants (section 5.2)
> - noted that older preview deployments keep production variables (section 3)

## Scope, sources and limitations

**What was audited.** The `main` branch at `8ad7120` (1 December 2026). It includes three pull requests the owner merged that morning. None of them changed application code (`src/`) or migrations (`supabase/migrations/`); they added tooling, tests, config and docs:

| PR | Merge commit | What it added |
| --- | --- | --- |
| #2 | `70129cb` | Claude Code project settings (`CLAUDE.md`, `.claude/`) |
| #3 | `97e3858` | `[remotes.production]` and `[remotes.staging]` blocks in `supabase/config.toml`; hosted-state documentation in `docs/deployment.md` |
| #4 | `8ad7120` | Backend tests that can target the hosted staging project, with production refused (`docs/staging-tests.md`) |

Merging to `main` also triggers a production deployment on Vercel. The merges did not change the app's code or its environment variables.

**The approved PRD v1.0 is not in the repository.** No PRD file exists anywhere in the repo. This audit measures the code against:

- the product overview in the task prompt
- the Figma file, including its "START HERE / Polished Design System v2 and Codex Notes" frame (`13:32`)
- the repository's own documents and ADRs

Where a behaviour depends on an undocumented decision, it is listed as an open question in Appendix A, not assumed.

**Checks run during this audit**, on the PR #4 branch just before it merged. Its tree is identical to `main` at `8ad7120` for `src/`, `supabase/migrations/`, `scripts/`, `tests/` and `package.json`:

| Check | Result |
| --- | --- |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm run test:unit` | 26 of 26 passed |
| `npm run build` | Passed |
| `npm audit` | 1 critical finding in development dependencies only; 0 in production dependencies |

**Not re-run.** The backend suite needs the local Supabase stack and writes test data to it, and the browser suite needs that seeded stack. The most recent recorded results are cited instead:

- **Backend, 30 tests:** passed against the hosted staging project on 30 November 2026 (`docs/staging-tests.md`).
- **Browser, 68 test runs:** passed on 23 November 2026 (`.10x/reviews/2026-11-23-backend-qa-report.md`).

**Hosted state** is taken from `docs/deployment.md`, which records work done between 29 and 30 November 2026. Vercel and Supabase settings were not re-queried during this audit.

---

## 1. Executive summary

**What works today:**

- Staff email/password sign-in.
- A multi-tenant PostgreSQL schema with default-deny grants and row-level security (RLS).
- A database rule that allows only one open lecture session per event, plus a protected function for opening and closing sessions.
- A read-only staff page showing the signed-in user's organisations and assigned sessions.
- Production and staging Supabase projects migrated and configured, with the first organisation admin (Deen Communications, slug `dcl`) able to sign in on production.

**What does not exist yet:** every product journey in the overview. There is no way, through the app, to:

- create or publish an event, or add sessions
- open or close a session
- submit a question
- moderate questions
- receive real-time notifications
- invite staff
- generate a QR code

The attendee, moderator and admin screens are **design previews with invented sample data and disabled buttons**.

**Those previews were built from the earlier ARCHIVE Figma frames, not the approved FINAL frames.** The Figma notes say the FINAL frames replace the ARCHIVE frames' appearance. All three product interfaces therefore need to be rebuilt visually, not just connected to data.

**The security work that exists is good and tested.** RLS covers every table, tenant links are enforced by composite foreign keys, privileged functions are kept in an unexposed schema, identity is verified server-side, and revoked access takes effect immediately. The remaining security gaps belong to features not yet built:

- the anonymous submission boundary, with rate limiting and safe retries
- moderation status changes
- Realtime authorisation

**One hosting setting also blocks the attendee journey.** Vercel Authentication currently protects production as well as previews, so an attendee opening the event link would reach a Vercel login page (Risk H6).

**The main risk is time.** The launch target is Deen Communications' KBC 2026 event in December 2026, and today is 1 December 2026. The exact event date is not recorded in the repository. All core journeys are still missing, and so are load testing and a rehearsal. A launch scope and the event date need a product decision first (Risk C1).

---

## 2. Technology stack

| Area | Choice | Evidence |
| --- | --- | --- |
| Framework | Next.js **16.4.6** App Router, with `cacheComponents` and `partialPrefetching` on, and Turbopack. Uses `proxy.ts`, Next 16's replacement for middleware. | `package.json`, `next.config.ts`, `src/proxy.ts` |
| UI runtime | React 19.3.0 | `package.json` |
| Language | TypeScript 5, `strict: true`, `@/*` mapped to `src/*` | `tsconfig.json` |
| Styling | Tailwind CSS 4.3 (tokens defined in CSS with `@theme`), `tw-animate-css` | `src/app/globals.css` |
| Components | shadcn/ui 4.23 (style `radix-nova`, unified `radix-ui` package), the `cn` helper package from shadcn, `lucide-react` icons | `components.json`, `src/components/ui/*` |
| Forms and validation | React Hook Form 7.92 and Zod 4.6 | `src/lib/auth/schemas.ts`, `src/components/auth/sign-in-form.tsx` |
| Backend | Supabase: `@supabase/ssr` 0.12.7, `supabase-js` 2.119, CLI 3.3.0, PostgreSQL 17 | `package.json`, `supabase/config.toml` |
| Package manager and runtime | npm with `package-lock.json`; Node 24.x pinned in `engines` and `.nvmrc` | `package.json`, `.nvmrc` |
| Tests | `node:test` with tsx for unit and backend tests (using `pg` 8.23); Playwright 1.65 with axe-core, Chromium only, at 4 viewport widths | `tests/`, `playwright.config.ts` |
| Hosting | Vercel project `majlis-qa`, with Vercel Authentication protecting all deployments, production included (see Risk H6). Supabase through the Vercel Marketplace: production (`supabase-apricot-grass`) and staging (`majlis-qa-staging`), both in us-east-1 on the Free plan. | `docs/deployment.md` |
| Pull request checks | Vercel preview build, CodeRabbit, GitGuardian. **No GitHub Actions workflows** (no `.github/` folder). | Repository and GitHub check runs |

---

## 3. Repository structure

```text
src/app/                   App Router routes, root layout, global CSS tokens
  page.tsx                 redirects "/" to the sample event
  e/[organisationSlug]/[eventSlug]/page.tsx   attendee page (sample data only)
  preview/{moderator,admin,design-system}/    sample staff screens
  auth/sign-in/, auth/actions.ts              real staff sign-in and sign-out
  staff/page.tsx, staff/error.tsx             real, protected, read-only staff page
src/components/ui/         shadcn primitives: alert, badge, button, card, dialog,
                           empty, field, input, label, separator, tabs, textarea
src/components/{attendee,moderator,admin,shells,auth}/   screen components
src/lib/supabase/          browser, server and proxy clients; config validation;
                           generated database types
src/lib/auth/              server-only data access (requireIdentity, loadStaffWorkspace)
src/lib/preview/           invented sample data and filter helpers
src/proxy.ts               session refresh and no-store headers for /auth and /staff
supabase/migrations/       2 migrations: tenant schema and RLS; session state function
supabase/config.toml       local stack config, plus versioned production and staging settings
scripts/                   local stack wrapper, env generators, seeding, test-target guards
tests/unit, tests/backend, tests/*.spec.ts   unit, real database/API, and browser tests
docs/                      setup, deployment, design audit, review records
.10x/                      Codex-era ADRs, status and handoff notes (partly out of date)
CLAUDE.md, .claude/        Claude Code instructions, permissions and dev-server config
AGENTS.md                  project delivery rules shared by both agents
```

### Routing

| Route | Kind | Data |
| --- | --- | --- |
| `/` | Redirect to `/e/dcl/kbc-2026` (`src/app/page.tsx:5`) | Sample data |
| `/e/[organisationSlug]/[eventSlug]` | Attendee page. Only the hardcoded `dcl/kbc-2026` resolves; anything else returns 404 (`page.tsx:28-32`). | Sample data |
| `/preview/moderator`, `/preview/admin`, `/preview/design-system` | Design previews | Sample data |
| `/auth/sign-in` | Real staff sign-in | Supabase Auth |
| `/staff` | Real, protected, read-only | Memberships and assignments, read through RLS |

There are no API route handlers (no `app/api`). The only server actions are `signIn` and `signOut` (`src/app/auth/actions.ts`). The proxy runs only on `/auth/*` and `/staff/*` (`src/proxy.ts:8`).

### Environment configuration (names only; no values were read)

- **Application:** reads only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. `src/lib/supabase/config.ts:3-41` rejects elevated keys and non-HTTPS remote URLs. Both are listed in `.env.example`.
- **Local files, all git-ignored (`.env*`):**
  - `.env.local`: the app's variables.
  - `.env.test.local`: the local test elevated key and database URL.
  - `.env.staging.local`: staging test credentials, created by `npm run staging:env`.
- **Vercel production:** 18 variables injected by the Marketplace Supabase resource. They include **unused elevated values**: `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` and the `POSTGRES_*` connection values (see Risk M2).
- **Vercel preview:** receives the staging project's variables. Preview deployments built before the production resource was limited to production keep the production variables they were built with. `docs/deployment.md` ("Previews") explains why those must be deleted rather than left to expire.

---

## 4. Feature implementation matrix

Classifications follow the task's scale. "Verified" means covered by passing tests against a real Postgres, Auth or browser stack, not just "a page exists".

| Feature | Database and access | Server / API | UI | Classification |
| --- | --- | --- | --- | --- |
| **Authentication** (staff) | Supabase Auth; public sign-up and anonymous sign-in off | `signIn`/`signOut` server actions; proxy refresh; `getUser()` check in `requireIdentity` (`src/lib/auth/access.ts:7-15`) | Sign-in page and staff page | **Partially implemented.** Sign-in, refresh, sign-out and route protection are **verified** (`tests/auth.spec.ts`, `tests/backend/api.test.ts`; the production admin signed in on 30 Nov). Password recovery, invitation acceptance, first-password setup and MFA are missing. |
| **Organisation management** | `organisations` and `organisation_memberships` tables with RLS. Admins may rename; there is no insert grant (`20261123000100_tenant_foundation.sql:168-172`). | None | Preview only (`src/components/admin/organisation-overview.tsx`, buttons disabled at lines 147 and 172-178) | **Partially implemented** (database access rules only). Organisations and admins can only be created with privileged SQL, which is how `dcl` was made. |
| **Event management** | `events` table. Admins may insert and update name, description and dates (`:173-174`, policies `:193-199`). Slugs cannot change (`:155-156`). `published_at` has **no write grant**, so publishing is impossible from the app. | None | Preview only | **Partially implemented** (backend primitives verified by `tests/backend/database.test.ts`). No publishing path, no UI. |
| **Lecture sessions** | `lecture_sessions` table with `position`, `status` (scheduled, open, closed) and `revision`. A partial unique index allows only one open session per event (`:60`). `set_session_status()` checks the caller is an admin, locks the event row and checks the revision (`20261123000200_session_state.sql`). | RPC exists, but the app never calls it | Preview only | **Partially implemented.** The activation rule is **verified**, including 5 competing-activation races (`tests/backend/concurrency.test.ts`). No UI to create, order, open or close sessions. Only organisation admins can open or close sessions (`session_state.sql:7`). |
| **Public question submission** | `questions` table: body 1–1,000 characters and not blank (`:80`); a unique `(session_id, submission_id)` pair to support safe retries (`:86`). **No insert grant and no submission function.** | None | Disabled preview form (`src/components/attendee/question-form-preview.tsx:17,41`) | **Missing** (the data model is ready; there is no way to submit). |
| **Moderator dashboard** | Staff can read questions only for sessions they can access (`:213`), **verified**. No update grant on `questions` and no status-change function. | None | Preview with sample data; search and filters run in the browser; actions and reading mode disabled (`question-queue-preview.tsx:46,54,71`) | **Scaffolded / mocked.** |
| **Real-time** | No Realtime publication or channel authorisation in the migrations; Realtime is disabled locally (`supabase/config.toml:28-29`) | None | "Not connected" badge in the preview | **Missing.** |
| **Staff invitations** | No invitations table and no way to write memberships or assignments from the app (by design; see the comment at `:216`) | None | Disabled preview buttons | **Missing.** Also blocked by email delivery (Risk H4). |
| **QR-code generation** | Prerequisite in place: a stable route shape and slugs that cannot change | None (no QR library) | Placeholder only in the ARCHIVE designs | **Missing.** |
| **Permissions and security controls** | Explicit grants, RLS on all 6 tables, helper functions in the unexposed `private` schema with a pinned `search_path`, composite tenant foreign keys, revocation via live membership checks | Server-side identity check; no elevated key in the app runtime | n/a | **Implemented and verified** for the existing tables: 30 backend tests locally and on hosted staging. Rate limiting, audit logging and Realtime authorisation are missing. |
| Offline drafts, reading mode, session close confirmation | n/a | n/a | Designed in ARCHIVE frames 09, 10 and 12; not built | **Missing.** |

---

## 5. Database and security assessment

### 5.1 Schema

**Tables:**

- `organisations`
- `organisation_memberships`: role is `organisation_admin` or `moderator`
- `events`
- `lecture_sessions`
- `moderator_assignments`
- `questions`: status is `new`, `selected`, `answered` or `dismissed`

Questions are fully anonymous. There is no attendee identifier, device ID or IP column.

### 5.2 Strengths (retain)

- **Default deny.** Supabase's default grants are revoked, and only what the app needs is granted back (`tenant_foundation.sql:167-176`).
  - **`SELECT` covers whole tables.** It is granted on organisations, events and lecture sessions to `anon` and `authenticated`, and on memberships, assignments and questions to `authenticated` only.
  - **RLS limits rows, not columns.** It controls which rows a role can see, but every column of a visible row is readable.
  - **Only `INSERT` and `UPDATE` are limited to specific columns.**

  So a new column on any of these tables becomes readable to everyone who can see the row. Sensitive data needs its own table or a restricted view.
- **Tenant isolation is enforced by the database, not just the app.** For example, a question must belong to exactly its own session, event and organisation (`:85`), and an assignment requires a current membership (`:69`). Tests show cross-tenant inserts fail.
- **Membership is checked live in each policy** rather than read from token claims, so revoking access works even while the user still holds a valid token (tested).
- **Privileged functions are isolated.** Every SECURITY DEFINER function lives in `private`, uses `search_path = ''` and fully qualified names, and only `authenticated` may execute it. The public RPC wrapper runs with the caller's rights (`session_state.sql:30-38`).
- **Fields that must not change are protected by triggers:** IDs, slugs, parent keys and question bodies (`:138-158`).
- **Revision counters** exist on sessions and questions, ready for optimistic concurrency checks.

### 5.3 Session activation rules (as implemented)

- Activation is manual. Only organisation admins can open or close a session; moderators cannot.
- At most one session per event can be open.
- Opening a session while another is open **fails**. It never silently switches.
- A stale revision fails with the error "refresh before retrying".
- Closed sessions can be reopened. Sessions can never go back to `scheduled`.
- Anonymous visitors can see only an `open` session of a **published** event (`:201-203`).

**Whether these rules match the PRD needs confirmation** (Appendix A, questions 3–4).

### 5.4 Missing constraints and security risks

| # | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| D1 | High | **The submission boundary is undesigned.** Several decisions need an ADR before any code: (a) **Where rate limiting happens.** If submissions go through a Next.js server action, Supabase sees Vercel's IP address, not the attendee's. Per-attendee limits must then be applied in the app layer, or a forwarded identifier must be passed that the database cannot verify. (b) **Elevated keys.** ADR 002 says elevated keys never enter the app runtime, which rules out a service-role insert and points to a narrowly scoped database function callable anonymously. (c) **Safe retries:** "on conflict, return the existing row" using `submission_id`. (d) **Session state at insert time:** the question must be rejected if the session closed while the attendee was typing. | `questions` has no insert grant (`:171`); `.10x/adrs/002-backend-foundation.md` |
| D2 | High | **There are no moderation status changes.** The status values exist, but there is no update grant, no transition function, no check for allowed transitions (for example, can a dismissed question be restored?), no use of `revision` against two moderators acting at once, and no record of who acted. | `:8`, `:171`, `:213` |
| D3 | High | **Realtime authorisation is undesigned.** Question bodies are private. Realtime must use private channels whose authorisation reuses the RLS model, or `postgres_changes` under RLS, and it needs a reconnect-and-refill path. Attendees never need question events, which keeps connection numbers small. | No publication in the migrations; `config.toml:28-29` |
| D4 | Medium | **There is no publish or unpublish path.** `published_at` cannot be written from the app, and publishing prerequisites are undefined. `docs/design-audit.md` records the Figma inconsistency between "published" and "draft". | `:172-174`; `docs/design-audit.md` |
| D5 | Medium | **Deletes cascade and nothing is archived.** Deleting an organisation or event through a privileged connection or the SQL editor deletes all its sessions and questions without a trace. There is no soft delete, archive or retention policy. Clients currently have no delete grants, so only privileged access can trigger it. | `:19,29,54,85` |
| D6 | Medium | **There is no audit trail** of session opens and closes, moderation actions or staff changes. | Schema |
| D7 | Medium | **Hosted Auth is not ready for real staff onboarding.** No custom SMTP is configured: the built-in sender only delivers to members of the Supabase organisation, so invitations and password recovery cannot reach staff. CAPTCHA is not configured. The password policy is only a 12-character minimum. MFA is not enforced for admins. | `docs/deployment.md`, step 4 |
| D8 | Medium | **Unused elevated secrets sit in the production runtime.** This widens the damage from any future server-side code-execution, SSRF or environment-leak bug. The fix is documented but not applied. | `docs/deployment.md`, step 3 |
| D9 | Low | **Two small session-model gaps.** `lecture_sessions.position` is not unique per event, so ordering can tie. A session cannot be returned to `scheduled`. | `:49`, `session_state.sql:10` |
| D10 | Low | **The character count can differ from the database rule.** The UI counts UTF-16 units (`maxLength`, `.length`), while the database counts code points (`char_length`). Text with emoji can hit the UI limit before the database limit. This is not a security issue. | `question-form-preview.tsx:30,36`; `:80` |
| D11 | Low | **A development-only dependency advisory:** `cross-spawn` 7.0.6, a Windows-only command injection (GHSA-ghv9-86vm-4v8m), pulled in by `eslint` and `shadcn`. Production dependencies have 0 findings. | `npm audit`; `npm ls cross-spawn` |

**Question-submission validation today:** only the database constraint (1–1,000 characters, not blank). There is no server-side validation layer, rate limit, duplicate or spam handling, or size limit at the network edge, because no submission path exists yet.

---

## 6. UI/UX assessment

**The screens follow ARCHIVE frames, not FINAL.** `docs/design-audit.md` lists the frames the screens were built from: `1:25`, `1:42`, `1:73`, `1:91`, `1:131` and `1:152`. In Figma, every one of these is named `ARCHIVE / …`. The approved frames are:

| Surface | FINAL frame |
| --- | --- |
| Attendee, mobile | `12:65` |
| Attendee, desktop | `12:103` |
| Moderator, desktop | `12:136` |
| Moderator, mobile | `12:194` |
| Admin, desktop | `12:235` |
| Admin, mobile | `12:298` |

ADR 002 deliberately deferred the FINAL frames: "Do not replace the shell milestone with the newer FINAL frames in this backend change." The Figma note in frame `13:32` reads: "FINAL frames supersede the visual appearance of ARCHIVE frames", while the ARCHIVE frames still document the functional journeys.

### Gaps against the FINAL frames (screenshots compared side by side)

- **Brand and header.** Missing: the blue brand icon, the "LIVE LECTURE QUESTIONS" tagline, and the event header with date and location.
- **Attendee.** Missing:
  - the "Accepting questions" status pill
  - the "NOW SPEAKING" session card
  - the full-width primary submit button with an arrow icon
  - the privacy line with a shield icon

  The current page instead shows a "Design preview" alert, a "Previews" navigation button and a disabled small button.
- **Moderator.** Missing:
  - metric cards (New, Selected, Answered)
  - the "Realtime connected" indicator
  - the larger question-detail layout
  - the mobile summary strip and search

  The current page uses badge counts and tabs instead.
- **Admin and staff shell.** Missing:
  - the persistent sidebar on desktop (Overview, Events, Moderation, Team, Settings)
  - the mobile bottom navigation
  - metric cards and an event list with Published and Draft states
  - the "Create an event" action

  The current page is a setup checklist with disabled buttons.
- **Preview-only chrome to remove before real use:** the review navigation (`src/components/shells/review-navigation.tsx`), the `PreviewNotice`, disabled buttons and their explanation text, the root redirect, and the not-found page's link to the sample event.

### Missing interaction states

There are designs for some of these: ARCHIVE frames `1:58` (success and recovery), `5:21` (errors), `5:34` (reading mode), `5:54` (selected and offline), `5:64`, `5:79`, `5:90`, `5:103` and `5:113` (event creation, sessions, team and invitations, QR and publish). They have not been built, and no FINAL-styled versions exist yet.

These have no design at all:

- session-closed or not-accepting attendee page
- submission loading state
- moderator conflict resolution when two people act at once
- session-close confirmation

### Responsive layout and accessibility (good baseline)

**What is in place:**

- a skip link and visible focus outlines
- touch targets of at least 44px, as approved by the user
- labelled fields with `aria-describedby`
- reduced-motion support
- a light theme only, by decision
- axe checks plus horizontal-overflow and keyboard tests at 1440, 768, 390 and 320px widths (`tests/shells.spec.ts`)

**Gaps:**

- The browser tests use **Chromium only**, while many attendees will be on iPhone Safari.
- There has been no screen-reader or real-device testing.
- Body text is 13px muted grey (`.body-copy` in `globals.css`), which is small for a public form read in a lecture hall.

### Hardcoded styles

Colour tokens live in one place, `globals.css`, and they match the FINAL token list (`#2563EB`, `#111827`, `#F8FAFC`, `#E2E8F0`, `#16A34A`, Inter). Some page code still uses one-off pixel values, for example in `src/app/e/[organisationSlug]/[eventSlug]/page.tsx`:

- `text-[17px]`
- `sm:text-[30px]`
- `max-w-[580px]`
- `sm:px-[30px]`
- `p-[18px]`

Type sizes are also fixed in pixels in `.page-title`, `.section-title` and `.body-copy`. Most other one-off values are inside the shadcn primitives, which is expected.

### Screens with no design

Staff sign-in and the staff page have no Figma frame. They were built minimally at the user's request (`docs/design-audit.md`, "Backend foundation" section).

---

## 7. Technical debt and risks

### 7.1 Code quality

| Area | Assessment |
| --- | --- |
| Organisation and separation of concerns | **Good.** Clients, the server-only data access layer (protected with `server-only`), screen components and sample data are clearly separated. Preview data is isolated in `src/lib/preview`. |
| Error handling | Auth separates a temporary outage (503 from the proxy, plus a retry error page) from an invalid session. Sign-in errors are generic. **There is no logging, error tracking or alerting**, so during a live lecture nobody would see server errors. |
| Type safety | Strict TypeScript; database types generated from the migrated schema (`src/lib/supabase/database.types.ts`). Nothing checks automatically that the generated types still match the migrations. |
| Validation | Shared Zod schema for sign-in on client and server, plus validation of the public config. There is no domain validation layer yet, because no domain forms exist. |
| Reusable components | shadcn primitives with central tokens. The screen-level components are preview-specific and will mostly be replaced. |
| Test coverage | **Strong for what exists:** 26 unit tests, 30 backend tests against real Postgres and Auth, local and staging, including concurrency, and 68 browser runs. **None of it runs automatically on pull requests**: there is no CI, only Vercel's build. Missing: load tests, Safari/WebKit, and end-to-end tests of journeys not yet built. |
| Maintainability | A small codebase: about 2,000 lines of app code and 1,300 lines of tests. Documentation is thorough but scattered and **partly out of date**: `.10x/status.md` says "No hosted environment has been modified", `.10x/handoff.md` says the app is running on port 3000, and the README's "Next milestone" asks for a review that is already done. |
| Unnecessary complexity | The preview layer (review navigation, notices, sample data, disabled actions) is temporary scaffolding. The staging test-target guards are substantial but justified, because they keep production out of test runs. Nothing is over-engineered. |

### 7.2 Risk register

| ID | Priority | Risk | Effect | Evidence |
| --- | --- | --- | --- | --- |
| C1 | **Critical** | **Launch timeline against missing scope.** KBC 2026 is in December 2026 and today is 1 December 2026. The exact date is not in the repository; the sample data says only "December 2026" (`src/lib/preview/data.ts:8`). Submission, moderation, Realtime, event setup, QR and invitations are all missing, and so are load testing and a rehearsal. | The event fails or launches unsafely | Section 4 |
| C2 | **Critical** | **The PRD is not in the repository, and launch-blocking product rules are undecided.** Examples: who can switch the active session, the moderation states and their transitions, rate limits, retention, and the draft and offline behaviour. | Rework, or invented behaviour | No PRD file; `docs/design-audit.md` lists many open interaction decisions |
| H1 | High | **All three product interfaces follow ARCHIVE visuals.** | UI rebuild (expected rework) | Section 6 |
| H2 | High | **The submission boundary is undesigned:** rate limiting, safe retries and the session check at insert time. | Floods or duplicates during a lecture; insecure shortcuts | D1 |
| H3 | High | **Realtime authorisation and recovery are undesigned.** | Leaked private questions, or missed questions after a reconnect | D3 |
| H4 | High | **No custom SMTP.** | Staff invitations and password recovery cannot be delivered | D7 |
| H5 | High | **Live-event operations are not ready.** Both Supabase projects are on the Free plan (confirm its pausing, backup and connection limits before a live event); there is no monitoring or alerting, no load test, and no runbook or rehearsal. | Outage during the lecture with no visibility | `docs/deployment.md` |
| H6 | High | **Vercel Authentication blocks anonymous attendees.** Deployment Protection is set to All Deployments, so production URLs, including the public event page, redirect to a Vercel login that only members of the owning Vercel account can pass. An attendee scanning the QR code would see a login page, not the event. Before the attendee page goes live, either make production public while keeping previews protected, or serve the public page another way. Vercel's Standard Protection is one option: its docs say it "protects all domains except production domains", but generated deployment URLs stay restricted, so the QR code must point at a production domain. | Attendees cannot reach the event page | `docs/deployment.md`, "Deployment Protection" |
| M1 | Medium | **Hosting region.** Both Supabase projects and Vercel functions are in us-east-1. HTTPS round trips from the owner's network were about 1 second during staging tests. The FINAL attendee frame shows "December 2026 · Lagos". If the audience is far from us-east-1, latency and data residency should be decided now: the production database holds only one organisation and one membership, so moving is cheap today. | Slow submissions; costly migration later | `docs/staging-tests.md`; Figma `12:65` |
| M2 | Medium | **Unused elevated secrets in the production runtime.** | A larger blast radius if any server-side flaw is found | D8 |
| M3 | Medium | **Cascading deletes and no audit trail.** | Unrecoverable question loss; no accountability | D5, D6 |
| M4 | Medium | **No CI for lint, typecheck, unit, backend or browser tests.** | Regressions merge unnoticed | No `.github/workflows` |
| M5 | Medium | **The sample attendee page occupies the real public event URL.** `/e/dcl/kbc-2026` serves the sample page, and `/` redirects there on production. A QR code printed from this URL now would open the preview. | Attendees land on a non-working page | `src/app/page.tsx:5`; `[eventSlug]/page.tsx:28-32` |
| M6 | Medium | **No publish path.** | Events cannot go live without SQL | D4 |
| M7 | Medium | **Browser tests are Chromium only.** | iOS Safari defects reach attendees | `playwright.config.ts` |
| M8 | Medium | **Documentation drift.** | A PM working from repo docs sees stale state | Section 7.1 |
| L1 | Low | **Development-only `cross-spawn` advisory.** | Affects Windows development machines only | D11 |
| L2 | Low | **Fixed pixel sizes and 13px body text.** | Readability and consistency | Section 6 |
| L3 | Low | **Session ordering ties; no return to `scheduled`.** | Minor admin friction | D9 |
| L4 | Low | **Character counts differ between UI and database.** | An edge-case validation mismatch | D10 |

---

## 8. What should be retained

1. **The database model.** Six tables, composite tenant foreign keys, slugs that cannot change, revision columns, the one-open-session index and the `set_session_status` primitive.
2. **The security model.** Default-deny grants, RLS on every table, live membership checks, the unexposed `private` schema with pinned `search_path`, and no elevated key in the app runtime.
3. **The Supabase SSR integration.** Proxy refresh with `no-store`, a server-only data access layer using `getUser()`, and public config validation that rejects elevated keys.
4. **The staff sign-in flow and error boundary.**
5. **The design tokens and shadcn primitives.** They already match the FINAL token list. Keep the 44px touch targets and the accessibility baseline.
6. **The test harness.** Real Postgres and Auth backend tests, with local and staging targets and production refused, plus Playwright with axe at 4 widths.
7. **The stable public route** `/e/[organisationSlug]/[eventSlug]`, the basis for one permanent QR code per event.
8. **The hosted setup.** A separate staging project for previews, and versioned remote Auth/API settings in `supabase/config.toml`. Keep Deployment Protection on previews, but production's protection must change before attendees use the public page (Risk H6, Appendix A question 13).

## 9. What should be improved or replaced

| Item | Action |
| --- | --- |
| Attendee, moderator and admin preview components; review navigation; preview notices; sample-data route resolution; root redirect | **Replace** with FINAL-based screens backed by real data. Use the ARCHIVE frames for journey detail. |
| Submission path | **Add** a designed boundary (an ADR first): validation, rate limiting, safe retries, and a check against the open session. |
| Moderation | **Add** a transition function with revision checks, recording who acted and when. |
| Realtime | **Add** private, authorised channels with reconnect and refill. |
| Publishing | **Add** a publish/unpublish function with defined prerequisites. |
| Data safety | **Consider** archiving or soft-deleting events, and an audit table. |
| CI | **Add** GitHub Actions: lint, typecheck, unit, build, and backend tests against a local Supabase stack. Later add WebKit to Playwright. |
| Observability | **Add** error tracking and alerting before the live event. |
| Hosted configuration | Custom SMTP; remove the unused elevated variables; decide region and plan; review CAPTCHA (balancing attendee friction) and admin MFA; make production reachable without a Vercel login before the public page launches (Risk H6). |
| Documentation | **Commit the PRD** (for example `docs/prd.md`) as the source of truth. Move the `.10x` ADRs into `docs/adr/` and archive the stale status and handoff notes. |
| Dependencies | Clear the `cross-spawn` advisory with a lockfile update. |

---

## 10. Recommended next five implementation tasks

Ordered by dependency. Each task needs PM confirmation of the decisions noted before work starts.

### Task 1: Foundation hygiene and decision record

- **Goal:** make the repo a reliable base for fast iteration.
- **Scope:**
  - commit the PRD to the repo
  - add GitHub Actions CI (lint, typecheck, unit, build, backend tests on a local Supabase stack)
  - refresh the stale docs
  - clear the `cross-spawn` advisory
  - remove the unused elevated production variables
  - record the region and plan decision
- **Done when:** CI passes on a PR; the README and `.10x` notes match the real state; production holds only the two public Supabase variables.
- **Needs decisions:** the KBC date and launch scope; region; Supabase plan.

### Task 2: FINAL staff shell and event/session administration

- **Goal:** admins can create an event, add and order sessions, publish it, and open or close sessions.
- **Scope:**
  - the FINAL staff shell (sidebar and mobile bottom navigation)
  - the organisation overview with metrics and the event list
  - create and edit event forms
  - session management
  - a publish/unpublish function with prerequisites
  - open and close controls using `set_session_status`, with revision-conflict handling and close confirmation
- **Done when:** backend tests cover publishing and the new grants; browser tests cover the admin journey at 4 widths; the preview admin screen is removed.
- **Needs decisions:** publishing prerequisites; whether moderators may open and close sessions.

### Task 3: Real attendee page and anonymous submission boundary

- **Goal:** an attendee scanning the event URL sees the active session and can submit a question safely.
- **Scope:**
  - an ADR for the submission design (rate-limit identity and storage, safe retries, session check at insert time)
  - the FINAL attendee page loading the event by slug
  - an "accepting" or "not accepting" state
  - submission with success, error and offline states, based on ARCHIVE `1:58` and `5:21`
  - removal of the sample route and root redirect
  - making the production event page reachable without a Vercel login, while previews stay protected (Risk H6)
- **Done when:** backend tests prove anonymous users cannot read questions, that limits apply, that retries return the same question, and that submissions to closed sessions are rejected; browser tests run at 4 widths, with WebKit added.
- **Needs decisions:** rate limits, draft and offline behaviour, privacy wording, retention, and how production is opened to the public (Appendix A, question 13).

### Task 4: Moderator queue, moderation transitions and Realtime

- **Goal:** assigned moderators receive new questions live and select, answer or dismiss them safely.
- **Scope:**
  - the FINAL moderator queue for assigned sessions
  - a transition function with revision checks and a record of who acted
  - private Realtime channels with reconnect and refill
  - reading mode (ARCHIVE `5:34`)
  - the "Realtime connected" and offline indicators (ARCHIVE `5:54`)
- **Done when:** tests prove moderators see only their assigned sessions over Realtime, that conflicting actions fail cleanly, and that a reconnect restores the queue.
- **Needs decisions:** the allowed transitions; whether dismissal can be undone.

### Task 5: Staff invitations, moderator assignment and QR code

- **Goal:** admins onboard moderators without SQL and print one permanent QR code per event.
- **Scope:**
  - custom SMTP
  - invitation and acceptance flow, plus password recovery
  - writing memberships and assignments through a privileged server boundary
  - the assignment UI
  - QR generation for the production event URL, with download and print (ARCHIVE `5:90`, `5:103`)
- **Done when:** backend tests cover invitation tokens and role limits; the QR code resolves to the real event page.
- **Needs decisions:** invitation expiry; whether moderators can be assigned per session or per event.

**After these five, before KBC:** a load test of the submission path and moderator Realtime on staging, a full rehearsal with real phones (iOS and Android), monitoring and alerting, and a live-event runbook covering session switching, outages and fallbacks. If the event date leaves too little time, the PM should cut scope rather than these safety steps. For example, moderators could be provisioned manually instead of building invitations, and a static QR could be generated once.

---

## Appendix A: Open questions for product management

1. The exact KBC 2026 date, and the minimum scope that must work at it.
2. Where the PRD will live in the repo, and which version is authoritative.
3. Who controls the active session during a lecture: admins only (as built), or assigned moderators too?
4. Should a closed session be reopenable (as built)? Can a session return to "scheduled"?
5. The moderation states and allowed transitions (new, selected, answered, dismissed). Is "dismissed" reversible? Can a question be edited for reading aloud? (Bodies currently cannot be changed.)
6. Rate limits: per attendee, per session or per event; window sizes; and how an attendee is identified without an account.
7. Draft and offline behaviour on the attendee page, and its privacy wording.
8. Retention: how long questions are kept, and whether events and questions can be deleted or only archived.
9. Hosting region and data residency for the audience; the Supabase plan for the live event.
10. Whether attendees ever see anything beyond the submit form. The owner has said selected questions are read aloud and not shown to attendees.
11. Publishing prerequisites (for example, at least one session, at least one assigned moderator).
12. CAPTCHA on public submission: allowed, or too much friction?
13. How the public event page is served. Today Vercel Authentication protects production, so attendees cannot open it. The options are:

    - switch to a protection mode that leaves production domains public and keeps previews protected (for example, Vercel's Standard Protection)
    - serve the attendee route another way

    A related question is which domain the printed QR code uses. A custom domain the organisation controls would outlive any change of hosting. This must be decided before Task 3.

## Appendix B: Evidence index

- **Migrations:** `supabase/migrations/20261123000100_tenant_foundation.sql`, `supabase/migrations/20261123000200_session_state.sql`
- **Auth and data access:** `src/app/auth/actions.ts`, `src/lib/auth/access.ts`, `src/lib/supabase/{config,server,proxy,browser}.ts`, `src/proxy.ts`
- **Previews:** `src/app/e/[organisationSlug]/[eventSlug]/page.tsx`, `src/components/{attendee,moderator,admin}/*`, `src/lib/preview/data.ts`
- **Design records:** `docs/design-audit.md`, `.10x/adrs/001-preview-foundation.md`, `.10x/adrs/002-backend-foundation.md`; Figma frames `12:65`, `12:103`, `12:136`, `12:194`, `12:235`, `12:298` (FINAL) and `13:32` (notes)
- **Tests:** `tests/backend/{database,api,concurrency}.test.ts`, `tests/auth.spec.ts`, `tests/shells.spec.ts`, `tests/unit/*`
- **Hosted state:** `docs/deployment.md`, `docs/staging-tests.md` and the `[remotes.*]` blocks in `supabase/config.toml`
