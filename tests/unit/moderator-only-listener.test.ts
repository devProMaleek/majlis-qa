import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkOptions, loadRowsFromList } from "../../scripts/load/moderator-latency";
import { testApiConfig } from "../../scripts/seed-local-backend";

test("only load-test questions are kept, with stored times read to the millisecond", () => {
  const rows = loadRowsFromList(
    [
      {
        id: "a",
        body: "[load 1797519481000] Load test question",
        created_at: "2026-12-17T14:58:01.123456+00:00",
      },
      { id: "b", body: "A real question", created_at: "2026-12-17T14:58:02+00:00" },
    ],
    1_000,
  );
  assert.deepEqual(rows, [
    {
      id: "a",
      body: "[load 1797519481000] Load test question",
      created_at: new Date(Date.UTC(2026, 11, 17, 14, 58, 1, 123)),
    },
  ]);
});

test("a read that reaches its limit fails instead of undercounting", () => {
  const row = { id: "x", body: "[load 1] q", created_at: "2026-12-17T14:58:01Z" };
  assert.throws(() => loadRowsFromList([row, row, row], 3), /stops at 3 questions/);
});

test("an unreadable stored time fails", () => {
  assert.throws(
    () => loadRowsFromList([{ id: "x", body: "[load 1] q", created_at: "yesterday" }], 10),
    /time/,
  );
});

test("the check needs --expect and the database", () => {
  checkOptions({ check: true, expect: "500" });
  checkOptions({ "moderator-only": true });
  assert.throws(() => checkOptions({ check: true }), /--expect/);
  assert.throws(
    () => checkOptions({ check: true, expect: "500", "moderator-only": true }),
    /need the database/,
  );
});

test("the moderator-only config needs no database or secret key", (t) => {
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  process.env.TEST_TARGET = "local";
  process.env.TEST_SUPABASE_URL = "http://127.0.0.1:54391";
  process.env.TEST_SUPABASE_KEY = "sb_publishable_test";
  delete process.env.TEST_DATABASE_URL;
  delete process.env.TEST_SUPABASE_SECRET_KEY;
  assert.deepEqual(testApiConfig(), {
    target: "local",
    url: "http://127.0.0.1:54391",
    key: "sb_publishable_test",
  });
  delete process.env.TEST_SUPABASE_KEY;
  assert.throws(() => testApiConfig(), /Run backend:env first/);
});

test("an earlier run's report can't stand in for this run's, even when the listener stops early", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "load-report-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const report = path.join(dir, "moderators.json");
  writeFileSync(report, '{"questions":6}\n');
  // Without --session the listener stops before it signs in or reads anything.
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/load/moderator-latency.ts", "--moderator-only", "--report-file", report],
    { encoding: "utf8" },
  );
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Pass --session/);
  assert.equal(existsSync(report), false);
});
