import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchEventState,
  resolveShortCode,
  submitQuestion,
} from "../../src/lib/attendee/api";
import type { Database } from "../../src/lib/supabase/database.types";

type RpcReply = { data: unknown; error: unknown };
type Call = { fn: string; args: Record<string, unknown> };

// Mimics the part of the Supabase client the attendee API uses: rpc() returns
// a thenable request that can take an abort signal.
function fakeClient(reply: () => Promise<RpcReply>) {
  const calls: Call[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      let signal: AbortSignal | undefined;
      const request = {
        abortSignal(value: AbortSignal) {
          signal = value;
          return request;
        },
        then<T>(onFulfilled: (value: RpcReply) => T, onRejected?: (reason: unknown) => T) {
          const aborted = new Promise<never>((_, reject) => {
            signal?.addEventListener("abort", () => reject(new Error("aborted")));
          });
          return Promise.race([reply(), aborted]).then(onFulfilled, onRejected);
        },
      };
      return request;
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, calls };
}

const reply = (data: unknown, error: unknown = null) => () =>
  Promise.resolve({ data, error });

const input = {
  sessionId: "a4000000-0000-4000-8000-000000000001",
  submissionId: "0f8fad5b-d9cb-469f-a165-70867728950e",
  deviceId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  body: "  What is tawakkul?\u0000  ",
};

test("submitQuestion sends the normalised body and maps each database answer", async () => {
  const { client, calls } = fakeClient(reply({ result: "accepted" }));
  assert.deepEqual(await submitQuestion(client, input), { result: "accepted" });
  assert.deepEqual(calls, [
    {
      fn: "submit_question",
      args: {
        target_session_id: input.sessionId,
        client_submission_id: input.submissionId,
        client_device_id: input.deviceId,
        question_body: "What is tawakkul?",
      },
    },
  ]);
  for (const [data, outcome] of [
    [{ result: "session_closed" }, { result: "session_closed" }],
    [{ result: "invalid" }, { result: "invalid" }],
    [
      { result: "rate_limited", retry_after_seconds: 125 },
      { result: "rate_limited", retryAfterSeconds: 125 },
    ],
  ] as const)
    assert.deepEqual(await submitQuestion(fakeClient(reply(data)).client, input), outcome);
});

test("submitQuestion never reports a failed or unreadable reply as accepted", async () => {
  const failures = [
    reply(null, { code: "PGRST000", message: "Service unavailable" }),
    reply({ result: "accepted" }, { code: "57014", message: "canceling statement" }),
    reply({ result: "maybe" }),
    reply({ result: "rate_limited" }),
    reply(null),
    reply("accepted"),
    () => Promise.reject(new TypeError("Failed to fetch")),
  ];
  for (const failure of failures)
    assert.deepEqual(await submitQuestion(fakeClient(failure).client, input), {
      result: "network_error",
    });
});

test("submitQuestion gives up on a request that never answers", async () => {
  const { client } = fakeClient(() => new Promise(() => {}));
  assert.deepEqual(await submitQuestion(client, input, { timeoutMs: 20 }), {
    result: "network_error",
  });
});

test("fetchEventState maps the event and its open lecture", async () => {
  const event = { id: "a3000000-0000-4000-8000-000000000001", name: "KBC 2026", description: "" };
  const { client, calls } = fakeClient(
    reply({
      event,
      session: { id: input.sessionId, title: "Understanding Our Deen", lecturer_name: null },
    }),
  );
  assert.deepEqual(await fetchEventState(client, "dcl", "kbc-2026"), {
    event,
    session: { id: input.sessionId, title: "Understanding Our Deen", lecturerName: null },
  });
  assert.deepEqual(calls, [
    { fn: "attendee_event_state", args: { organisation_slug: "dcl", event_slug: "kbc-2026" } },
  ]);
  assert.deepEqual(await fetchEventState(fakeClient(reply({ event, session: null })).client, "dcl", "kbc-2026"), {
    event,
    session: null,
  });
});

test("fetchEventState answers null only for an unknown or unpublished event", async () => {
  assert.equal(await fetchEventState(fakeClient(reply(null)).client, "dcl", "missing"), null);
  for (const failure of [
    reply(null, { code: "PGRST000", message: "Service unavailable" }),
    reply({ event: { id: "not-a-uuid" }, session: null }),
    () => Promise.reject(new TypeError("Failed to fetch")),
  ])
    await assert.rejects(fetchEventState(fakeClient(failure).client, "dcl", "kbc-2026"));
  await assert.rejects(
    fetchEventState(fakeClient(() => new Promise(() => {})).client, "dcl", "kbc-2026", {
      timeoutMs: 20,
    }),
  );
});

test("resolveShortCode maps a short code to its event address", async () => {
  const { client, calls } = fakeClient(
    reply({ organisation_slug: "dcl", event_slug: "moderator-practice" }),
  );
  assert.deepEqual(await resolveShortCode(client, "practice"), {
    organisationSlug: "dcl",
    eventSlug: "moderator-practice",
  });
  assert.deepEqual(calls, [{ fn: "resolve_short_code", args: { code: "practice" } }]);
  assert.equal(await resolveShortCode(fakeClient(reply(null)).client, "missing"), null);
  for (const failure of [
    reply(null, { code: "PGRST000", message: "Service unavailable" }),
    reply({ organisation_slug: "dcl" }),
    () => Promise.reject(new TypeError("Failed to fetch")),
  ])
    await assert.rejects(resolveShortCode(fakeClient(failure).client, "practice"));
});
