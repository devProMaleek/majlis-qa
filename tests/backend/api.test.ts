import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import {
  demo,
  reviewAccounts,
  reviewPassword,
  seedTestBackend,
  testBackendConfig,
} from "../../scripts/seed-local-backend";
import type { Database } from "../../src/lib/supabase/database.types";

const config = testBackendConfig();
const client = () =>
  createClient<Database>(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const signedIn: Record<string, SupabaseClient<Database>> = {};
let userIds: Record<string, string>;

before(async () => {
  userIds = await seedTestBackend();
  for (const [name, email] of Object.entries(reviewAccounts)) {
    const supabase = client();
    const result = await supabase.auth.signInWithPassword({
      email,
      password: reviewPassword(),
    });
    assert.ifError(result.error);
    signedIn[name] = supabase;
  }
});

test("Data API denies anonymous reads of all private tables", async () => {
  const anon = client();
  for (const table of [
    "questions",
    "organisation_memberships",
    "moderator_assignments",
    "question_activity",
    "session_activity",
    "question_exports",
  ] as const) {
    const result = await anon.from(table).select("*");
    assert.equal(result.error?.code, "42501");
    assert.equal(result.data, null);
  }
});
test("Data API exposes published metadata but no draft event", async () => {
  const result = await client()
    .from("events")
    .select("id")
    .in("id", [demo.eventA, demo.eventB]);
  assert.ifError(result.error);
  assert.deepEqual(result.data, [{ id: demo.eventA }]);
});
test("real Auth JWTs enforce organisation and assignment isolation", async () => {
  for (const [name, expected] of Object.entries({
    admin: ["Local private question A", "Local private question A2"],
    moderator: ["Local private question A"],
    otherAdmin: ["Local private question B"],
    outsider: [],
    unassigned: [],
  })) {
    const result = await signedIn[name]
      .from("questions")
      .select("body")
      .in("organisation_id", [demo.orgA, demo.orgB])
      // Only the seeded rows: questions sent from the attendee page while
      // testing locally land in the same sessions.
      .like("body", "Local private question %")
      .order("body");
    assert.ifError(result.error);
    assert.deepEqual(
      result.data?.map((row) => row.body),
      expected,
      name,
    );
  }
});
test("direct API calls cannot promote users, assign moderators or insert questions", async () => {
  const membership = await signedIn.moderator
    .from("organisation_memberships")
    .update({ role: "organisation_admin" })
    .eq("user_id", userIds.moderator);
  assert.equal(membership.error?.code, "42501");
  const assignment = await signedIn.moderator
    .from("moderator_assignments")
    .insert({
      organisation_id: demo.orgA,
      session_id: demo.sessionA2,
      user_id: userIds.moderator,
    });
  assert.equal(assignment.error?.code, "42501");
  const question = await client()
    .from("questions")
    .insert({
      organisation_id: demo.orgA,
      event_id: demo.eventA,
      session_id: demo.sessionA,
      submission_id: crypto.randomUUID(),
      body: "Bypass attempt",
    });
  assert.equal(question.error?.code, "42501");
});
test("user-editable Auth metadata cannot grant organisation access", async () => {
  const result = await signedIn.moderator.auth.updateUser({
    data: { role: "organisation_admin", organisation_id: demo.orgB },
  });
  assert.ifError(result.error);
  const questions = await signedIn.moderator
    .from("questions")
    .select("body")
    // Only the seeded rows, as above; a leaked organisation B row would
    // still match.
    .like("body", "Local private question %");
  assert.ifError(questions.error);
  assert.deepEqual(questions.data, [{ body: "Local private question A" }]);
});
test("membership revocation takes effect with the existing access token", async () => {
  const db = new Client(config.database);
  await db.connect();
  try {
    // Removing the membership also removes every lecture assignment it held,
    // so note them all and put each one back afterwards for the tests that
    // follow.
    const assigned = await db.query<{ session_id: string }>(
      "select session_id from public.moderator_assignments where organisation_id=$1 and user_id=$2",
      [demo.orgA, userIds.moderator],
    );
    try {
      await db.query(
        "delete from public.organisation_memberships where organisation_id=$1 and user_id=$2",
        [demo.orgA, userIds.moderator],
      );
      const result = await signedIn.moderator.from("questions").select("id");
      assert.ifError(result.error);
      assert.deepEqual(result.data, []);
    } finally {
      await db.query(
        "insert into public.organisation_memberships (organisation_id,user_id,role) values ($1,$2,'moderator') on conflict do nothing",
        [demo.orgA, userIds.moderator],
      );
      for (const { session_id } of assigned.rows)
        await db.query(
          "insert into public.moderator_assignments (organisation_id,session_id,user_id) values ($1,$2,$3) on conflict do nothing",
          [demo.orgA, session_id, userIds.moderator],
        );
    }
  } finally {
    await db.end();
  }
});
test("public RPC wrapper still rejects unassigned moderators and foreign admins", async () => {
  const unassigned = await signedIn.unassigned.rpc("set_session_status", {
    target_session_id: demo.sessionA,
    expected_revision: 0,
    desired_status: "closed",
  });
  assert.equal(unassigned.error?.code, "42501");
  const foreign = await signedIn.admin.rpc("set_session_status", {
    target_session_id: demo.sessionB,
    expected_revision: 0,
    desired_status: "open",
  });
  assert.equal(foreign.error?.code, "42501");
  // Other tests reopen session A, so read its current revision first.
  const current = await signedIn.admin
    .from("lecture_sessions")
    .select("revision")
    .eq("id", demo.sessionA)
    .single();
  assert.ifError(current.error);
  const admin = await signedIn.admin.rpc("set_session_status", {
    target_session_id: demo.sessionA,
    expected_revision: current.data.revision,
    desired_status: "open",
  });
  assert.ifError(admin.error);
});
test("the moderator review account can close and reopen its session", async () => {
  const before = await signedIn.moderator
    .from("lecture_sessions")
    .select("status, revision")
    .eq("id", demo.sessionA)
    .single();
  assert.ifError(before.error);
  assert.equal(before.data.status, "open");
  try {
    const closed = await signedIn.moderator.rpc("set_session_status", {
      target_session_id: demo.sessionA,
      expected_revision: before.data.revision,
      desired_status: "closed",
    });
    assert.ifError(closed.error);
    assert.equal(closed.data.status, "closed");
    const reopened = await signedIn.moderator.rpc("set_session_status", {
      target_session_id: demo.sessionA,
      expected_revision: closed.data.revision,
      desired_status: "open",
    });
    assert.ifError(reopened.error);
    assert.equal(reopened.data.status, "open");
  } finally {
    // Leave the seeded session open even if an assertion failed.
    const db = new Client(config.database);
    await db.connect();
    await db.query(
      "update public.lecture_sessions set status='open' where id=$1 and status<>'open'",
      [demo.sessionA],
    );
    await db.end();
  }
});
test("public signup is disabled and forged access tokens are rejected", async () => {
  const signup = await client().auth.signUp({
    email: `uninvited-${crypto.randomUUID()}@example.test`,
    password: reviewPassword(),
  });
  assert.ok(signup.error);
  assert.equal(signup.data.user, null);
  const forged = createClient<Database>(config.url, config.key, {
    accessToken: async () => "invalid.forged.token",
  });
  const result = await forged.from("questions").select("body");
  assert.ok(result.error);
  assert.equal(result.data, null);
});
test("Auth refresh issues a valid session and local sign-out revokes its refresh token", async () => {
  const auth = client();
  const login = await auth.auth.signInWithPassword({
    email: reviewAccounts.outsider,
    password: reviewPassword(),
  });
  assert.ifError(login.error);
  const refresh = await auth.auth.refreshSession();
  assert.ifError(refresh.error);
  assert.ok(refresh.data.session?.refresh_token);
  const user = await auth.auth.getUser();
  assert.ifError(user.error);
  assert.equal(user.data.user?.id, userIds.outsider);
  const token = refresh.data.session!.refresh_token;
  assert.ifError((await auth.auth.signOut({ scope: "local" })).error);
  const revoked = await client().auth.refreshSession({ refresh_token: token });
  assert.ok(revoked.error);
});

async function waitFor(predicate: () => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

type Signal = { question_id: string; revision: number };

// Joins a Realtime channel and settles with its first status other than CLOSED.
function joinTopic(
  supabase: SupabaseClient<Database>,
  topic: string,
  isPrivate: boolean,
) {
  const signals: Signal[] = [];
  const probes: unknown[] = [];
  let settle!: (status: string) => void;
  const status = new Promise<string>((resolve) => {
    settle = resolve;
  });
  const channel = supabase
    .channel(topic, { config: { private: isPrivate } })
    .on("broadcast", { event: "changed" }, (message) =>
      signals.push(message.payload as Signal),
    )
    .on("broadcast", { event: "probe" }, (message) =>
      probes.push(message.payload),
    );
  channel.subscribe((state) => {
    if (state !== "CLOSED") settle(state);
  });
  return { supabase, channel, signals, probes, status };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string) {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

test("question signals reach only staff who can access the lecture and carry no text", async () => {
  const db = new Client(config.database);
  await db.connect();
  const device = crypto.randomUUID();
  const body = `Realtime check ${crypto.randomUUID()}`;
  const topic = `questions:${demo.sessionA}`;
  const anon = { private: client(), public: client(), changes: client() };
  const joined = {
    moderator: joinTopic(signedIn.moderator, topic, true),
    admin: joinTopic(signedIn.admin, topic, true),
    unassigned: joinTopic(signedIn.unassigned, topic, true),
    otherAdmin: joinTopic(signedIn.otherAdmin, topic, true),
    outsider: joinTopic(signedIn.outsider, topic, true),
    anonPrivate: joinTopic(anon.private, topic, true),
    // A public channel with the same name must not hear private signals.
    anonPublic: joinTopic(anon.public, topic, false),
  };
  // Nor may anyone hear row changes from the questions table itself.
  const rowChanges: unknown[] = [];
  const changes = anon.changes
    .channel(`question-rows-${crypto.randomUUID()}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "questions" },
      (payload) => rowChanges.push(payload),
    );
  changes.subscribe();
  try {
    const statuses: Record<string, string> = {};
    for (const [name, { status }] of Object.entries(joined))
      statuses[name] = await withTimeout(status, 10_000, name);
    assert.deepEqual(statuses, {
      moderator: "SUBSCRIBED",
      admin: "SUBSCRIBED",
      unassigned: "CHANNEL_ERROR",
      otherAdmin: "CHANNEL_ERROR",
      outsider: "CHANNEL_ERROR",
      anonPrivate: "CHANNEL_ERROR",
      anonPublic: "SUBSCRIBED",
    });

    // Realtime starts streaming database broadcasts only after the first
    // private channel joins, so wait until a probe gets through.
    const probeDeadline = Date.now() + 10_000;
    while (!joined.moderator.probes.length || !joined.admin.probes.length) {
      if (Date.now() > probeDeadline) throw new Error("No probe arrived");
      await db.query("select realtime.send('{}'::jsonb,'probe',$1,true)", [
        topic,
      ]);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    const sent = await client().rpc("submit_question", {
      target_session_id: demo.sessionA,
      client_submission_id: crypto.randomUUID(),
      client_device_id: device,
      question_body: body,
    });
    assert.ifError(sent.error);
    assert.deepEqual(sent.data, { result: "accepted" });
    const question = (
      await db.query("select id, revision from public.questions where body=$1", [
        body,
      ])
    ).rows[0] as { id: string; revision: number };
    const moved = await signedIn.moderator.rpc("transition_question", {
      target_question_id: question.id,
      expected_revision: question.revision,
      desired_status: "selected",
    });
    assert.ifError(moved.error);

    const ours = (signals: Signal[]) =>
      signals
        .filter((signal) => signal.question_id === question.id)
        .map(({ question_id, revision }) => ({ question_id, revision }));
    const expected = [
      { question_id: question.id, revision: question.revision },
      { question_id: question.id, revision: question.revision + 1 },
    ];
    await waitFor(
      () =>
        ours(joined.moderator.signals).length >= 2 &&
        ours(joined.admin.signals).length >= 2,
      5_000,
    );
    assert.deepEqual(ours(joined.moderator.signals), expected);
    assert.deepEqual(ours(joined.admin.signals), expected);
    assert.ok(!JSON.stringify(joined.moderator.signals).includes(body));

    await new Promise((resolve) => setTimeout(resolve, 3_000));
    for (const name of [
      "unassigned",
      "otherAdmin",
      "outsider",
      "anonPrivate",
      "anonPublic",
    ] as const) {
      assert.deepEqual(joined[name].signals, [], name);
      assert.deepEqual(joined[name].probes, [], name);
    }
    assert.deepEqual(rowChanges, []);
  } finally {
    const clients = new Set<SupabaseClient<Database>>();
    for (const { supabase, channel } of Object.values(joined)) {
      // A refused channel cannot leave cleanly, and removeChannel then skips
      // its teardown, leaving a rejoin timer that reconnects the socket.
      if ((await supabase.removeChannel(channel)) !== "ok") channel.teardown();
      clients.add(supabase);
    }
    await anon.changes.removeChannel(changes);
    clients.add(anon.changes);
    // Close the sockets so their heartbeats do not keep the test process alive.
    // realtime-js still leaves a 10-second timer behind after disconnecting.
    await Promise.all([...clients].map((supabase) => supabase.realtime.disconnect()));
    await db.query("delete from public.questions where body=$1", [body]);
    await db.query(
      "delete from private.submission_attempts a using private.submission_limits l where a.key_hash = sha256(l.hash_salt || convert_to($1,'UTF8'))",
      [device],
    );
    await db.end();
  }
});
test("an export returns every question, past the Data API's 1,000-row limit", async () => {
  const db = new Client(config.database);
  await db.connect();
  const marker = "Export row limit question ";
  const removeQuestions = () =>
    db.query(
      "delete from public.questions where session_id=$1 and starts_with(body,$2)",
      [demo.sessionD1, marker],
    );
  try {
    // Left behind if an earlier run lost its connection.
    await removeQuestions();
    await db.query(
      `insert into public.questions (organisation_id,event_id,session_id,submission_id,body)
       select $1,$2,$3,gen_random_uuid(),$4::text || n from generate_series(1,1001) as n`,
      [demo.orgA, demo.eventD, demo.sessionD1, marker],
    );
    const result = await signedIn.admin.rpc("export_event_questions", {
      target_event_id: demo.eventD,
    });
    assert.ifError(result.error);
    const file = result.data as { questions: Array<{ body: string }> };
    assert.equal(
      file.questions.filter((question) => question.body.startsWith(marker))
        .length,
      1001,
    );
  } finally {
    await removeQuestions();
    await db.query("delete from public.question_exports where event_id=$1", [
      demo.eventD,
    ]);
    await db.end();
  }
});
