// Measures how long new questions take to reach moderators during the k6
// burst, and afterwards checks the stored questions against what k6
// confirmed. See docs/kbc/load-test.md.
//
// 1. Before k6:  npm run load:latency -- --session <id>
//                  [--connections 5] [--idle 20] [--max-minutes 20]
//    Signs in as the review moderator on staging (or the local stack), once
//    per connection, to stand for several moderators. Each connection does
//    what the moderator screen does: it joins the lecture's private signal
//    topic, reloads the list 250 ms after a signal (one read at a time) and
//    every 30 seconds, and so notes when each question first appears in its
//    list. Start k6 once it prints "Listening". It stops when no signal has
//    arrived for --idle seconds, and fails if 95% of questions don't appear
//    within 2,000 ms of being sent, if a question never appeared, or if
//    Docker's clock runs ahead of the database's. It first checks this
//    computer's clock against a time server, as the attendee wrapper does.
//
// 2. After k6:   npm run load:latency -- --session <id> --check
//                  --expect <questions_accepted from k6's summary> [--cleanup]
//    Fails if the stored count differs from what k6 confirmed or a
//    submission ID is stored twice. --cleanup then deletes the load-test
//    questions, which the next run needs.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { parseArgs } from "node:util";
import { coalesceReads } from "../../src/lib/moderation/coalesce-reads";
import { reportTimeServerClock } from "./run-attendee-load.mjs";
import {
  reviewAccounts,
  reviewPassword,
  testBackendConfig,
} from "../seed-local-backend";

const LOAD_PREFIX = "[load ";
const P95_LIMIT_MS = 2_000;
// k6's send time may come before the stored time, never after; allow for
// the database's and this computer's clocks differing slightly.
const CLOCK_TOLERANCE_MS = 250;
// As in src/lib/moderation/use-moderation-queue.ts; keep them in step.
const SIGNAL_RELOAD_DELAY_MS = 250;
const SAFETY_RELOAD_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;
const QUESTION_LIMIT = 1_000;

/** Nearest-rank percentile of sorted values; Infinity counts as slowest. */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

/** The send time k6 wrote into a load-test question, or null. */
function sentAt(body: string): number | null {
  const match = /^\[load (\d{13})\] /.exec(body);
  return match ? Number(match[1]) : null;
}

type LoadRow = {
  id: string;
  submission_id: string;
  body: string;
  created_at: Date;
};

async function loadRows(db: Client, sessionId: string): Promise<LoadRow[]> {
  return (
    await db.query(
      "select id, submission_id, body, created_at from public.questions where session_id = $1 and starts_with(body, $2)",
      [sessionId, LOAD_PREFIX],
    )
  ).rows as LoadRow[];
}

type Listener = {
  client: SupabaseClient;
  /** When each question's signal arrived. */
  signalled: Map<string, number>;
  /** When each question first appeared in a list read. */
  seen: Map<string, number>;
  failedReads: number;
  probed: boolean;
  stop: () => void;
};

