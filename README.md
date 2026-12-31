# Majlis Q&A

A question-submission platform for Islamic lectures, built with Next.js and Supabase. It is early in development: staff sign-in, the attendee question page, the moderator screen and the multi-tenant database with its access rules are real; the admin screens are still design previews. See [current status](docs/status.md) for what works, the environments, completed milestones and open follow-ups.

**The `/preview` screens use invented sample content and do not accept questions or perform staff mutations.** The public event URL (`/e/dcl/kbc-2026`) was first used at a real event, KBC 2026 in Lagos, from 25 to 27 December 2026 ([results](docs/kbc/results.md)); no lecture is open there now. `/auth/sign-in` and `/staff` use real Supabase Auth, current database memberships and RLS. Preview navigation is not an account role switch.

Vercel deploys `main` to production, which is public, and every branch to a preview behind Vercel Authentication. The production Supabase database is migrated, its Auth settings are applied and the first organisation admin can sign in. Preview builds use a separate staging Supabase project, where the access controls have been verified. See the [deployment notes](docs/deployment.md).

The approved [product requirements (PRD v1.0)](docs/PRD.md) are the authoritative specification. The [PRD gap analysis](docs/prd-gap-analysis.md) records where the current implementation differs from them.

## Run locally

Use Node.js 24 and npm. From this directory:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Design previews work without environment variables. To use staff authentication, follow [local backend setup](docs/backend-foundation.md), including the local-only review accounts. `next/font` downloads Inter at build time and serves it locally at runtime; the first build needs access to Google Fonts.

| Route | Preview |
| --- | --- |
| `/` | Redirects to the KBC attendee shell |
| `/e/dcl/kbc-2026` | Attendee form and current-session presentation |
| `/preview/moderator` | Queue, search, status filters and question details |
| `/preview/admin` | Organisation overview, draft event and setup checklist |
| `/preview/design-system` | Tokens, buttons, controls, cards and feedback |
| `/auth/sign-in` | Validated email/password staff sign-in |
| `/staff` | Protected organisation membership, assigned-session summary and question downloads |

Only the exact sample event/organisation resolves; other event links show the not-found screen. The route shape is suitable for a permanent event URL, but real event lookup and QR generation are not implemented yet. The attendee active-session screen and admin draft screen are separate design scenarios, not a shared live event state.

## Checks

```sh
npm run lint
npm run typecheck
npm run test:unit
npm run test:backend
npm run build
npx playwright install chromium webkit
npm run test:e2e
```

The browser suite runs the production build on port 3100. Build before running it. It checks four Chromium viewport sizes (1440, 768, 390 and 320px), the original shells and real staff sign-in/session behaviour, and runs the attendee page on WebKit as an iPhone 13. Backend tests require the isolated local Supabase stack, generated test environment and review seed. Screenshots/traces are written to ignored `test-results/`; the HTML report is in ignored `playwright-report/`.

The same backend suite can run against the hosted staging Supabase project with `npm run staging:env` once, then `npm run test:backend:staging`; see [backend tests against hosted staging](docs/staging-tests.md). It never targets production.

**CI:** `.github/workflows/ci.yml` runs on every pull request to `main`, in two jobs:

1. Typecheck, lint, unit tests and a production build.
2. The backend and browser suites against an isolated Supabase stack started inside the runner.

CI uses no secrets and never reaches a hosted project. The staging suite stays manual. [Current status](docs/status.md#tests-and-ci) lists what CI does not cover yet.

Automated accessibility and viewport checks do not replace real-device, Safari/Firefox or assistive-technology testing. Anonymous submission, safe retries and offline recovery have automated tests; load tests run by hand against staging ([load test](docs/kbc/load-test.md)).

## Structure

```text
src/app/                  App Router pages, metadata and Figma theme tokens
src/components/ui/        shadcn Nova / Radix primitives, customised centrally
src/components/shells/    shared layout and preview navigation
src/components/attendee/  presentation-only question form
src/components/moderator/ sample queue browsing and question cards
src/components/admin/     organisation overview
src/lib/preview/          invented sample data and pure selectors
src/lib/supabase/         typed SSR/browser clients and public configuration
src/lib/auth/             verified staff data access and shared validation
supabase/migrations/      tenant schema, grants, RLS and session state primitive
supabase/config.toml      local stack config plus versioned production/staging settings
supabase/certs/           public Supabase root CA for verified staging test connections
scripts/                  guarded local/staging setup and test-account provisioning
tests/                    unit, real backend, browser and accessibility checks
.github/workflows/        pull-request CI
docs/                     status, deployment, staging tests, design audit, audits and verification records
.10x/                     historical ADRs, decisions and milestone records (Codex era)
CLAUDE.md, AGENTS.md      agent instructions; AGENTS.md holds the shared delivery rules
```

The UI uses semantic CSS variables mapped to the Figma palette, Inter, 12px card radii and reusable components. The user approved a 44px minimum control height in place of the Figma 100px specimens. Dark mode is intentionally deferred until it is designed.

### Design references

- **Figma file:** https://www.figma.com/design/Hy3mVWRxNcOPgTglY5yMyY
- **Approved visuals:** the `FINAL` frames.
- **UX specifications:** the `ARCHIVE` frames are historical journey specifications, not the approved appearance.
- **Current screens:** these were built from ARCHIVE frames, and a rebuild to FINAL is pending.

See the [design audit](docs/design-audit.md) for frame IDs, interaction gaps and accessibility adjustments.

## Deployment and environment preparation

See [backend setup and verification](docs/backend-foundation.md) and [deployment notes](docs/deployment.md). `.env.example` lists the two public application variables, which are the only variables the app reads. Vercel currently also holds 16 unused integration variables, including elevated Supabase keys. The [deployment notes](docs/deployment.md#environment-variables) give the recommended removal, which has not been applied. Local test credentials are generated into ignored files. The [deployment notes](docs/deployment.md) record the current Vercel project, its protection and Supabase connection, and the hosted steps still outstanding. Merging to `main` deploys production automatically.

The current implementation follows the [Next.js App Router documentation](https://nextjs.org/docs/app) and [shadcn Next.js setup](https://ui.shadcn.com/docs/installation/next). Versions are pinned by `package-lock.json`.

## What comes next

Work is planned task by task against the approved PRD; the [PRD gap analysis](docs/prd-gap-analysis.md) shows what remains for each milestone and acceptance criterion. Open follow-ups are listed in [current status](docs/status.md#follow-up-items). Only enable attendee submissions after server-side validation, shared rate limits and idempotency are verified; Realtime and moderation mutations follow incrementally.
