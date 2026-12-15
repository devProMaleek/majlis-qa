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

const ERROR_MESSAGES = new Map<string, string>([
  [
    "40001",
    "Another moderator changed this question. The list has been refreshed.",
  ],
  [
    "22023",
    "That change isn't allowed for this question. The list has been refreshed.",
  ],
  ["42501", "You no longer have access to this lecture."],
]);

/** Classify by the database error code, never by HTTP status: 40001 arrives as HTTP 500. */
export function transitionErrorMessage(code: string | undefined): string {
  return (
    (code === undefined ? undefined : ERROR_MESSAGES.get(code)) ??
    "Not saved. Check your connection and try again."
  );
}