async function listen(
  config: ReturnType<typeof testBackendConfig>,
  sessionId: string,
  onSignal: () => void,
): Promise<Listener> {
  const client = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await client.auth.signInWithPassword({
    email: reviewAccounts.moderator,
    password: reviewPassword(),
  });
  if (login.error) throw new Error("The review moderator couldn't sign in.");
  // As the moderator screen does: the socket must hold the session's token
  // before joining a private topic.
  await client.realtime.setAuth();
  const listener: Listener = {
    client,
    signalled: new Map(),
    seen: new Map(),
    failedReads: 0,
    probed: false,
    stop: () => {},
  };
  // The moderator screen's list read, newest first.
  const reload = coalesceReads(async () => {
    const { data, error } = await client
      .from("questions")
      .select("id, body, status, revision, created_at, updated_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(QUESTION_LIMIT)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
    if (error || !data) {
      listener.failedReads++;
      return false;
    }
    const now = Date.now();
    for (const row of data) if (!listener.seen.has(row.id)) listener.seen.set(row.id, now);
    return true;
  });
  // A burst of signals becomes one reload, as on the screen.
  let signalTimer: ReturnType<typeof setTimeout> | undefined;
  const safetyReload = setInterval(() => void reload(), SAFETY_RELOAD_MS);
  listener.stop = () => {
    clearTimeout(signalTimer);
    clearInterval(safetyReload);
  };
  // measure() stops a listener only once it has one, so a failed join
  // cleans up here; otherwise the 30-second reloads would keep running.
  try {
    await reload();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Joining the lecture's signals timed out.")),
        15_000,
      );
      client
        .channel(`questions:${sessionId}`, { config: { private: true } })
        .on("broadcast", { event: "changed" }, (message) => {
          const id = (message.payload as { question_id?: string }).question_id;
          if (id && !listener.signalled.has(id)) listener.signalled.set(id, Date.now());
          onSignal();
          signalTimer ??= setTimeout(() => {
            signalTimer = undefined;
            void reload();
          }, SIGNAL_RELOAD_DELAY_MS);
        })
        .on("broadcast", { event: "probe" }, () => {
          listener.probed = true;
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            clearTimeout(timer);
            resolve();
          } else if (status !== "CLOSED") {
            clearTimeout(timer);
            reject(
              new Error(
                `Joining the lecture's signals failed (${status}). Is the review moderator assigned to it?`,
              ),
            );
          }
        });
    });
  } catch (error) {
    listener.stop();
    await client.realtime.disconnect();
    throw error;
  }
  return listener;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Listens through the burst; returns whether questions appeared in time. */
async function measure(
  config: ReturnType<typeof testBackendConfig>,
  db: Client,
  sessionId: string,
  options: { connections: number; idleMs: number; maxMs: number },
): Promise<boolean> {
  const stale = (await loadRows(db, sessionId)).length;
  if (stale > 0)
    throw new Error(
      `${stale} load-test questions from an earlier run are still stored. Run with --check --expect ${stale} --cleanup first.`,
    );
  const listeners: Listener[] = [];
  try {
    let lastSignal = 0;
    for (let i = 0; i < options.connections; i++)
      listeners.push(
        await listen(config, sessionId, () => {
          lastSignal = Date.now();
        }),
      );
    // Realtime streams database broadcasts only once the first private join
    // has finished, so wait until a probe reaches every connection.
    const probeDeadline = Date.now() + 15_000;
    while (listeners.some((listener) => !listener.probed)) {
      if (Date.now() > probeDeadline)
        throw new Error("Signals did not start arriving within 15 seconds.");
      await db.query("select realtime.send('{}'::jsonb, 'probe', $1, true)", [
        `questions:${sessionId}`,
      ]);
      await sleep(300);
    }
    console.log(
      `Listening on ${config.target} with ${options.connections} moderator connections. Start k6 now.`,
    );

    const begun = Date.now();
    let interrupted = false;
    process.once("SIGINT", () => {
      interrupted = true;
    });
    while (!interrupted) {
      await sleep(1_000);
      if (lastSignal && Date.now() - lastSignal > options.idleMs) break;
      if (Date.now() - begun > options.maxMs) {
        console.log("Stopped after --max-minutes.");
        break;
      }
    }

    const rows = await loadRows(db, sessionId);
    const visible: number[] = [];
    const signals: number[] = [];
    const storedToVisible: number[] = [];
    let neverSeen = 0;
    let neverSignalled = 0;
    let aheadBy = 0;
    for (const row of rows) {
      const sent = sentAt(row.body);
      if (sent !== null)
        aheadBy = Math.max(aheadBy, sent - row.created_at.getTime());
      for (const listener of listeners) {
        const seen = listener.seen.get(row.id);
        const signalled = listener.signalled.get(row.id);
        if (sent === null || seen === undefined) {
          neverSeen++;
          visible.push(Infinity);
        } else {
          visible.push(seen - sent);
          storedToVisible.push(seen - row.created_at.getTime());
        }
        if (sent === null || signalled === undefined) {
          neverSignalled++;
          signals.push(Infinity);
        } else signals.push(signalled - sent);
      }
    }
    for (const list of [visible, signals, storedToVisible]) list.sort((a, b) => a - b);
    const summary = (list: number[]) =>
      `p50 ${percentile(list, 50)} ms, p95 ${percentile(list, 95)} ms, max ${list.at(-1)} ms`;
    const p95 = percentile(visible, 95);
    const failedReads = listeners.reduce((sum, listener) => sum + listener.failedReads, 0);
    console.log(`Load-test questions stored so far: ${rows.length}`);
    console.log(
      `In a moderator's list: ${visible.length - neverSeen} of ${visible.length} (${neverSeen} never appeared)`,
    );
    console.log(`Sent to in the list: ${summary(visible)}`);
    console.log(`Sent to live signal: ${summary(signals)} (${neverSignalled} never signalled)`);
    console.log(`Stored to in the list (database clock): ${summary(storedToVisible)}`);
    if (failedReads > 0) console.log(`List reads that failed: ${failedReads}`);
    let passed = true;
    if (rows.length === 0) {
      console.error("FAIL: no load-test questions were stored.");
      passed = false;
    }
    if (!(p95 <= P95_LIMIT_MS)) {
      console.error(`FAIL: 95% of questions took more than ${P95_LIMIT_MS} ms to appear.`);
      passed = false;
    }
    if (neverSeen > 0) {
      console.error("FAIL: some questions never appeared in a moderator's list.");
      passed = false;
    }
    if (aheadBy > CLOCK_TOLERANCE_MS) {
      console.error(
        `FAIL: a send time is ${aheadBy} ms after its stored time, so Docker's clock runs ahead and the times above look faster than they are. Restart Docker (for Colima: colima restart) and run again.`,
      );
      passed = false;
    }
    console.log(
      `When k6 finishes, run: npm run load:latency -- --session ${sessionId} --check --expect <questions_accepted> --cleanup`,
    );
    return passed;
  } finally {
    for (const listener of listeners) listener.stop();
    await Promise.all(listeners.map(({ client }) => client.realtime.disconnect()));
  }
}

