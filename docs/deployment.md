# Environment and deployment notes

## Current local implementation

Use Node.js 24. The Supabase schema, Auth flow and access controls have been verified on the isolated local project described in [backend-foundation.md](backend-foundation.md). The app uses only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. It does not require a service-role/secret key in application runtime.

Local `.env.local` and `.env.test.local` files are ignored. The test file contains the local elevated provisioning key and database connection string; it must never be deployed or copied to another environment. The review-account password is generated into that ignored file and never committed. The test tooling accepts only the local stack, or staging when `TEST_TARGET=staging` is set explicitly, and always refuses production.

The Next.js app is the repository root. The npm lockfile pins the toolchain, including Supabase CLI 3.x. Commands with a local target, such as `start`, `migration up` and `gen types`, act on the local stack by default. Commands with no local target, such as `functions deploy`, `secrets set` and `config push`, act on whichever hosted project the repository is linked to; it is not linked today. Check a command's target before running it.

## Current hosted state

Recorded on 29 November 2026 from the Vercel API and CLI.

- **Vercel project:** `majlis-qa`, imported from this GitHub repository on 29 November 2026. It uses the Next.js preset, the repository root as the app root and the default build and output settings. `main` is the production branch; every other branch gets a preview deployment.
- **Node.js:** builds run on Node.js 24 because `package.json` pins `engines.node` to `24.x`. The project's own default is 26.x; the pin overrides it.
- **Production:** https://majlis-qa.vercel.app, first deployed from `main` on 29 November 2026. Merging to `main` deploys production automatically.
- **Deployment Protection:** Vercel Authentication has been set to Standard Protection since 23 December 2026 (it was All Deployments). https://majlis-qa.vercel.app opens to anyone, while preview and generated deployment URLs still redirect to a Vercel login that only signed-in members of the owning Vercel account can pass, so the QR code must use the production domain (`docs/status.md`, F2). Checked the same day in a signed-out browser: the home and staff sign-in pages open, the staff pages lead to staff sign-in, the KBC 2026 address shows the not-found page because that event didn't exist yet, and the `main` and branch preview addresses still ask for the Vercel login. The sample screens under `/preview` are public too; they hold invented content only, and every page asks search engines not to index it.
- **Public event URL:** https://majlis-qa.vercel.app/e/dcl/kbc-2026. Since PR #10 (14 December 2026) the route reads the published event and its open lecture from the database and sends real questions, and `/` is a landing page with a staff sign-in link instead of a redirect (`docs/status.md`, F3). Merging to `main` deploys that code to production, and the site opens without a Vercel login (see **Deployment Protection** above). KBC 2026 was set up and published in the production database on 25 December 2026. Attendees used it until 27 December ([results](kbc/results.md)), and every lecture is now closed. The temporary rehearsal event at `/e/dcl/kbc-rehearsal` (short address `/rehearsal`), created on 23 December 2026 from [kbc/setup.md](kbc/setup.md#5-rehearsal), is still there until its cleanup is approved. Do not publish or print a QR code for any event until it is published and its page has been checked; `npm run qr` refuses an address that does not answer 200, such as one that redirects to the Vercel login.
- **Supabase:** a Vercel Marketplace Supabase resource (`supabase-apricot-grass`, Free plan), created by the import flow, is connected to production only. It injects 18 variables. The app reads only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. The others, including `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` and the `POSTGRES_*` connection values, are unused by application code but still present in the production runtime, because the integration connects its variables as one set.
- **Previews:** receive the staging project's Supabase variables (see **Staging Supabase** below), so staff sign-in on a preview uses staging and never production data. Preview deployments built before the production resource was limited to production keep the variables they were built with. Do not rely on the 30-day retention window to remove them: Vercel keeps some deployments past it, including the latest preview of a branch with an open pull request and any deployment with an alias, and deleted deployments stay restorable during a recovery period. Delete old previews that must not keep production values.
- **Supabase database:** the hosted project (PostgreSQL 17, us-east-1) has all eight migrations: the first two were applied on 29 November 2026, the five later ones (question submission from PR #7, moderation from PR #8) on 22 December 2026 and the question export one (PR #22) on 31 December 2026, all with `supabase db push --remote`. Free-plan projects pause after about a week without activity and stay paused until restored in the dashboard; this one was paused by 14 December and restored on 22 December. After the five were applied, its functions, columns, constraints, triggers, row-level security, policies, permissions and submission limits matched staging's, apart from the random salt each database makes for itself. The question export's table, functions, policy, indexes and permissions also match staging's, and applying it changed no other table's row count. Row-level security is on for all nine `public` tables, and `anon` can read only organisations, events and lecture sessions. Supabase's security advisor gives one warning, that leaked-password protection is off. An earlier check, before the five were applied, also gave three performance notes, which flag tables with more than one permissive `SELECT` policy for `authenticated`, which this access model expects.
- **Supabase Auth and Data API:** the `[remotes.production]` settings in `supabase/config.toml` were applied on 29 November 2026 with `supabase config push`, and `supabase config diff` reports no differences for the settings the file declares. Public sign-up is off (it was on), anonymous sign-in is off, the minimum password length is 12 (it was 6), password changes need re-authentication, the site URL is https://majlis-qa.vercel.app and the only redirect URL is https://majlis-qa.vercel.app/staff. The Data API exposes only `public` (`graphql_public` was removed), and new tables are not exposed automatically. Hosted settings the file does not declare are left as they are. On 29 November 2026, `supabase config diff` listed their hosted values, including TOTP MFA enrolment and verification, both on. On 30 November 2026, `supabase ssl-enforcement get --experimental` reported database SSL enforcement on (`currentConfig.database: true`). `config push` does not manage `auth.rate_limit.email_sent`, so it stays at the hosted value.
- **Staff access:** on 30 November 2026 the first organisation, Deen Communications (slug `dcl`), and its initial `organisation_admin` membership were created for a confirmed Auth user added in the Supabase dashboard. That admin signed in on production, and `/staff` showed the membership. One shared moderator account has since been added for KBC 2026; [status.md](status.md#environments) lists what production holds now.
- **Staging Supabase:** `majlis-qa-staging` (Free plan, us-east-1, PostgreSQL 17) was created on 30 November 2026 as a second Vercel Marketplace resource and connected to preview builds only; production and local development do not use it. The first two migrations were applied on 30 November 2026 with `supabase db push --remote=<staging ref>`. The five later migrations (PRs #7 and #8) were applied on 14 December 2026 and the question export one (PR #22) on 31 December 2026, so staging has all eight. The export one went through with `--remote=<staging ref>`, but the five had to be applied through the session pooler: the direct database host is IPv6-only, and on a network without IPv6 the CLI stops with "IPv6 is not supported on your current network". Pass the session pooler connection string (`TEST_DATABASE_URL` in `.env.staging.local`, see [staging-tests.md](staging-tests.md)) as `--remote=<db-url>` instead. Both times staging had been paused for inactivity and had to be restored in the dashboard first; while a project is paused, the pooler refuses connections with "tenant/user … not found". The `[remotes.staging]` settings were applied with `config push`, and `config diff` reports no differences for the declared settings. They match production except for three test-friendly values: the site URL is http://localhost:3000, redirects allow http://localhost:3000/staff and this project's Vercel preview URLs (`https://majlis-qa-*-devpromaleeks-projects.vercel.app/**`), and the sign-in limit is 100 for repeated test runs. Staging holds only invented test data.

## Environment variables

### What the application reads

The application reads exactly two variables, both in `src/lib/supabase/config.ts`. `.env.example` lists the same two.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | The Supabase project URL. HTTPS is required for hosted projects. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | A publishable key (or a local legacy anon JWT). The config validator rejects elevated key formats. |

The test and seed tooling also reads `TEST_TARGET`, `TEST_SUPABASE_URL`, `TEST_SUPABASE_KEY`, `TEST_SUPABASE_SECRET_KEY`, `TEST_DATABASE_URL` and `TEST_REVIEW_PASSWORD`. These come only from the ignored `.env.test.local` and `.env.staging.local` files. They must never be set on Vercel.

### What Vercel holds today

Recorded on 5 December 2026 from the Vercel API (names and metadata only; no values were read):

- **Production and Preview each hold the same 18 variables**, all marked as managed by a Marketplace store (`contentHint: integration-store-secret`):
  - Production gets them from `supabase-apricot-grass`.
  - Preview gets them from `majlis-qa-staging`.
- **The app reads 2 of the 18:** `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- **The 16 it does not read:**
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `POSTGRES_DATABASE`
  - `POSTGRES_HOST`
  - `POSTGRES_PASSWORD`
  - `POSTGRES_POOLER_HOST`
  - `POSTGRES_PRISMA_URL`
  - `POSTGRES_URL`
  - `POSTGRES_URL_NON_POOLING`
  - `POSTGRES_USER`
  - `SUPABASE_ANON_KEY`
  - `SUPABASE_JWT_SECRET`
  - `SUPABASE_PROJECT_REF`
  - `SUPABASE_PUBLISHABLE_KEY`
  - `SUPABASE_SECRET_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `SUPABASE_URL`
- **Vercel flags some of them as `readable-secret`:**
  - In Production: `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY` and `POSTGRES_PRISMA_URL`.
  - In Preview: those three plus `SUPABASE_JWT_SECRET`, `POSTGRES_PASSWORD`, `POSTGRES_URL` and `POSTGRES_URL_NON_POOLING`.

The elevated values in that list could bypass RLS or forge tokens if any server-side flaw ever exposed the runtime environment: `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` and the `POSTGRES_*` connection values.

### Recommended removal (not applied; needs separate approval)

The variables are managed by the Marketplace stores, so they cannot be removed one at a time; the store connection has to change. For **Production**:

1. **Keep the two public values first.** In the Supabase dashboard for the production project (`supabase-apricot-grass`), copy the project URL and the publishable key. Both are public values.
2. **Disconnect the store from Production.** In Vercel → Storage → `supabase-apricot-grass` → Projects → `majlis-qa`, remove the **Production** environment from the connection. This removes all 18 store variables from Production. Do not delete the store or the Supabase project.
3. **Add the two public variables back by hand.** In Vercel → `majlis-qa` → Settings → Environment Variables, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for **Production** only.
4. **Redeploy production.** Variable changes reach only new deployments, so redeploy (an authorised production deployment). Then check that the new deployment lists only those two variables and that staff sign-in still works.
5. **Retire old production deployments.** Earlier production deployments, including instant-rollback targets, keep the old variables until they are deleted.

Apply the same change to **Preview** with the staging project's two public values. Staging holds only invented data, so this is lower priority, but its secret key and JWT secret can still administer the staging project.

## Hosted setup still outstanding

The production database has every migration, its Auth and Data API settings are applied, and the first organisation admin can sign in. The access controls, including those for question submission, moderation, moderator session control and question downloads, were verified against the staging project, which has the same declared settings, on 31 December 2026 (item 6). KBC 2026 went ahead with some of the steps below still open. Finish them, and the product features they depend on, before inviting more staff, publishing another event or collecting more questions.

1. **Done.** Preview deployments use the separate staging project, and production's Supabase variables reach production builds only, so preview branches stay away from production data.
2. **Done.** The first two migrations were applied straight to the production project on 29 November 2026 rather than to staging first, because it held no data and production was then behind Vercel Authentication. The five later ones went to staging first, on 14 December, and to production on 22 December (item 9). The hosted database runs PostgreSQL 17, matching the local configuration. The Data API exposes only `public`, so `private` stays unexposed, and new tables are not exposed automatically, while the explicit migration grants stay in place. Re-run `supabase config diff --remote=<project ref>` to check for drift.
3. **Partly done.** Production receives the public Supabase URL and publishable key from the Marketplace resource, together with 16 unused variables, including elevated ones. The exact removal steps are in [Environment variables](#environment-variables): disconnect the resource from Production and add the two public variables directly. Variable changes reach only new deployments, so the current production deployment keeps the elevated values until an authorised production redeploy replaces it; verify the new deployment's variables afterwards. Older deployment URLs keep their original values too, so delete or expire them as well. Never put a secret/service-role key in a `NEXT_PUBLIC_*` variable. The config validator rejects elevated key formats.
4. **Partly done.** The email provider is on, public registration and anonymous sign-in are off, email confirmation and refresh token rotation are on, and the site and redirect URLs are exact HTTPS values. Sign-in attempts are limited to Supabase's hosted default of 30 per interval, not the local test capacity of 100. Re-apply these with `npm run supabase -- config push --remote=<project ref>` after changing `[remotes.production]`. Still to review: SMTP (the built-in sender delivers only to members of the Supabase organisation, so invitations and password recovery need a custom SMTP provider), password policy beyond the 12-character minimum, abuse protection such as CAPTCHA, and `auth.rate_limit.email_sent`, which `config push` does not manage.
5. **Done.** On 30 November 2026 the first confirmed Auth user was created in the Supabase dashboard, with no public sign-up involved. Reviewed privileged SQL, run as one atomic block, checked that the user was confirmed and not anonymous, then created the organisation and its initial `organisation_admin` membership. The user's ID and email are deliberately not recorded in this public repository. Merely creating an Auth user grants no staff access. Do not use user-editable metadata for roles. Invitation and password-recovery UI are separate upcoming work.
6. **Done on staging.** On 30 November 2026 the backend suite ran against the staging project through its hosted Data API and its session pooler, with TLS verified against Supabase's root CA (`npm run test:backend:staging`). Every one of the 30 tests passed against staging: anonymous reads of private tables fail, two organisations stay isolated, assigned and unassigned moderators see only what they should, membership and assignment revocation take effect with existing tokens, the session RPC rejects moderators and foreign admins, public sign-up is off and forged tokens are rejected. The first full run passed 29 of 30; the concurrency test hit a connection reset and then passed in three later runs. Later full runs failed only on local network errors (connection resets, an unavailable local address, DNS lookup failures), never on an assertion. Production is never a test target; it shares the declared settings, which `config diff` checks. The suite has since grown to 82 tests. On 31 December 2026 all 82 passed against staging, two of them only on a second run ([staging-tests.md](staging-tests.md#results)).
7. **Done.** The Vercel project uses the Next.js preset, the repository root, Node.js 24 and the default build/output detection. Build with `npm run build`; run with `npm run start` for a local production server. Next.js and the existing `next.config.ts` supply the required platform configuration.
8. **Partly done.** Previews are protected and production is public (see Deployment Protection above). On 23 December 2026, signed out, production redirected HTTP to HTTPS and sent `private, no-store` on `/auth/sign-in` and `/staff`. Still confirm refreshed cookies and the same headers while signed in, and that signed-in responses stay out of CDN/shared caches.
9. **Done.** On 22 December 2026 production was restored from its pause and the five migrations from PRs #7 and #8 were applied with `supabase db push --remote=<production ref>`. The product owner decided on 16 December 2026 to stay on the free plans for KBC (F8 in [status.md](status.md)). Free-plan projects pause after about a week without activity; the setup, the rehearsal and the event are less than a week apart, which should keep production active, and it will pause again after KBC. If the organisation goes over a Free monthly limit, Supabase sends a notice and allows a grace period, then restricts both projects, for example to read-only or by refusing requests; upgrading to Pro lifts the restrictions at once.
10. **Done.** On 31 December 2026 `20261229000100_question_export.sql` was applied to staging, the backend suite passed there, and the product owner downloaded a file as the organisation admin on PR #22's preview. The migration was then applied to production, **before** merging, because merging deploys the button and without the migration every download fails. It only adds a table and two functions, so the live app wasn't affected. A moderator's download and a download on a phone were not tried by hand.

Use a current Vercel CLI (`npm i -g vercel@latest`). Commits, pushes, PRs and deployments still need explicit authorisation. Because production deploys from `main`, merging a PR is also a production deployment.

## Implemented guarantees and remaining gates

Implemented and tested locally: explicit table grants, RLS on every app table, organisation/session access checks, composite tenant foreign keys, stable route slugs, one open session per event, revision-checked administrative session changes, cookie refresh, verified identity, generic sign-in failures and local session sign-out.

Still required before a real event: reviewed hosted setup, secure invitations and initial password/recovery flows, full event/session administration and publishing rules, actual QR generation from the permanent deployed URL, a validated anonymous submission boundary, shared/durable rate limits, idempotent retries, draft retention/privacy decisions, moderator mutation concurrency, authorised Realtime notifications/recovery, and real-device/load testing.

Keep anonymous question writes and moderator mutation UI disabled until those boundaries exist. Realtime must remain a notification mechanism with PostgreSQL as the authoritative source. Deployment rollback should disable affected features and use a reviewed forward migration or restore process; never drop tables containing real attendee records as an ad hoc rollback.
