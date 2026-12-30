import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthRetryableFetchError } from "@supabase/supabase-js";

const eventId = "a3000000-0000-4000-8000-000000000001";
const secret = "A private question nobody should find in a log";

test("the download address answers failures with a status and nothing else", async (t) => {
  let authError: unknown = null;
  let exported: { data: unknown; error: unknown } = { data: null, error: null };
  t.mock.module("server-only", { exports: {} });
  t.mock.module("../../src/lib/supabase/server.ts", {
    exports: {
      createServerSupabaseClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: authError ? null : { id: "staff" } },
            error: authError,
          }),
        },
        rpc: async () => exported,
      }),
    },
  });
  const log = t.mock.method(console, "error", () => {});
  const { POST } = await import(
    "../../src/app/staff/events/[eventId]/questions/route"
  );
  const download = () =>
    POST(new Request("http://127.0.0.1:3000/", { method: "POST" }), {
      params: Promise.resolve({ eventId }),
    });
  async function expectEmpty(response: Response, status: number) {
    assert.equal(response.status, status);
    assert.equal(await response.text(), "");
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  }

  await t.test("503 when the sign-in service can't be reached", async () => {
    authError = new AuthRetryableFetchError("Internal provider details", 503);
    await expectEmpty(await download(), 503);
    authError = null;
  });

  await t.test("500 when the database fails, logging only its code", async () => {
    log.mock.resetCalls();
    exported = {
      data: null,
      error: { name: "PostgrestError", code: "57014", message: secret },
    };
    await expectEmpty(await download(), 500);
    assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
      ["Question export failed", "PostgrestError", "57014"],
    ]);
  });

  await t.test("500 when the answer has an unexpected shape, without logging it", async () => {
    log.mock.resetCalls();
    exported = {
      data: {
        event_slug: "kbc-2026",
        questions: [
          {
            lecture: "Lecture 1",
            created_at: "2026-12-26T10:00:00+00:00",
            body: secret,
            status: "archived",
          },
        ],
      },
      error: null,
    };
    await expectEmpty(await download(), 500);
    assert.equal(log.mock.callCount(), 1);
    assert.ok(!JSON.stringify(log.mock.calls[0].arguments).includes(secret));
  });
});
