import assert from "node:assert/strict";
import { test } from "node:test";
import {
  lectureChangeErrorMessage,
  newerLecture,
} from "../../src/lib/moderation/lecture-status";

const lecture = {
  id: "a4000000-0000-4000-8000-000000000005",
  title: "Practice Lecture 2",
  lecturerName: null,
  position: 2,
  status: "scheduled" as const,
  revision: 3,
  eventId: "a3000000-0000-4000-8000-000000000001",
  eventName: "Moderator Practice",
};

test("another open lecture is named when the database names it", () => {
  assert.equal(
    lectureChangeErrorMessage("23505", "Practice Lecture 1", { refreshed: true }),
    "'Practice Lecture 1' is still open. Close it first, or ask the admin.",
  );
  assert.equal(
    lectureChangeErrorMessage("23505", null, { refreshed: true }),
    "Another lecture is still open. Close it first, or ask the admin.",
  );
  assert.equal(
    lectureChangeErrorMessage("23505", "  ", { refreshed: true }),
    "Another lecture is still open. Close it first, or ask the admin.",
  );
});

test("a stale lecture says whether it was refreshed", () => {
  assert.equal(
    lectureChangeErrorMessage("40001", null, { refreshed: true }),
    "This lecture was changed by someone else. It has been refreshed.",
  );
  assert.equal(
    lectureChangeErrorMessage("40001", null, { refreshed: false }),
    "This lecture was changed by someone else. Reload the page to see the latest.",
  );
});

test("lost access, a lost reply and anything else have their own copy", () => {
  assert.equal(
    lectureChangeErrorMessage("42501", null, { refreshed: false }),
    "You no longer have access to this lecture.",
  );
  assert.equal(
    lectureChangeErrorMessage(null, null, { refreshed: true }),
    "Couldn't confirm the change. Check the lecture's status before trying again.",
  );
  assert.equal(
    lectureChangeErrorMessage("22023", null, { refreshed: true }),
    "Not saved. Try again.",
  );
});

test("a lecture row replaces what is shown only when it is as new or newer", () => {
  const newer = { ...lecture, status: "open" as const, revision: 4 };
  assert.deepEqual(newerLecture(lecture, newer), newer);
  assert.deepEqual(newerLecture(newer, lecture), newer);
  const same = { ...lecture, title: "Renamed" };
  assert.deepEqual(newerLecture(lecture, same), same);
});
