# GitGuardian remediation — 24 November 2026

## Finding and code change

GitGuardian incident **40941943** reports the shared development password formerly exported by `scripts/seed-local-backend.ts` in commit `b2cbbe1`. It was used solely for five invented accounts on the isolated local Supabase project. No hosted credential was involved.

The shared literal is removed from the current seed script and setup documentation. `backend:env` now generates a random password from 32 cryptographic random bytes and stores it only as `TEST_REVIEW_PASSWORD` in ignored `.env.test.local`. Both local environment files have owner-only permissions. Repeated setup preserves the generated password. The seed script and API/browser tests read the environment value on demand; missing or invalid values fail without a default password or credential disclosure.

The five fake local accounts were reseeded using the new credential. A direct Auth check confirmed that the old published password is rejected and the new generated password signs in. No generated password was printed or added to source control. See [local setup instructions](backend-foundation.md#local-review-accounts) for reviewing the local accounts and deliberately rotating the password again.

## Verification

On Node.js 24.20.0:

- Lint, typecheck and production build passed.
- **18 unit tests passed**, including generation, preservation/environment parsing, validation without input disclosure and missing-password failure.
- **30 real backend tests passed** with the generated password.
- **68 Chromium browser tests passed**, without skips or retries, using the generated password at all four viewport sizes.
- Actual local setup rerun preserved the password; both environment files have mode `0600`.
- The reported password literal is absent from current source; actual local environment files remain excluded from Git.
- Diff whitespace checks passed.

An obsolete duplicate generated Next.js type file caused an initial typecheck failure. Only duplicate generated files were removed; typecheck then passed. Existing untracked source copies were preserved. No schema migration, hosted mutation, scanner suppression configuration, history rewrite, commit or push was performed in this follow-up.

## Historical incident still needs classification

The remote check on `07d57f9` was verified to remain **failure**. GitGuardian scans every PR commit, so removing a literal from the latest code does not remove its occurrence in an earlier commit. GitGuardian documents [classification actions for test credentials](https://docs.gitguardian.com/internal-monitoring/prevent/detect-secrets-in-real-time-in-github) and [ignored-incident reasons](https://docs.gitguardian.com/internal-repositories-monitoring/remediate/overview).

To address this specific historical fixture without disabling scanning:

1. Open [incident 40941943](https://dashboard.gitguardian.com/workspace/385644/incidents/40941943).
2. Choose **Ignore** and select the **test credential** reason. Alternatively, when enabled for the workspace, open the GitGuardian check on PR #1 and use **Skip: test credential**.
3. Verify that the GitGuardian check is no longer blocking the PR. The external result has not yet been verified as passing.

The GitHub connector does not expose this GitGuardian action. Browser access was attempted, but the Chrome connection timed out twice before the classification controls could be reached. No incident classification or scanner setting was changed. After the review handoff, the user authorised committing and pushing this remediation on 29 November 2026, followed by moving ongoing work to the existing cloned checkout.
