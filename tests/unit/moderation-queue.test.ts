import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTION_LABEL,
  ACTION_TARGET,
  allowedActions,
  countByStatus,
  mergeQuestions,
  questionExcerpt,
  questionNumbers,
  receivedLabel,
  transitionErrorMessage,
  visibleQuestions,
  type ModerationQuestion,
  type QuestionStatus,
} from "../../src/lib/moderation/queue";

function question(
  id: string,
  status: QuestionStatus,
  body: string,
  createdAt: string,
  updatedAt: string = createdAt,
): ModerationQuestion {
  return { id, status, body, revision: 1, createdAt, updatedAt };
}

const at = (minute: number) =>
  `2026-12-24T10:${String(minute).padStart(2, "0")}:00.000Z`;

test("each status offers only the actions section 9 allows", () => {
  assert.deepEqual(allowedActions("new"), ["select", "dismiss"]);
  assert.deepEqual(allowedActions("selected"), ["answer", "return", "dismiss"]);
  assert.deepEqual(allowedActions("answered"), ["reopen"]);
  assert.deepEqual(allowedActions("dismissed"), ["restore"]);
});

test("the offered actions are exactly the seven section 9 transitions", () => {
  const pairs = (["new", "selected", "answered", "dismissed"] as const)
    .flatMap((from) =>
      allowedActions(from).map((action) => `${from}→${ACTION_TARGET[action]}`),
    )
    .sort();
  assert.deepEqual(
    pairs,
    [
      "answered→selected",
      "dismissed→new",
      "new→dismissed",
      "new→selected",
      "selected→answered",
      "selected→dismissed",
      "selected→new",
    ].sort(),
  );
});

test("counts include every status, even with no questions", () => {
  assert.deepEqual(countByStatus([]), {
    new: 0,
    selected: 0,
    answered: 0,
    dismissed: 0,
  });
  assert.deepEqual(
    countByStatus([
      question("a", "new", "First question here", at(1)),
      question("b", "new", "Second question here", at(2)),
      question("c", "dismissed", "Third question here", at(3)),
    ]),
    { new: 2, selected: 0, answered: 0, dismissed: 1 },
  );
});

const queue: ModerationQuestion[] = [
  question("n2", "new", "Second new question", at(2)),
  question("n1", "new", "First new question", at(1)),
  question("s1", "selected", "Asked first, selected last", at(3), at(20)),
  question("s2", "selected", "Asked last, selected first", at(9), at(10)),
  question("a1", "answered", "Answered early", at(4), at(11)),
  question("a2", "answered", "Answered late", at(5), at(15)),
  question("d1", "dismissed", "Dismissed early", at(6), at(12)),
  question("d2", "dismissed", "Dismissed late", at(7), at(16)),
];
const ids = (questions: ModerationQuestion[]) => questions.map((q) => q.id);

test("new and all are oldest first; selected is in order of selection", () => {
  assert.deepEqual(ids(visibleQuestions(queue, "new", "")), ["n1", "n2"]);
  assert.deepEqual(ids(visibleQuestions(queue, "all", "")), [
    "n1",
    "n2",
    "s1",
    "a1",
    "a2",
    "d1",
    "d2",
    "s2",
  ]);
  assert.deepEqual(ids(visibleQuestions(queue, "selected", "")), ["s2", "s1"]);
});

test("answered and dismissed show the most recent change first", () => {
  assert.deepEqual(ids(visibleQuestions(queue, "answered", "")), ["a2", "a1"]);
  assert.deepEqual(ids(visibleQuestions(queue, "dismissed", "")), ["d2", "d1"]);
});

test("ordering never changes the list it was given", () => {
  const before = ids(queue);
  visibleQuestions(queue, "all", "");
  assert.deepEqual(ids(queue), before);
});

test("search is a trimmed, case-insensitive match on the question text only", () => {
  assert.deepEqual(ids(visibleQuestions(queue, "all", "  ANSWERED  ")), [
    "a1",
    "a2",
  ]);
  assert.deepEqual(ids(visibleQuestions(queue, "new", "second")), ["n2"]);
  assert.deepEqual(ids(visibleQuestions(queue, "all", "s1")), []); // IDs are not searched
  assert.equal(visibleQuestions(queue, "all", "   ").length, queue.length);
  assert.deepEqual(
    ids(
      visibleQuestions(
        [question("ar", "new", "ما هو التوكل؟", at(1))],
        "all",
        "التوكل",
      ),
    ),
    ["ar"],
  );
});

