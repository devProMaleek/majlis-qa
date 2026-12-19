import assert from "node:assert/strict";
import { test } from "node:test";
import { compareCounts } from "../../scripts/load/compare-counts.mjs";

/** k6's summary as --summary-export writes it; the counter is absent at 0. */
function k6(count?: number) {
  return {
    metrics: count === undefined ? {} : { questions_accepted: { count, rate: 1 } },
  };
}

test("matching counts pass", () => {
  assert.deepEqual(compareCounts(k6(500), { questions: 500 }), {
    passed: true,
    message: "k6 confirmed 500 questions and the moderators' final read found 500.",
  });
});

test("a different count fails, either way round", () => {
  assert.equal(compareCounts(k6(500), { questions: 499 }).passed, false);
  assert.match(
    compareCounts(k6(500), { questions: 501 }).message,
    /^FAIL: k6 confirmed 500 questions but the moderators' final read found 501\./,
  );
});

test("no accepted questions counts as 0", () => {
  assert.equal(compareCounts(k6(), { questions: 0 }).passed, true);
});

test("a missing k6 summary fails instead of passing", () => {
  const result = compareCounts(undefined, { questions: 3 });
  assert.equal(result.passed, false);
  assert.match(result.message, /k6 left no summary/);
});

test("a missing or malformed moderators' report fails", () => {
  assert.match(compareCounts(k6(3), undefined).message, /moderators left no report/);
  assert.equal(compareCounts(k6(3), { questions: "3" }).passed, false);
});
