import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRODUCTION_PROJECT_REF,
  STAGING_PROJECT_REF,
  assertTestApiUrl,
  assertTestDatabaseUrl,
  resolveTestTarget,
  testDatabaseConfig,
} from "../../scripts/test-target.mjs";

const stagingPooler = `postgresql://postgres.${STAGING_PROJECT_REF}:unit-test-password@aws-2-us-east-1.pooler.supabase.com:5432/postgres`;

test("test target defaults to local and only accepts local or staging", () => {
  assert.equal(resolveTestTarget(undefined), "local");
  assert.equal(resolveTestTarget(""), "local");
  assert.equal(resolveTestTarget("local"), "local");
  assert.equal(resolveTestTarget("staging"), "staging");
  for (const value of ["production", "prod", "Staging", " staging"])
    assert.throws(() => resolveTestTarget(value), /TEST_TARGET/);
});

test("each target accepts only its own Supabase API URL", () => {
  assert.equal(
    assertTestApiUrl("local", "http://127.0.0.1:54391"),
    "http://127.0.0.1:54391",
  );
  const staging = `https://${STAGING_PROJECT_REF}.supabase.co`;
  assert.equal(assertTestApiUrl("staging", staging), staging);
  for (const [target, value] of [
    ["local", staging],
    ["staging", "http://127.0.0.1:54391"],
    ["staging", `https://${PRODUCTION_PROJECT_REF}.supabase.co`],
    ["staging", `${staging}/`],
    ["staging", `https://${STAGING_PROJECT_REF}.supabase.co.example.test`],
  ] as const)
    assert.throws(() => assertTestApiUrl(target, value), /only accepts/);
});

test("staging accepts only the staging session pooler", () => {
  assert.equal(assertTestDatabaseUrl("staging", stagingPooler), stagingPooler);
  assert.equal(
    assertTestDatabaseUrl(
      "staging",
      stagingPooler.replace("aws-2-", "aws-0-") + "?application_name=majlis",
    ),
    stagingPooler.replace("aws-2-", "aws-0-") + "?application_name=majlis",
  );
  for (const [value, reason] of [
    // The Connect dialog's other methods get a specific hint.
    [
      `postgresql://postgres:pw@db.${STAGING_PROJECT_REF}.supabase.co:5432/postgres`,
      /Direct connection.*choose Session pooler/,
    ],
    [stagingPooler.replace(":5432/", ":6543/"), /Transaction pooler.*port 5432/],
    // Another project, region, database or port names the mismatched part.
    [
      stagingPooler.replace(`postgres.${STAGING_PROJECT_REF}`, "postgres.abcdefghijklmnopqrst"),
      /the user is not postgres\.hdyayzefjyzquxthhbhn/,
    ],
    [stagingPooler.replace("us-east-1", "eu-west-2"), /the host is not/],
    [stagingPooler.replace(":5432/postgres", ":5432/other"), /the database is not/],
    [
      stagingPooler.replace("pooler.supabase.com", "pooler.supabase.com.example.test"),
      /the host is not/,
    ],
    [stagingPooler.replace(":5432/", ":5433/"), /the port is 5433, not 5432/],
    [stagingPooler.replace(":5432/", "/"), /the port is missing or not 5432/],
    ["postgresql://127.0.0.1:54392/postgres", /session pooler URL/],
  ] as const)
    assert.throws(() => assertTestDatabaseUrl("staging", value), reason);
});

test("an unencoded / in the password is reported without echoing it", () => {
  const broken = `postgresql://postgres.${STAGING_PROJECT_REF}:unit/test-secret@aws-2-us-east-1.pooler.supabase.com:5432/postgres`;
  assert.throws(
    () => assertTestDatabaseUrl("staging", broken),
    (error: unknown) =>
      error instanceof Error &&
      /percent-encode/.test(error.message) &&
      !`${error.stack} ${JSON.stringify({ ...error })}`.includes("test-secret"),
  );
});

test("database guards always refuse the production project", () => {
  for (const target of ["local", "staging"] as const)
    for (const value of [
      stagingPooler.replace(STAGING_PROJECT_REF, PRODUCTION_PROJECT_REF),
      `postgresql://postgres:pw@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres`,
      `postgresql://127.0.0.1:54392/postgres?application_name=${PRODUCTION_PROJECT_REF}`,
    ])
      assert.throws(() => assertTestDatabaseUrl(target, value), /production/);
});

test("staging URLs cannot override the target or the TLS settings", () => {
  for (const suffix of [
    "?host=example.test",
    "?port=6543",
    "?hostaddr=203.0.113.10",
    // On the shared pooler the user name picks the project.
    "?user=postgres.abcdefghijklmnopqrst",
  ])
    assert.throws(
      () => assertTestDatabaseUrl("staging", stagingPooler + suffix),
      /connection target/,
    );
  for (const suffix of [
    "?sslmode=disable",
    "?sslmode=no-verify",
    "?sslnegotiation=direct",
    "?ssl=false",
    "?sslrootcert=/tmp/other.pem",
    "?uselibpqcompat=true",
  ])
    assert.throws(
      () => assertTestDatabaseUrl("staging", stagingPooler + suffix),
      /TLS/,
    );
});

test("invalid database URLs never echo their input", () => {
  for (const target of ["local", "staging"] as const)
    for (const value of [
      "not a url unit-test-secret",
      "postgresql://postgres:unit-test-secret%E0%A4%A@127.0.0.1:54392/postgres",
    ])
      assert.throws(
        () => assertTestDatabaseUrl(target, value),
        (error: unknown) =>
          error instanceof Error &&
          /not a valid connection URL/.test(error.message) &&
          !`${error.stack} ${JSON.stringify({ ...error })}`.includes(
            "unit-test-secret",
          ),
      );
});

test("staging connections verify TLS against the Supabase root CA", () => {
  const config = testDatabaseConfig("staging", stagingPooler);
  assert.equal(config.connectionString, stagingPooler);
  assert.equal(config.ssl?.rejectUnauthorized, true);
  assert.match(config.ssl?.ca ?? "", /BEGIN CERTIFICATE/);
  assert.deepEqual(testDatabaseConfig("local", "postgresql://127.0.0.1:54392/postgres"), {
    connectionString: "postgresql://127.0.0.1:54392/postgres",
  });
});
