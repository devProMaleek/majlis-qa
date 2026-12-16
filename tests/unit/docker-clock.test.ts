import assert from "node:assert/strict";
import { test } from "node:test";
import {
  judgeClockSample,
  parseStatTime,
} from "../../scripts/load/run-attendee-load.mjs";

test("a container's file time is read to the millisecond, in any time zone", () => {
  assert.equal(
    parseStatTime("2026-12-16 10:17:19.859387098 +0000\n"),
    Date.parse("2026-12-16T10:17:19.859Z"),
  );
  assert.equal(
    parseStatTime("2026-12-16 11:17:19.859387098 +0100"),
    Date.parse("2026-12-16T10:17:19.859Z"),
  );
  assert.equal(parseStatTime("stat: can't stat '/tmp/now'"), undefined);
  assert.equal(parseStatTime(""), undefined);
});

test("a reading inside a narrow window means the clocks agree", () => {
  assert.equal(
    judgeClockSample({ before: 1_000, after: 1_056, reading: 1_002 }).verdict,
    "agrees",
  );
});

test("a reading well outside the window is a clock that's off, either way", () => {
  const ahead = judgeClockSample({ before: 1_000, after: 1_056, reading: 2_056 });
  assert.equal(ahead.verdict, "off");
  assert.equal(ahead.offsetMs, 1_028);
  const behind = judgeClockSample({ before: 1_000, after: 1_056, reading: 600 });
  assert.equal(behind.verdict, "off");
  assert.equal(behind.offsetMs, -428);
});

test("a window too wide to rule out a skew of more than 250 ms proves nothing", () => {
  // A container 1,000 ms ahead that read its clock early in a slow start:
  // the reading falls inside the window, but the skew can't be ruled out.
  assert.equal(
    judgeClockSample({ before: 100, after: 1_600, reading: 1_100 }).verdict,
    "unclear",
  );
  // A narrow window that only partly clears the tolerance.
  assert.equal(
    judgeClockSample({ before: 1_000, after: 1_056, reading: 1_258 }).verdict,
    "unclear",
  );
});
