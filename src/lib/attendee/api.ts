import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { normaliseQuestionBody } from "@/lib/questions/rules";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;
type RequestOptions = { timeoutMs?: number };

// Phones on a crowded network can wait forever for a reply; give up after this
// and let the attendee retry.
const DEFAULT_TIMEOUT_MS = 20_000;

export type EventState = {
  event: { id: string; name: string; description: string };
  session: { id: string; title: string; lecturerName: string | null } | null;
};

export type SubmitOutcome =
  | { result: "accepted" }
  | { result: "session_closed" }
  | { result: "rate_limited"; retryAfterSeconds: number }
  | { result: "invalid" }
  | { result: "network_error" };

const eventStateSchema = z.object({
  event: z.object({ id: z.uuid(), name: z.string(), description: z.string() }),
  session: z
    .object({ id: z.uuid(), title: z.string(), lecturer_name: z.string().nullable() })
    .nullable(),
});

// EventState as this site's own lecture check sends it.
const sharedEventStateSchema = z
  .object({
    event: z.object({ id: z.uuid(), name: z.string(), description: z.string() }),
    session: z
      .object({ id: z.uuid(), title: z.string(), lecturerName: z.string().nullable() })
      .nullable(),
  })
  .nullable();

// The database's own slug rules; anything else cannot name an event, so it is
// refused without a lookup (or a cache entry).
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isSlug = (value: string, maxLength: number) =>
  value.length <= maxLength && slugPattern.test(value);
export const isEventAddress = (organisationSlug: string, eventSlug: string) =>
  isSlug(organisationSlug, 80) && isSlug(eventSlug, 100);

const shortCodeTargetSchema = z.object({
  organisation_slug: z.string(),
  event_slug: z.string(),
});

const submitReplySchema = z.discriminatedUnion("result", [
  z.object({ result: z.literal("accepted") }),
  z.object({ result: z.literal("session_closed") }),
  z.object({ result: z.literal("invalid") }),
  z.object({
    result: z.literal("rate_limited"),
    retry_after_seconds: z.number().int().positive(),
  }),
]);

async function withTimeout<T>(
  timeoutMs: number,
  request: (signal: AbortSignal) => PromiseLike<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// The published event and its open lecture, straight from the database, or null
// when no published event has these slugs. Any failure throws, so a caller never mistakes a dropped
// connection for "not found" or "closed".
export async function fetchEventState(
  client: Client,
  organisationSlug: string,
  eventSlug: string,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions = {},
): Promise<EventState | null> {
  const { data, error } = await withTimeout(timeoutMs, (signal) =>
    client
      .rpc("attendee_event_state", {
        organisation_slug: organisationSlug,
        event_slug: eventSlug,
      })
      .abortSignal(signal),
  );
  if (error) throw new Error(`Event lookup failed (${error.code || "unknown"}).`);
  if (data === null) return null;
  const { event, session } = eventStateSchema.parse(data);
  return {
    event,
    session: session && {
      id: session.id,
      title: session.title,
      lecturerName: session.lecturer_name,
    },
  };
}

// The same answer from this site's shared check (src/app/api/lecture), which
// Vercel keeps for a few seconds so that a full hall doesn't reach the
// database. It can therefore be slightly out of date. Any failure throws.
export async function fetchSharedEventState(
  organisationSlug: string,
  eventSlug: string,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions = {},
): Promise<EventState | null> {
  return withTimeout(timeoutMs, async (signal) => {
    const response = await fetch(`/api/lecture/${organisationSlug}/${eventSlug}`, {
      signal,
    });
    if (!response.ok) throw new Error(`Lecture check failed (${response.status}).`);
    return sharedEventStateSchema.parse(await response.json());
  });
}

// The event a short typed address (such as "practice") points to, or null when
// no published event has that code. Any failure throws.
export async function resolveShortCode(
  client: Client,
  code: string,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions = {},
): Promise<{ organisationSlug: string; eventSlug: string } | null> {
  const { data, error } = await withTimeout(timeoutMs, (signal) =>
    client.rpc("resolve_short_code", { code }).abortSignal(signal),
  );
  if (error) throw new Error(`Short code lookup failed (${error.code || "unknown"}).`);
  if (data === null) return null;
  const target = shortCodeTargetSchema.parse(data);
  return { organisationSlug: target.organisation_slug, eventSlug: target.event_slug };
}

// Sends one question. Only a readable "accepted" reply from the database counts
// as sent; anything else that is not a known answer becomes network_error, so
// the device keeps the draft and can retry with the same submission ID.
export async function submitQuestion(
  client: Client,
  input: { sessionId: string; submissionId: string; deviceId: string; body: string },
  { timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions = {},
): Promise<SubmitOutcome> {
  try {
    const { data, error } = await withTimeout(timeoutMs, (signal) =>
      client
        .rpc("submit_question", {
          target_session_id: input.sessionId,
          client_submission_id: input.submissionId,
          client_device_id: input.deviceId,
          question_body: normaliseQuestionBody(input.body),
        })
        .abortSignal(signal),
    );
    if (error) return { result: "network_error" };
    const reply = submitReplySchema.safeParse(data);
    if (!reply.success) return { result: "network_error" };
    if (reply.data.result === "rate_limited")
      return { result: "rate_limited", retryAfterSeconds: reply.data.retry_after_seconds };
    return { result: reply.data.result };
  } catch {
    return { result: "network_error" };
  }
}
