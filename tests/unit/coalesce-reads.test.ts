import assert from "node:assert/strict";
import { test } from "node:test";
import { coalesceReads } from "../../src/lib/moderation/coalesce-reads";

// A read the test finishes by hand, so it controls the order of events.
function controlledReads() {
  const pending: ((ok: boolean) => void)[] = [];
  const read = () =>
    new Promise<boolean>((resolve) => {
      pending.push(resolve);
    });
  return { read, pending };
}

const settled = async (promise: Promise<unknown>) => {
  let done = false;
  void promise.then(() => (done = true));
  await new Promise((resolve) => setImmediate(resolve));
  return done;
};

test("requests made during a read share the next read", async () => {
  const { read, pending } = controlledReads();
  const reload = coalesceReads(read);
  const first = reload();
  const second = reload();
  const third = reload();
  assert.equal(pending.length, 1);
  pending[0](true);
  assert.equal(await first, true);
  assert.equal(await settled(second), false);
  assert.equal(pending.length, 2);
  pending[1](true);
  assert.deepEqual(await Promise.all([second, third]), [true, true]);
  assert.equal(pending.length, 2);
});

test("a caller waits only for the read that starts after it", async () => {
  // Signals keep arriving while each read runs, as during a busy lecture.
  const { read, pending } = controlledReads();
  const reload = coalesceReads(read);
  void reload();
  const action = reload();
  pending[0](true);
  await settled(action);
  void reload(); // a new signal during the read the action waits for
  pending[1](true);
  assert.equal(await action, true);
  assert.equal(pending.length, 3); // the signal's read still runs
  pending[2](true);
});

test("a caller learns whether its read succeeded", async () => {
  const { read, pending } = controlledReads();
  const reload = coalesceReads(read);
  const failed = reload();
  pending[0](false);
  assert.equal(await failed, false);
  const ok = reload();
  pending[1](true);
  assert.equal(await ok, true);
});

test("a read that throws counts as failed and later reads still run", async () => {
  let calls = 0;
  const reload = coalesceReads(async () => {
    calls += 1;
    if (calls === 1) throw new Error("network");
    return true;
  });
  assert.equal(await reload(), false);
  assert.equal(await reload(), true);
});
