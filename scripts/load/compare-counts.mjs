// Compares how many questions k6 confirmed with how many the moderator
// listeners found in their final read of the lecture. The staging load
// workflow runs it last; see docs/kbc/load-test.md.
//
//   node scripts/load/compare-counts.mjs --k6-summary <k6's JSON summary>
//     --moderators <load-latency's --report-file>
//
// The two must match: a question the moderators can't see, or one stored
// without its confirmation, fails the run. The stored count itself is
// checked afterwards with load:latency --check, which needs the database.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const questions = (count) => `${count} question${count === 1 ? "" : "s"}`;

const isCount = (value) => Number.isInteger(value) && value >= 0;

/**
 * Whether k6's confirmed count (`questions_accepted`, absent from the
 * summary when nothing was accepted) matches the moderators' count.
 * A missing or unreadable file reaches here as undefined.
 */
export function compareCounts(k6Summary, moderatorReport) {
  const metrics = k6Summary?.metrics;
  if (typeof metrics !== "object" || metrics === null)
    return { passed: false, message: "FAIL: k6 left no summary, so its confirmed count is unknown." };
  const accepted = metrics.questions_accepted === undefined ? 0 : metrics.questions_accepted.count;
  if (!isCount(accepted))
    return { passed: false, message: "FAIL: k6's summary has no readable questions_accepted count." };
  const found = moderatorReport?.questions;
  if (!isCount(found))
    return {
      passed: false,
      message: "FAIL: the moderators left no report of the questions they found.",
    };
  if (accepted === found)
    return {
      passed: true,
      message: `k6 confirmed ${questions(accepted)} and the moderators' final read found ${found}.`,
    };
  return {
    passed: false,
    message: `FAIL: k6 confirmed ${questions(accepted)} but the moderators' final read found ${found}. A question was stored that a moderator can't see, or a confirmation was lost. See docs/kbc/load-test.md.`,
  };
}

/** The file's JSON, or undefined if it is missing or isn't JSON. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

if (process.argv[1]?.endsWith("compare-counts.mjs")) {
  const { values } = parseArgs({
    options: {
      "k6-summary": { type: "string" },
      moderators: { type: "string" },
    },
  });
  if (!values["k6-summary"] || !values.moderators) {
    console.error("Pass --k6-summary and --moderators.");
    process.exitCode = 1;
  } else {
    const { passed, message } = compareCounts(
      readJson(values["k6-summary"]),
      readJson(values.moderators),
    );
    if (passed) console.log(message);
    else console.error(message);
    process.exitCode = passed ? 0 : 1;
  }
}
