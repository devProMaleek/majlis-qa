// k6 load test for what the attendee side of a lecture asks of the database: a
// full hall opening the event page, the shared lecture check behind it, then a
// burst of questions as question time opens, some of them retried.
//
// Phones ask Vercel, not the database, which lecture is open, and Vercel keeps
// each answer (src/app/api/lecture). So this sends the database what Vercel
// would, not one check per phone. It doesn't test Vercel.
//
// Run it through scripts/load/run-attendee-load.mjs, which passes these
// variables and refuses production. See docs/kbc/load-test.md.
//
//   SUPABASE_URL, SUPABASE_KEY   staging Data API and its publishable key
//   SESSION_ID                   an open lecture of a published event
//   ORG_SLUG, EVENT_SLUG         that event's address
//   PAGE_URL, BYPASS_TOKEN       optional: the event page and the Vercel
//                                bypass token for a protected preview
//   SCALE                        volume multiplier (1 = KBC size; 0.01 smoke)
//   RAMP_SECONDS, POLL_MINUTES   timings (defaults 120 and 10): how long the
//                                hall takes to fill, and how long it stays
import { check, sleep } from "k6";
import exec from "k6/execution";
import http from "k6/http";
import { Counter } from "k6/metrics";

const env = (name, fallback) => {
  const value = __ENV[name];
  if (value === undefined || value === "") {
    if (fallback === undefined) throw new Error(`${name} is not set`);
    return fallback;
  }
  return value;
};

const SUPABASE_URL = env("SUPABASE_URL").replace(/\/+$/, "");
const SUPABASE_KEY = env("SUPABASE_KEY");
const SESSION_ID = env("SESSION_ID");
const ORG_SLUG = env("ORG_SLUG");
const EVENT_SLUG = env("EVENT_SLUG");
const PAGE_URL = env("PAGE_URL", "");
const BYPASS_TOKEN = env("BYPASS_TOKEN", "");
const SCALE = Number(env("SCALE", "1"));
const RAMP_SECONDS = Number(env("RAMP_SECONDS", "120"));
const POLL_MINUTES = Number(env("POLL_MINUTES", "10"));

// Seconds between the shared look-ups. Vercel asks about once every 10 seconds
// for each of its regions the phones reach; this is as if they reached five.
const SHARED_CHECK_SECONDS = 2;

const ATTENDEES = Math.max(1, Math.round(1100 * SCALE));
const QUESTIONS = Math.max(1, Math.round(500 * SCALE));
// One in ten questions is sent twice, as if its confirmation had been lost.
const RETRY_EVERY = 10;

// Questions the database accepted the first time they were sent. The stored
// row count must equal this: pass it to load:latency as --expect.
const questionsAccepted = new Counter("questions_accepted");
const retriesSent = new Counter("retries_sent");

export const options = {
  scenarios: {
    // The hall: attendees arrive over the ramp and each opens the page once.
    // Vercel may not have the event saved, so every page costs one look-up.
    page: {
      executor: "constant-arrival-rate",
      exec: "arrive",
      rate: ATTENDEES,
      timeUnit: `${RAMP_SECONDS}s`,
      duration: `${RAMP_SECONDS}s`,
      preAllocatedVUs: Math.max(2, Math.ceil(ATTENDEES / 10)),
      maxVUs: Math.max(10, ATTENDEES),
    },
    // The shared lecture check, from the first arrival to the end.
    shared: {
      executor: "constant-arrival-rate",
      exec: "sharedCheck",
      rate: 1,
      timeUnit: `${SHARED_CHECK_SECONDS}s`,
      duration: `${RAMP_SECONDS + POLL_MINUTES * 60}s`,
      preAllocatedVUs: 2,
      maxVUs: 50,
    },
    // Question time opens once the hall is full: the questions arrive
    // spread over one minute, each from a new device. Every tenth is retried
    // with the same IDs and text (the "retry" part of the test).
    burst: {
      executor: "constant-arrival-rate",
      exec: "submit",
      startTime: `${RAMP_SECONDS}s`,
      rate: QUESTIONS,
      timeUnit: "1m",
      duration: "1m",
      preAllocatedVUs: Math.max(2, Math.ceil(QUESTIONS / 10)),
      maxVUs: Math.max(10, QUESTIONS),
    },
  },
  // Each kind of request is also judged on its own, so one kind can't hide
  // another's failures.
  thresholds: {
    // k6 skips a scheduled request when no VU is free, and nothing else
    // would notice: the stored count still matches what was accepted.
    dropped_iterations: ["count==0"],
    checks: ["rate>0.99"],
    "checks{check:lecture-found}": ["rate>0.99"],
    "checks{check:accepted}": ["rate>0.99"],
    http_req_failed: ["rate<0.01"],
    "http_req_failed{name:submit_question}": ["rate<0.01"],
    "http_req_failed{name:attendee_event_state}": ["rate<0.01"],
    "http_req_duration{name:attendee_event_state}": ["p(95)<2000"],
    ...(PAGE_URL && {
      "checks{check:page-opens}": ["rate>0.99"],
      "http_req_failed{name:event-page}": ["rate<0.01"],
      "http_req_duration{name:event-page}": ["p(95)<2000"],
    }),
  },
};

const apiHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

function rpc(name, body) {
  return http.post(`${SUPABASE_URL}/rest/v1/rpc/${name}`, JSON.stringify(body), {
    headers: apiHeaders,
    tags: { name },
  });
}

function json(response) {
  try {
    return response.json();
  } catch {
    return null;
  }
}

export function sharedCheck() {
  const state = rpc("attendee_event_state", {
    organisation_slug: ORG_SLUG,
    event_slug: EVENT_SLUG,
  });
  check(state, {
    "lecture-found": (r) => json(r)?.session?.id === SESSION_ID,
  });
}

export function arrive() {
  if (PAGE_URL) {
    const page = http.get(PAGE_URL, {
      headers: BYPASS_TOKEN ? { "x-vercel-protection-bypass": BYPASS_TOKEN } : {},
      redirects: 0,
      tags: { name: "event-page" },
    });
    check(page, { "page-opens": (r) => r.status === 200 });
  }
  sharedCheck();
}

export function submit() {
  const request = {
    target_session_id: SESSION_ID,
    client_submission_id: crypto.randomUUID(),
    client_device_id: crypto.randomUUID(),
    // The send time, so load:latency can time each question to the moderator screen.
    question_body: `[load ${Date.now()}] Load test question`,
  };
  const first = rpc("submit_question", request);
  const accepted = json(first)?.result === "accepted";
  check(first, { accepted: () => accepted });
  if (accepted) questionsAccepted.add(1);

  if (exec.scenario.iterationInTest % RETRY_EVERY === 0) {
    sleep(1);
    const again = rpc("submit_question", request);
    retriesSent.add(1);
    // A retry must also be reported as sent, and must not store a second
    // question; load:latency checks the stored count.
    check(again, { accepted: (r) => json(r)?.result === "accepted" });
  }
}