test("each refused change has its own message", () => {
  const refreshed = { refreshed: true };
  assert.equal(
    transitionErrorMessage("40001", refreshed),
    "Another moderator changed this question. The list has been refreshed.",
  );
  assert.equal(
    transitionErrorMessage("22023", refreshed),
    "That change isn't allowed for this question. The list has been refreshed.",
  );
  assert.equal(
    transitionErrorMessage("42501", refreshed),
    "You no longer have access to this lecture.",
  );
  for (const unexpected of ["PGRST301", "constructor", "toString"])
    assert.equal(
      transitionErrorMessage(unexpected, refreshed),
      "Not saved. Try again.",
    );
});

test("a refused change claims a refreshed list only after a refresh", () => {
  const notRefreshed = { refreshed: false };
  assert.equal(
    transitionErrorMessage("40001", notRefreshed),
    "Another moderator changed this question.",
  );
  assert.equal(
    transitionErrorMessage("22023", notRefreshed),
    "That change isn't allowed for this question.",
  );
});

test("a change with no reply from the database is never called unsaved", () => {
  // The write may have committed and only the response was lost.
  for (const refreshed of [true, false])
    assert.equal(
      transitionErrorMessage(null, { refreshed }),
      "Couldn't confirm the change. Check the question's status before trying again.",
    );
});

test("a reload never replaces a newer copy of a question it raced with", () => {
  const before = question("q1", "new", "A question to select", at(1));
  const selected = { ...before, status: "selected" as const, revision: 2 };
  // The reload started before the transition and answers with revision 1.
  assert.deepEqual(mergeQuestions([selected], [before]), [selected]);
  // A newer copy from the server wins, and questions it no longer lists go.
  const answered = { ...before, status: "answered" as const, revision: 3 };
  const other = question("q2", "new", "Another question here", at(2));
  assert.deepEqual(
    mergeQuestions([selected, other], [answered]),
    [answered],
  );
  // One returned row updates only its own question.
  assert.deepEqual(mergeQuestions([before, other], [selected], { partial: true }), [
    selected,
    other,
  ]);
  assert.deepEqual(
    mergeQuestions([answered, other], [selected], { partial: true }),
    [answered, other],
  );
});

test("questions are numbered in the order they arrived", () => {
  const numbers = questionNumbers(queue);
  assert.equal(numbers.get("n1"), 1);
  assert.equal(numbers.get("n2"), 2);
  assert.equal(numbers.get("s1"), 3);
  assert.equal(numbers.get("s2"), 8);
});

test("arrival times read as moderators say them", () => {
  const now = Date.parse(at(30));
  assert.equal(receivedLabel(at(30), now), "Just now");
  assert.equal(receivedLabel("2026-12-24T10:29:01.000Z", now), "Just now");
  assert.equal(receivedLabel(at(29), now), "1 min ago");
  assert.equal(receivedLabel(at(5), now), "25 min ago");
  assert.equal(receivedLabel("2026-12-24T09:30:00.000Z", now), "1 hr ago");
  assert.equal(receivedLabel("2026-12-24T07:15:00.000Z", now), "3 hr ago");
  // A phone clock a little behind the server still says "Just now".
  assert.equal(receivedLabel(at(31), now), "Just now");
});

test("every action has a button label", () => {
  assert.deepEqual(ACTION_LABEL, {
    select: "Select",
    dismiss: "Dismiss",
    answer: "Mark answered",
    return: "Return to queue",
    reopen: "Reopen",
    restore: "Restore",
  });
});

test("a question is named by its opening words", () => {
  assert.equal(
    questionExcerpt("What does sabr mean in hardship?"),
    "What does sabr mean in hardship?",
  );
  assert.equal(
    questionExcerpt("  How do we\nkeep   our prayers on time?  "),
    "How do we keep our prayers on time?",
  );
  // Cut at the last whole word, so it fits in a line of the notice.
  assert.equal(
    questionExcerpt(`What does sabr mean in hardship? ${"q".repeat(33)}`),
    "What does sabr mean in hardship?…",
  );
  // No word break to cut at: cut at the limit, never inside a character.
  assert.equal(questionExcerpt("x".repeat(100)), `${"x".repeat(59)}…`);
  const emoji = questionExcerpt("🙂".repeat(70));
  assert.equal(Array.from(emoji).length, 60);
  assert.ok(emoji.endsWith("🙂…"));
});
