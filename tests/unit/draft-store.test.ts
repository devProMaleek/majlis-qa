import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Draft,
  clearDraft,
  getDeviceId,
  isUnconfirmed,
  loadClosedLecture,
  loadDraft,
  saveClosedLecture,
  saveDraft,
  submissionIdFor,
} from "../../src/lib/attendee/draft-store";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function storageWith(entries: Record<string, string> = {}) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    storage: {
      get length() {
        return values.size;
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
      clear: () => values.clear(),
    } satisfies Storage,
  };
}

const throwingStorage = {
  get length(): number {
    throw new Error("SecurityError");
  },
  key() {
    throw new Error("SecurityError");
  },
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("SecurityError");
  },
  removeItem() {
    throw new Error("SecurityError");
  },
  clear() {
    throw new Error("SecurityError");
  },
} satisfies Storage;

function fullStorage() {
  const { storage, values } = storageWith();
  return {
    values,
    storage: {
      ...storage,
      setItem() {
        throw new Error("QuotaExceededError");
      },
    } satisfies Storage,
  };
}

const draft: Draft = {
  body: "Old text here",
  sessionId: "s1",
  sessionTitle: "L1",
  submissionId: null,
  attemptedBody: null,
};

test("a submission ID is kept for unchanged text and replaced when the text changes", () => {
  const first = submissionIdFor(draft, () => "id-1");
  assert.deepEqual(first, { ...draft, submissionId: "id-1", attemptedBody: "Old text here" });
  assert.equal(submissionIdFor(first, () => "id-2").submissionId, "id-1");
  // Review Focus 2: an edited draft must not reuse the old ID.
  assert.equal(submissionIdFor({ ...first, body: "New text here" }, () => "id-3").submissionId, "id-3");
});

test("only an edit the server would see gets a new submission ID", () => {
  const first = submissionIdFor(draft, () => "id-1");
  // The server trims surrounding whitespace, so these are the same question.
  for (const body of ["Old text here ", "\nOld text here\u00a0", "Old text here\n"]) {
    const edited = { ...first, body };
    assert.equal(submissionIdFor(edited, () => "id-2").submissionId, "id-1", JSON.stringify(body));
    assert.equal(isUnconfirmed(edited), true, JSON.stringify(body));
  }
  const changed = { ...first, body: "Old text here?" };
  assert.equal(submissionIdFor(changed, () => "id-3").submissionId, "id-3");
  assert.equal(isUnconfirmed(changed), false);
  assert.equal(isUnconfirmed(draft), false);
  assert.equal(isUnconfirmed(null), false);
});

test("the device ID is a UUID, saved and reused", () => {
  const { storage, values } = storageWith();
  const id = getDeviceId(storage);
  assert.match(id, uuidPattern);
  assert.equal(values.get("majlis:device"), id);
  assert.equal(getDeviceId(storage), id);
  const existing = "0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(getDeviceId(storageWith({ "majlis:device": existing }).storage), existing);
  const replaced = storageWith({ "majlis:device": "not-a-uuid" });
  const fresh = getDeviceId(replaced.storage);
  assert.match(fresh, uuidPattern);
  assert.equal(replaced.values.get("majlis:device"), fresh);
});

test("the device ID stays stable in memory when storage is missing or throws", () => {
  assert.equal(getDeviceId(throwingStorage), getDeviceId(throwingStorage));
  assert.match(getDeviceId(throwingStorage), uuidPattern);
  assert.equal(getDeviceId(null), getDeviceId(null));
});

test("a draft is saved per event and cleared", () => {
  const { storage, values } = storageWith();
  saveDraft(storage, "e1", draft);
  assert.deepEqual(JSON.parse(values.get("majlis:draft:e1") ?? "null"), draft);
  assert.deepEqual(loadDraft(storage, "e1"), draft);
  assert.equal(loadDraft(storage, "e2"), null);
  clearDraft(storage, "e1");
  assert.equal(values.has("majlis:draft:e1"), false);
  assert.equal(loadDraft(storage, "e1"), null);
});

test("corrupt or malformed saved drafts are ignored", () => {
  assert.equal(loadDraft(storageWith({ "majlis:draft:e1": "{bad json" }).storage, "e1"), null);
  assert.equal(
    loadDraft(storageWith({ "majlis:draft:e1": JSON.stringify({ body: 42 }) }).storage, "e1"),
    null,
  );
});

test("drafts fall back to memory when storage throws, is full or is missing", () => {
  saveDraft(throwingStorage, "throwing-event", draft);
  assert.deepEqual(loadDraft(throwingStorage, "throwing-event"), draft);
  clearDraft(throwingStorage, "throwing-event");
  assert.equal(loadDraft(throwingStorage, "throwing-event"), null);

  const full = fullStorage();
  saveDraft(full.storage, "full-event", draft);
  assert.deepEqual(loadDraft(full.storage, "full-event"), draft);

  saveDraft(null, "no-storage-event", draft);
  assert.deepEqual(loadDraft(null, "no-storage-event"), draft);
  clearDraft(null, "no-storage-event");
  assert.equal(loadDraft(null, "no-storage-event"), null);
});

test("a cleared draft stays cleared when storage refuses to remove it", () => {
  const { storage } = storageWith();
  saveDraft(storage, "event-r", draft);
  const stuck = {
    ...storage,
    removeItem() {
      throw new Error("SecurityError");
    },
  } satisfies Storage;
  clearDraft(stuck, "event-r");
  assert.equal(loadDraft(stuck, "event-r"), null);
  assert.equal(loadDraft(storage, "event-r"), null);
  const next = { ...draft, body: "A newer question" };
  saveDraft(stuck, "event-r", next);
  assert.deepEqual(loadDraft(stuck, "event-r"), next);
});

test("the lecture the server reported closed is remembered per event", () => {
  const { storage, values } = storageWith();
  assert.equal(loadClosedLecture(storage, "event-c"), null);
  saveClosedLecture(storage, "event-c", "s1");
  assert.equal(loadClosedLecture(storage, "event-c"), "s1");
  assert.equal(loadClosedLecture(storage, "event-d"), null);
  saveClosedLecture(storage, "event-c", null);
  assert.equal(loadClosedLecture(storage, "event-c"), null);
  assert.equal(values.size, 0);
  // Storage that is missing or refuses is ignored.
  saveClosedLecture(null, "event-c", "s1");
  assert.equal(loadClosedLecture(null, "event-c"), null);
  const refusing = {
    ...storage,
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  } satisfies Storage;
  saveClosedLecture(refusing, "event-c", "s1");
  assert.equal(loadClosedLecture(refusing, "event-c"), null);
});
