import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { fetchSharedEventState } from "../../src/lib/attendee/api";
import { GET } from "../../src/app/api/lecture/[organisationSlug]/[eventSlug]/route";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54391";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_unit_test_key";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const event = {
  id: "a3000000-0000-4000-8000-000000000001",
  name: "KBC 2026",
  description: "",
};
const sessionId = "a4000000-0000-4000-8000-000000000001";
const stored = {
  event,
  session: { id: sessionId, title: "Understanding Our Deen", lecturer_name: "Ustadh A" },
};
const shared = {
  event,
  session: { id: sessionId, title: "Understanding Our Deen", lecturerName: "Ustadh A" },
};

// Stands in for the network and records the addresses asked for.
function answerWith(reply: () => Response | Promise<Response>) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input instanceof Request ? input.url : input));
    return reply();
  }) as typeof fetch;
  return asked;
}

const get = (organisationSlug = "dcl", eventSlug = "kbc-2026") =>
  GET(new Request("http://localhost/"), {
    params: Promise.resolve({ organisationSlug, eventSlug }),
  });

test("the shared check answers with the open lecture and lets Vercel keep it for 10 seconds", async () => {
  answerWith(() => Response.json(stored));
  const response = await get();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), shared);
  assert.equal(
    response.headers.get("Vercel-CDN-Cache-Control"),
    "public, s-maxage=10, stale-while-revalidate=20, stale-if-error=300",
  );
  // Phones themselves always ask again.
  assert.equal(
    response.headers.get("Cache-Control"),
    "public, max-age=0, must-revalidate",
  );
  assert.equal(response.headers.get("Set-Cookie"), null);
});

test("the shared check answers null for an unknown event", async () => {
  answerWith(() => Response.json(null));
  const response = await get("dcl", "missing");
  assert.equal(response.status, 200);
  assert.equal(await response.json(), null);
});

test("the shared check never lets a failed look-up be kept", async () => {
  answerWith(() => Response.json({ code: "PGRST000", message: "down" }, { status: 500 }));
  const response = await get("dcl", "failing");
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Vercel-CDN-Cache-Control"), null);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("the shared check refuses an impossible address without asking the database", async () => {
  const asked = answerWith(() => Response.json(stored));
  for (const [organisation, name] of [
    ["DCL", "kbc-2026"],
    ["dcl", "kbc_2026"],
    ["dcl", "a".repeat(101)],
  ])
    assert.equal((await get(organisation, name)).status, 404);
  assert.deepEqual(asked, []);
});

test("shared checks that arrive together ask the database once", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const asked = answerWith(async () => {
    await held;
    return Response.json(stored);
  });
  const waiting = [get(), get(), get()];
  const other = get("dcl", "another-event");
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  for (const response of await Promise.all(waiting))
    assert.deepEqual(await response.json(), shared);
  await other;
  assert.equal(asked.length, 2);
  // Nothing is remembered once they have been answered.
  await get();
  assert.equal(asked.length, 3);
});

test("fetchSharedEventState asks this site, not the database", async () => {
  const asked = answerWith(() => Response.json(shared));
  assert.deepEqual(await fetchSharedEventState("dcl", "kbc-2026"), shared);
  assert.deepEqual(asked, ["/api/lecture/dcl/kbc-2026"]);
  answerWith(() => Response.json(null));
  assert.equal(await fetchSharedEventState("dcl", "missing"), null);
});

test("fetchSharedEventState throws on anything it cannot read", async () => {
  for (const reply of [
    () => new Response("", { status: 500 }),
    () => new Response("", { status: 404 }),
    () => new Response("<html>paused</html>", { status: 200 }),
    () => Response.json({ event, session: { id: "not-a-uuid" } }),
    () => Promise.reject(new TypeError("Failed to fetch")),
  ]) {
    answerWith(reply);
    await assert.rejects(fetchSharedEventState("dcl", "kbc-2026"));
  }
  globalThis.fetch = ((_: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as typeof fetch;
  await assert.rejects(fetchSharedEventState("dcl", "kbc-2026", { timeoutMs: 20 }));
});
