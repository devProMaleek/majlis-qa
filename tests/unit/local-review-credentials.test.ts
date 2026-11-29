import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { parseEnv } from "node:util";
import {
  getOrCreateLocalReviewPassword,
  requireLocalReviewPassword,
} from "../../scripts/local-review-credentials.mjs";
import { localReviewPassword } from "../../scripts/seed-local-backend";

test("local review setup generates distinct strong passwords without a default", () => {
  const first = getOrCreateLocalReviewPassword(undefined);
  const second = getOrCreateLocalReviewPassword(undefined);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
});

test("local review setup preserves a valid password and its environment-file round trip", () => {
  const value = randomBytes(32).toString("base64url");
  const file = `TEST_REVIEW_PASSWORD=${JSON.stringify(value)}\n`;
  assert.equal(
    getOrCreateLocalReviewPassword(parseEnv(file).TEST_REVIEW_PASSWORD),
    value,
  );
});

test("local review password validation fails without echoing invalid input", () => {
  for (const value of [undefined, "", "short", " ".repeat(12), "x".repeat(1025)]) {
    assert.throws(() => requireLocalReviewPassword(value), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /TEST_REVIEW_PASSWORD/);
      if (value) assert.ok(!error.message.includes(value));
      return true;
    });
  }
});

test("seeding and sign-in helpers require the environment password without an import-time fallback", (t) => {
  const previous = process.env.TEST_REVIEW_PASSWORD;
  t.after(() => {
    if (previous === undefined) delete process.env.TEST_REVIEW_PASSWORD;
    else process.env.TEST_REVIEW_PASSWORD = previous;
  });
  delete process.env.TEST_REVIEW_PASSWORD;
  assert.throws(() => localReviewPassword(), /TEST_REVIEW_PASSWORD/);
  const value = randomBytes(32).toString("base64url");
  process.env.TEST_REVIEW_PASSWORD = value;
  assert.equal(localReviewPassword(), value);
});
