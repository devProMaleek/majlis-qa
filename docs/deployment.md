# Environment and deployment notes

## Current local implementation

Use Node.js 24. The Supabase schema, Auth flow and access controls have been verified on the isolated local project described in [backend-foundation.md](backend-foundation.md). The app uses only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. It does not require a service-role/secret key in application runtime.

Local `.env.local` and `.env.test.local` files are ignored. The test file contains the local elevated provisioning key and database connection string; it must never be deployed or copied to another environment. Local fixture account passwords are intentionally public and the tooling refuses a non-local target.

The Next.js app is the repository root. The npm lockfile pins the toolchain, including Supabase CLI 3.x. Commands with a local target, such as `start`, `migration up` and `gen types`, act on the local stack by default. Commands with no local target, such as `functions deploy`, `secrets set` and `config push`, act on whichever hosted project the repository is linked to; it is not linked today. Check a command's target before running it.

## Current hosted state

Recorded on 29 November 2026 from the Vercel API and CLI.

- **Vercel project:** `majlis-qa`, imported from this GitHub repository on 29 November 2026. It uses the Next.js preset, the repository root as the app root and the default build and output settings. `main` is the production branch; every other branch gets a preview deployment.
- **Node.js:** builds run on Node.js 24 because `package.json` pins `engines.node` to `24.x`. The project's own default is 26.x; the pin overrides it.
- **Production:** https://majlis-qa.vercel.app, first deployed from `main` on 29 November 2026. Merging to `main` deploys production automatically.
- **Deployment Protection:** Vercel Authentication is set to All Deployments. Production, preview and generated deployment URLs all redirect to a Vercel login; only signed-in members of the owning Vercel account can open them.
- **Supabase:** a Vercel Marketplace Supabase resource (`supabase-apricot-grass`, Free plan), created by the import flow, is connected to production only. It injects 18 variables. The app reads only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. The others, including `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` and the `POSTGRES_*` connection values, are unused by application code but still present in the production runtime, because the integration connects its variables as one set.
- **Previews:** receive no Supabase variables, so staff sign-in on a preview shows the not-configured state while the design previews work as normal. Preview deployments built before the resource was limited to production keep the variables they were built with. Do not rely on the 30-day retention window to remove them: Vercel keeps some deployments past it, including the latest preview of a branch with an open pull request and any deployment with an alias, and deleted deployments stay restorable during a recovery period. Delete old previews that must not keep production values.

## Hosted setup still outstanding

The hosted Supabase project has not been migrated, configured or verified. Treat staff sign-in on production as non-functional until the pending steps below are done.

1. **Partly done.** Preview deployments no longer receive production's Supabase variables. Still choose a distinct development/staging Supabase project for preview and test work, and keep preview branches away from production data.
2. **Pending.** Verify the target project and database version against the migration configuration (PostgreSQL 17 locally). Review both migration files and test on disposable staging first. Configure the Data API to expose only intended schemas; `private` must stay unexposed. Prefer disabling automatic grants on newly created tables, while keeping the explicit migration grants.
3. **Partly done.** Production receives the public Supabase URL and publishable key from the Marketplace resource, together with the unused elevated variables. To keep only the two public values, disconnect the resource from the project and add those two variables directly. Variable changes reach only new deployments, so the current production deployment keeps the elevated values until an authorised production redeploy replaces it; verify the new deployment's variables afterwards. Older deployment URLs keep their original values too, so delete or expire them as well. Never put a secret/service-role key in a `NEXT_PUBLIC_*` variable. The config validator rejects elevated key formats.
4. **Pending.** Configure Supabase Auth: email provider enabled; public registration and anonymous sign-in disabled; confirmed staff accounts; refresh rotation enabled; exact HTTPS site/redirect allowlists. Review password policy, SMTP, abuse protection and hosted sign-in limits. The local limit of 100 sign-in attempts per interval exists for repeatable tests and is not a production recommendation.
5. **Pending.** Provision the first confirmed Auth user through a trusted administrative channel. Record their Auth UUID, create the organisation and insert its initial `organisation_admin` membership through reviewed privileged SQL. Merely creating an Auth user grants no staff access. Do not use user-editable metadata for roles. Invitation and password-recovery UI are separate upcoming work.
6. **Pending.** Verify anonymous question reads fail through the actual hosted Data API, verify two separate organisations and assigned/unassigned moderators, and verify membership/assignment revocation. Local test scripts intentionally refuse hosted URLs; use a separately reviewed staging test configuration.
7. **Done.** The Vercel project uses the Next.js preset, the repository root, Node.js 24 and the default build/output detection. Build with `npm run build`; run with `npm run start` for a local production server. Next.js and the existing `next.config.ts` supply the required platform configuration.
8. **Partly done.** All deployments are protected. Still confirm HTTPS, refreshed cookies and no-store headers on private auth/staff responses in the deployed environment, and keep them out of CDN/shared caches.

Use a current Vercel CLI (`npm i -g vercel@latest`). Commits, pushes, PRs and deployments still need explicit authorisation. Because production deploys from `main`, merging a PR is also a production deployment.

## Implemented guarantees and remaining gates

Implemented and tested locally: explicit table grants, RLS on every app table, organisation/session access checks, composite tenant foreign keys, stable route slugs, one open session per event, revision-checked administrative session changes, cookie refresh, verified identity, generic sign-in failures and local session sign-out.

Still required before a real event: reviewed hosted setup, secure invitations and initial password/recovery flows, full event/session administration and publishing rules, actual QR generation from the permanent deployed URL, a validated anonymous submission boundary, shared/durable rate limits, idempotent retries, draft retention/privacy decisions, moderator mutation concurrency, authorised Realtime notifications/recovery, and real-device/load testing.

Keep anonymous question writes and moderator mutation UI disabled until those boundaries exist. Realtime must remain a notification mechanism with PostgreSQL as the authoritative source. Deployment rollback should disable affected features and use a reviewed forward migration or restore process; never drop tables containing real attendee records as an ad hoc rollback.