/** Compares stored questions with k6's confirmations; returns whether they match. */
async function check(
  db: Client,
  sessionId: string,
  expected: number,
  cleanup: boolean,
): Promise<boolean> {
  const rows = await loadRows(db, sessionId);
  const duplicates = rows.length - new Set(rows.map((row) => row.submission_id)).size;
  console.log(`Load-test questions stored: ${rows.length} (k6 confirmed ${expected})`);
  let passed = true;
  if (rows.length !== expected) {
    console.error("FAIL: the stored count differs from what k6 confirmed.");
    passed = false;
  }
  if (duplicates > 0) {
    console.error(`FAIL: ${duplicates} submission IDs are stored more than once.`);
    passed = false;
  }
  if (cleanup) {
    const deleted = await db.query(
      "delete from public.questions where session_id = $1 and starts_with(body, $2)",
      [sessionId, LOAD_PREFIX],
    );
    console.log(`Deleted ${deleted.rowCount} load-test questions.`);
  }
  return passed;
}

async function main() {
  const { values } = parseArgs({
    options: {
      session: { type: "string" },
      check: { type: "boolean", default: false },
      expect: { type: "string" },
      cleanup: { type: "boolean", default: false },
      connections: { type: "string", default: "5" },
      idle: { type: "string", default: "20" },
      "max-minutes": { type: "string", default: "20" },
    },
  });
  const sessionId = values.session;
  if (!sessionId) throw new Error("Pass --session <lecture id>.");
  const expected = Number(values.expect);
  if (values.check && (values.expect === undefined || !Number.isInteger(expected)))
    throw new Error("Pass --expect <questions_accepted from k6's summary> with --check.");
  // The times to the moderator screen compare this computer's clock with the
  // one k6 stamps questions with, which the attendee wrapper checks likewise.
  if (!values.check) await reportTimeServerClock();

  // Only the local stack or staging: testBackendConfig refuses production.
  const config = testBackendConfig();
  const db = new Client(config.database);
  await db.connect();
  let passed: boolean;
  try {
    passed = values.check
      ? await check(db, sessionId, expected, values.cleanup)
      : await measure(config, db, sessionId, {
          connections: Number(values.connections),
          idleMs: Number(values.idle) * 1_000,
          maxMs: Number(values["max-minutes"]) * 60_000,
        });
  } finally {
    await db.end();
  }
  console.log(passed ? "PASS" : "FAIL");
  if (!passed) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("moderator-latency.ts"))
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
