import type { Database } from "@/lib/supabase/database.types";

export type QuestionStatus = Database["public"]["Enums"]["question_status"];

export const QUESTION_STATUSES = [
  "new",
  "selected",
  "answered",
  "dismissed",
] as const satisfies readonly QuestionStatus[];

export type ModerationQuestion = {
  id: string;
  body: string;
  status: QuestionStatus;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type QuestionAction =
  | "select"
  | "dismiss"
  | "answer"
  | "return"
  | "reopen"
  | "restore";

/** The status each action asks the database for. */
export const ACTION_TARGET: Record<QuestionAction, QuestionStatus> = {
  select: "selected",
  dismiss: "dismissed",
  answer: "answered",
  return: "new",
  reopen: "selected",
  restore: "new",
};

// PRD section 9. transition_question enforces the same table; this only
// decides which buttons to show.
const ACTIONS: Record<QuestionStatus, readonly QuestionAction[]> = {
  new: ["select", "dismiss"],
  selected: ["answer", "return", "dismiss"],
  answered: ["reopen"],
  dismissed: ["restore"],
};

export function allowedActions(status: QuestionStatus): QuestionAction[] {
  return [...ACTIONS[status]];
}

export const ACTION_LABEL: Record<QuestionAction, string> = {
  select: "Select",
  dismiss: "Dismiss",
  answer: "Mark answered",
  return: "Return to queue",
  reopen: "Reopen",
  restore: "Restore",
};

export const STATUS_LABEL: Record<QuestionStatus, string> = {
  new: "New",
  selected: "Selected",
  answered: "Answered",
  dismissed: "Dismissed",
};

/**
 * Combines the list on screen with rows from the server, keeping whichever
 * copy of each question has the higher revision, so a reload that raced a
 * transition cannot undo it. A full reload decides which questions exist;
 * a partial update (one transition's row) changes only the rows it names.
 */
export function mergeQuestions(
  current: readonly ModerationQuestion[],
  incoming: readonly ModerationQuestion[],
  { partial = false }: { partial?: boolean } = {},
): ModerationQuestion[] {
  const newer = (a: ModerationQuestion, b: ModerationQuestion | undefined) =>
    b && b.revision > a.revision ? b : a;
  if (partial) {
    const updates = new Map(incoming.map((question) => [question.id, question]));
    return current.map((question) => {
      const update = updates.get(question.id);
      return update ? newer(update, question) : question;
    });
  }
  const onScreen = new Map(current.map((question) => [question.id, question]));
  return incoming.map((question) => newer(question, onScreen.get(question.id)));
}

/** "#1" is the first question the lecture received. */
export function questionNumbers(
  questions: readonly ModerationQuestion[],
): Map<string, number> {
  return new Map(
    questions
      .toSorted(oldestFirst("createdAt"))
      .map((question, index) => [question.id, index + 1]),
  );
}

export function receivedLabel(createdAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(createdAt)) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} hr ago`;
}

export function countByStatus(
  questions: readonly ModerationQuestion[],
): Record<QuestionStatus, number> {
  const counts: Record<QuestionStatus, number> = {
    new: 0,
    selected: 0,
    answered: 0,
    dismissed: 0,
  };
  for (const question of questions) counts[question.status] += 1;
  return counts;
}

type Order = (a: ModerationQuestion, b: ModerationQuestion) => number;

const byId: Order = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const oldestFirst =
  (key: "createdAt" | "updatedAt"): Order =>
  (a, b) =>
    Date.parse(a[key]) - Date.parse(b[key]) || byId(a, b);
const newestChangeFirst: Order = (a, b) =>
  Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || byId(a, b);

const ORDER: Record<QuestionStatus | "all", Order> = {
  all: oldestFirst("createdAt"),
  new: oldestFirst("createdAt"),
  // Selected questions are read out in the order moderators chose them.
  selected: oldestFirst("updatedAt"),
  answered: newestChangeFirst,
  dismissed: newestChangeFirst,
};

export function visibleQuestions(
  questions: readonly ModerationQuestion[],
  filter: QuestionStatus | "all",
  search: string,
): ModerationQuestion[] {
  const term = search.trim().toLowerCase();
  return questions
    .filter(
      (question) =>
        (filter === "all" || question.status === filter) &&
        question.body.toLowerCase().includes(term),
    )
    .sort(ORDER[filter]);
}

// Refusals after which the screen reloads the list to show the current state.
const REFUSALS = new Map<string, string>([
  ["40001", "Another moderator changed this question."],
  ["22023", "That change isn't allowed for this question."],
]);

/**
 * The message for an action the database did not confirm. `code` is the
 * database error code, or null when no database reply arrived: the change
 * may then have been saved and only the response lost. Classify by the
 * code, never by HTTP status: 40001 arrives as HTTP 500.
 */
export function transitionErrorMessage(
  code: string | null,
  { refreshed }: { refreshed: boolean },
): string {
  if (code === null)
    return "Couldn't confirm the change. Check the question's status before trying again.";
  if (code === "42501") return "You no longer have access to this lecture.";
  const refusal = REFUSALS.get(code);
  if (refusal === undefined) return "Not saved. Try again.";
  return refreshed ? `${refusal} The list has been refreshed.` : refusal;
}

/**
 * A question's opening words, to name it in a message: whitespace collapsed,
 * and at most `max` characters, cut at the last whole word where there is
 * one. Counts characters, not UTF-16 units, so nothing is cut in half.
 */
export function questionExcerpt(body: string, max = 60): string {
  const text = body.trim().replace(/\s+/g, " ");
  const characters = Array.from(text);
  if (characters.length <= max) return text;
  const head = characters.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  return `${space > head.length / 2 ? head.slice(0, space) : head}…`;
}
