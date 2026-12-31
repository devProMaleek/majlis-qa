# Backend tests against hosted staging

The backend suite (`tests/backend/`) runs against the isolated local stack by default, both locally and in CI. Pull-request CI never runs the staging target and holds no staging credentials. The only workflow that reaches staging is the manual load test (`.github/workflows/load-staging.yml`), whose `staging-load` environment holds only the staging address, its publishable key and the review moderator's password, never the database password or the secret key ([kbc/load-test.md](kbc/load-test.md)). It can also run against the hosted **staging** Supabase project, `majlis-qa-staging` (project ref `hdyayzefjyzquxthhbhn`), to check grants, RLS, Auth and the session RPC through the real hosted Data API. Production is never a test target.

## What runs where

| Target | How it is selected | Database connection | API |
| --- | --- | --- | --- |
| Local (default) | `TEST_TARGET` unset or `local`, `.env.test.local` | `127.0.0.1:54392/postgres` | `http://127.0.0.1:54391` |
| Staging | `TEST_TARGET=staging`, `.env.staging.local` | Staging session pooler, `aws-N-us-east-1.pooler.supabase.com:5432`, user `postgres.hdyayzefjyzquxthhbhn`, TLS verified | `https://hdyayzefjyzquxthhbhn.supabase.co` |

`scripts/test-target.mjs` enforces this for every test and seed connection:

- Any URL containing the production project ref is refused.
- Query parameters that change the host, address or port are refused.
- On staging, parameters that change TLS (`sslmode`, `ssl`, `sslrootcert`, `sslcert`, `sslkey`, `uselibpqcompat`) are refused. The direct `db.<ref>.supabase.co` host, which is IPv6-only on the Free plan, and the transaction pooler on port 6543 are refused too.
- Invalid URLs fail with a generic message, so a password in the input is never echoed.

## TLS

Supabase's pooler presents a certificate chain that ends at Supabase's own root CA, which Node does not trust by default. Staging connections verify the chain and hostname against `supabase/certs/supabase-root-2021-ca.pem`, never with `rejectUnauthorized: false`. The file holds the two public "Supabase Root 2021 CA" certificates embedded in the Supabase CLI binary pinned by `package-lock.json` (`@supabase/cli-darwin-arm64`):

| SHA-256 fingerprint | Expires |
| --- | --- |
| `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA` | 26 April 2031 (verifies the pooler chain as of 30 November 2026) |
| `5F:9B:77:95:1A:7A:A1:30:3F:9B:58:EE:A9:BF:A8:9E:35:8C:FD:C1:5F:97:86:FF:10:D4:93:0A:72:2C:9A:E2` | 1 September 2035 |

If Supabase rotates its CA, replace the file from a trusted source (the Supabase dashboard's SSL certificate download or a newer pinned CLI), never from the certificate chain a connection presents.

## One-time setup

1. Sign the Supabase CLI in: `npm run supabase -- login`.
2. Reset the staging database password: Supabase dashboard → `majlis-qa-staging` → Database settings → Reset database password. Reset it rather than copying the Vercel-provisioned password out of Vercel. That password lives only in the integration-managed preview variables, which Vercel flags as readable secrets (see [deployment.md](deployment.md#environment-variables)). Resetting it makes the `POSTGRES_*` preview variables stale; the app does not read them.
3. Run `npm run staging:env` in an interactive terminal. It reads the staging publishable and secret API keys through the CLI, asks for the **session pooler** connection string (dashboard → Connect → Session pooler, with the new password filled in and percent-encoded) without echoing it, and writes the ignored `.env.staging.local` with mode 600. It generates its own review-account password and keeps it on later runs. Nothing secret is printed.

## Running

```sh
npm run backend:seed:staging   # optional: provision the review accounts and sample records
npm run test:backend:staging
```

A full run takes about 12 minutes from a high-latency connection, because each database test opens its own TLS connection to the pooler, and longer if the network is unstable. Network failures (`ECONNRESET`, `ENOTFOUND`, `EADDRNOTAVAIL`, "Connection terminated unexpectedly") are not test failures. Check for leftover fixtures (below), then rerun the affected file on a stable connection, for example `node --env-file=.env.staging.local --import tsx --test tests/backend/database.test.ts`.

The suite creates invented organisations, events, sessions, questions and `@majlis.example.test` / `@example.test` accounts on staging. The API tests leave the five review accounts and their sample records in place for later runs. They also join private Realtime channels, and the moderator test briefly closes the review session `a4000000-0000-4000-8000-000000000001` and reopens it. If a run stops in between, that session stays closed and later API tests fail; reopen it as the database owner with `update public.lecture_sessions set status='open' where id='a4000000-0000-4000-8000-000000000001';`. Staging is connected only to Vercel preview builds, so those accounts can also sign in on previews.

### Leftover database fixtures

`tests/backend/database.test.ts` runs inside one transaction and rolls it back, so it leaves nothing behind even when the connection drops. `tests/backend/concurrency.test.ts` is different: its competing connections can only see committed rows, so it commits the fixtures and deletes them at the end through the same connection. If that connection fails after the commit, the fixtures stay on staging, and the next database or concurrency run fails on duplicate IDs; rolling back cannot remove them.

After a network failure in the concurrency test, run this in the staging SQL Editor (Supabase dashboard → `majlis-qa-staging` → SQL Editor). Check that the project name is `majlis-qa-staging` first.

```sql
-- The fixed fixture IDs from tests/backend/helpers.ts, as the test's own cleanup removes them.
-- Deleting the organisations also removes their events, sessions, memberships, assignments and questions.
select count(*) as leftover_organisations from public.organisations
where id in ('20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002');

delete from public.organisations
where id in ('20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002');
delete from auth.users
where id in (
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004'
);
```

These IDs belong only to the database-test fixtures; the review accounts and organisations that the API tests and `backend:seed:staging` keep use other IDs.

### Known failures on staging

- **Just after staging is restored from a pause**, the live updates test ("question signals reach only staff who can access the lecture and carry no text") can fail with `CHANNEL_ERROR`. Wait a minute, then rerun `api.test.ts`.
- **After a load test**, "deletes attempt rows once they are older than the rate-limit window" fails if 99 or more old rows are left in `private.submission_attempts`. A load test can leave about 500, and each question sent deletes at most 100. Running the tests again may not clear enough: `api.test.ts` sends only one question, and `submission.test.ts` rolls back its own clean-up. Delete the old rows in the staging SQL Editor (check the project name first, as above), then rerun `submission.test.ts`:

  ```sql
  -- Only rows past the 5-minute rate-limit window, which the app no longer uses.
  delete from private.submission_attempts where accepted_at < now() - interval '5 minutes';
  ```

## Results

31 December 2026, against `majlis-qa-staging` with all eight migrations: all 82 backend tests passed, 80 on the first run and the other two on a second. The two were the ones described [above](#known-failures-on-staging): staging had just been restored, and 101 old rate-limit rows were still there from the load test of 22 December, few enough for a rerun of `api.test.ts` to clear. Afterwards staging held no leftover database-test fixtures.

30 November 2026, against `majlis-qa-staging`: every one of the 30 backend tests passed. The first full run passed 29 of 30; the concurrency test hit a TLS connection reset and then passed in three later runs. Later full runs failed only on local network errors, never on an assertion. Afterwards staging held no leftover database-test fixtures, no transactions left open, and only the two seeded review organisations.
