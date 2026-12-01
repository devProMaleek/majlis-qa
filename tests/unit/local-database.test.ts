import assert from "node:assert/strict";
import { test } from "node:test";
import { testBackendConfig } from "../../scripts/seed-local-backend";
import { testDatabase } from "../backend/helpers";

test("local database guards reject connection-target query overrides", (t) => {
  const names = [
    "TEST_TARGET",
    "TEST_DATABASE_URL",
    "TEST_SUPABASE_URL",
    "TEST_SUPABASE_KEY",
    "TEST_SUPABASE_SECRET_KEY",
  ] as const;
  const previous = names.map((name) => [name, process.env[name]] as const);
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  delete process.env.TEST_TARGET;
  process.env.TEST_SUPABASE_URL = "http://127.0.0.1:54391";
  process.env.TEST_SUPABASE_KEY = "unit-test-public-key";
  process.env.TEST_SUPABASE_SECRET_KEY = "unit-test-provisioning-key";
  const local = "postgresql://127.0.0.1:54392/postgres";

  for (const suffix of [
    "?host=remote.example.test",
    "?port=5432",
    "?host=remote.example.test&port=5432",
    "?h%6fst=remote.example.test",
    "?host=127.0.0.1&host=remote.example.test",
    "?host=",
    "?port=",
    "?hostaddr=203.0.113.10",
  ]) {
    process.env.TEST_DATABASE_URL = local + suffix;
    assert.throws(() => testBackendConfig(), /connection target/);
    assert.throws(() => testDatabase(), /connection target/);
  }

  for (const value of [local, local + "?application_name=majlis-tests"]) {
    process.env.TEST_DATABASE_URL = value;
    assert.equal(testBackendConfig().database.connectionString, value);
    assert.equal(testDatabase().connectionString, value);
  }
});
