import { readFileSync } from "node:fs";
import path from "node:path";

// Test tooling may only reach the isolated local stack or the hosted staging
// project. Production is never an accepted target.
export const STAGING_PROJECT_REF = "hdyayzefjyzquxthhbhn";
export const PRODUCTION_PROJECT_REF = "swhvutkycnxcpxhhyuty";

const LOCAL_API_URL = "http://127.0.0.1:54391";
const STAGING_API_URL = `https://${STAGING_PROJECT_REF}.supabase.co`;
// Supabase's session pooler is reachable over IPv4; direct database hosts on
// the Free plan are IPv6-only. Port 5432 is session mode, which keeps
// transactions and role changes on one server connection.
const STAGING_POOLER_HOST = /^aws-\d+-us-east-1\.pooler\.supabase\.com$/;
const STAGING_POOLER_USER = `postgres.${STAGING_PROJECT_REF}`;
// pg lets query parameters replace these URL parts. On the shared pooler the
// user name selects the project, so `user` changes the target too.
const TARGET_OVERRIDES = ["host", "hostaddr", "port", "user"];
// These would replace the TLS settings below, including certificate checks.
// `sslnegotiation=direct` makes pg drop the configured CA for plain `ssl: true`.
const TLS_OVERRIDES = [
  "ssl",
  "sslmode",
  "sslnegotiation",
  "sslrootcert",
  "sslcert",
  "sslkey",
  "uselibpqcompat",
];
// Public Supabase root certificates, copied from the Supabase CLI binary
// pinned in package-lock.json. See docs/staging-tests.md. Resolved from the
// project root (where every npm script runs) because Playwright loads this
// file as CommonJS, where import.meta is unavailable.
const SUPABASE_ROOT_CA = path.join(
  process.cwd(),
  "supabase/certs/supabase-root-2021-ca.pem",
);

export function resolveTestTarget(value = process.env.TEST_TARGET) {
  if (value === undefined || value === "" || value === "local") return "local";
  if (value === "staging") return "staging";
  throw new Error("TEST_TARGET must be 'local' or 'staging'.");
}

export function assertTestApiUrl(target, value) {
  const expected = target === "staging" ? STAGING_API_URL : LOCAL_API_URL;
  if (value !== expected)
    throw new Error(
      `Test tooling for the ${target} target only accepts the Supabase API at ${expected}.`,
    );
  return value;
}

export function assertTestDatabaseUrl(target, value) {
  if (!value)
    throw new Error(
      `Set TEST_DATABASE_URL for the ${target} test database.`,
    );
  let url;
  let decoded;
  try {
    url = new URL(value);
    decoded = decodeURIComponent(value);
  } catch {
    // Never rethrow the parser's error: it carries the raw input, password included.
    throw new Error(
      "TEST_DATABASE_URL is not a valid connection URL. If the password contains / ? # @ or :, percent-encode those characters.",
    );
  }
  if (decoded.includes(PRODUCTION_PROJECT_REF))
    throw new Error("Test tooling refuses the production Supabase project.");
  if (TARGET_OVERRIDES.some((name) => url.searchParams.has(name)))
    throw new Error(
      "Test database URLs cannot override the connection target with query parameters.",
    );
  if (target === "local") {
    if (
      url.hostname !== "127.0.0.1" ||
      url.port !== "54392" ||
      url.pathname !== "/postgres"
    )
      throw new Error(
        "Local backend tests are restricted to 127.0.0.1:54392/postgres.",
      );
    return value;
  }
  if (TLS_OVERRIDES.some((name) => url.searchParams.has(name)))
    throw new Error(
      "Staging database URLs cannot change TLS settings; certificate checks are fixed by the test tooling.",
    );
  // Name the mismatched part without echoing any of the input, which may hold
  // the password, particularly when an unencoded character breaks parsing.
  if (url.hostname === `db.${STAGING_PROJECT_REF}.supabase.co`)
    throw new Error(
      "That is the Direct connection string, which is IPv6-only on the Free plan. In the Connect dialog, choose Session pooler instead.",
    );
  if (STAGING_POOLER_HOST.test(url.hostname) && url.port === "6543")
    throw new Error(
      "That is the Transaction pooler on port 6543. In the Connect dialog, choose Session pooler, which uses port 5432.",
    );
  const problems = [];
  if (!STAGING_POOLER_HOST.test(url.hostname))
    problems.push(
      "the host is not a us-east-1 Supabase pooler host (aws-N-us-east-1.pooler.supabase.com)",
    );
  if (url.port !== "5432")
    problems.push(
      /^\d+$/.test(url.port)
        ? `the port is ${url.port}, not 5432`
        : "the port is missing or not 5432",
    );
  if (decodeURIComponent(url.username) !== STAGING_POOLER_USER)
    problems.push(`the user is not ${STAGING_POOLER_USER}`);
  if (url.pathname !== "/postgres")
    problems.push("the database is not /postgres");
  if (problems.length)
    throw new Error(
      `Staging backend tests only accept the staging project's session pooler URL on port 5432: ${problems.join("; ")}. If the password contains / ? # @ or :, percent-encode those characters.`,
    );
  return value;
}

/**
 * @param {"local" | "staging"} target
 * @param {string | undefined} value
 * @returns {{ connectionString: string, ssl?: { ca: string, rejectUnauthorized: boolean } }}
 */
export function testDatabaseConfig(target, value) {
  const connectionString = assertTestDatabaseUrl(target, value);
  if (target === "local") return { connectionString };
  return {
    connectionString,
    ssl: {
      ca: readFileSync(SUPABASE_ROOT_CA, "utf8"),
      rejectUnauthorized: true,
    },
  };
}
