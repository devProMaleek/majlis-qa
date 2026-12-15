import { z } from "zod";
import { normaliseQuestionBody } from "@/lib/questions/rules";

// What an attendee is typing survives reloads and dropped connections. Phones
// may refuse storage (private browsing, quotas, blocked cookies), so every call
// falls back to memory for the life of the page.

export type Draft = {
  body: string;
  // The lecture that was open when typing started. A draft is never moved to
  // another lecture without the attendee choosing it.
  sessionId: string;
  sessionTitle: string;
  // Reused while the text is unchanged, so a retry of a send that was stored
  // but never confirmed cannot create a duplicate. Cleared once the server
  // answers that the lecture had closed, since nothing was stored.
  submissionId: string | null;
  attemptedBody: string | null;
};

const DEVICE_KEY = "majlis:device";
const draftKey = (eventId: string) => `majlis:draft:${eventId}`;
const closedKey = (eventId: string) => `majlis:closed:${eventId}`;

const draftSchema = z.object({
  body: z.string(),
  sessionId: z.string(),
  sessionTitle: z.string(),
  submissionId: z.string().nullable(),
  attemptedBody: z.string().nullable(),
});

let memoryDeviceId: string | null = null;
// Drafts whose last save or removal could not reach storage. While an entry
// exists it is newer than anything storage holds for that event; null means
// the draft was cleared.
const memoryDrafts = new Map<string, Draft | null>();

function read(storage: Storage | null, key: string): string | null | undefined {
  try {
    return storage ? storage.getItem(key) : undefined;
  } catch {
    return undefined;
  }
}

function write(storage: Storage | null, key: string, value: string): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(storage: Storage | null, key: string): boolean {
  try {
    storage?.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function getDeviceId(storage: Storage | null): string {
  const stored = read(storage, DEVICE_KEY);
  if (stored && z.uuid().safeParse(stored).success) {
    memoryDeviceId = stored;
    return stored;
  }
  memoryDeviceId ??= crypto.randomUUID();
  write(storage, DEVICE_KEY, memoryDeviceId);
  return memoryDeviceId;
}

export function loadDraft(storage: Storage | null, eventId: string): Draft | null {
  if (memoryDrafts.has(eventId)) return memoryDrafts.get(eventId) ?? null;
  const stored = read(storage, draftKey(eventId));
  if (!stored) return null;
  try {
    const parsed = draftSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveDraft(storage: Storage | null, eventId: string, draft: Draft) {
  if (write(storage, draftKey(eventId), JSON.stringify(draft))) memoryDrafts.delete(eventId);
  else memoryDrafts.set(eventId, { ...draft });
}

export function clearDraft(storage: Storage | null, eventId: string) {
  // If storage keeps the old draft, remember that it was cleared so a sent
  // or deleted question does not come back while this page is open.
  if (remove(storage, draftKey(eventId))) memoryDrafts.delete(eventId);
  else memoryDrafts.set(eventId, null);
}

// The lecture the server said had closed when a question was sent to it,
// kept so that after a reload the page still knows while lecture checks fail.
// Nothing is kept when storage refuses; the server still checks every send.
export function loadClosedLecture(
  storage: Storage | null,
  eventId: string,
): string | null {
  return read(storage, closedKey(eventId)) || null;
}

export function saveClosedLecture(
  storage: Storage | null,
  eventId: string,
  sessionId: string | null,
) {
  if (sessionId) write(storage, closedKey(eventId), sessionId);
  else remove(storage, closedKey(eventId));
}

// True while a send of this exact question may have been stored but was never
// confirmed. Compared as the server sees the text, so an edit that only adds
// or removes surrounding whitespace is still the same question.
export function isUnconfirmed(draft: Draft | null): boolean {
  return (
    draft !== null &&
    draft.submissionId !== null &&
    draft.attemptedBody !== null &&
    normaliseQuestionBody(draft.attemptedBody) ===
      normaliseQuestionBody(draft.body)
  );
}

// The submission ID to send this draft with: the previous one while the
// question is unchanged, a new one once it has been edited (Review Focus 2).
export function submissionIdFor(
  draft: Draft,
  newId: () => string,
): Draft & { submissionId: string } {
  if (draft.submissionId !== null && isUnconfirmed(draft))
    return { ...draft, submissionId: draft.submissionId };
  return { ...draft, submissionId: newId(), attemptedBody: draft.body };
}
