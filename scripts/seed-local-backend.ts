import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { requireLocalReviewPassword } from "./local-review-credentials.mjs";
import {
  assertTestApiUrl,
  resolveTestTarget,
  testDatabaseConfig,
} from "./test-target.mjs";

export function reviewPassword(): string {
  return requireLocalReviewPassword(process.env.TEST_REVIEW_PASSWORD);
}
// Invented review accounts. They exist only on the local stack and staging.
export const reviewAccounts = {
  admin: "admin@majlis.example.test",
  moderator: "moderator@majlis.example.test",
  otherAdmin: "other-admin@majlis.example.test",
  outsider: "outsider@majlis.example.test",
  unassigned: "unassigned@majlis.example.test",
} as const;
export const demo = {
  orgA: "a2000000-0000-4000-8000-000000000001",
  orgB: "a2000000-0000-4000-8000-000000000002",
  eventA: "a3000000-0000-4000-8000-000000000001",
  eventB: "a3000000-0000-4000-8000-000000000002",
  sessionA: "a4000000-0000-4000-8000-000000000001",
  sessionA2: "a4000000-0000-4000-8000-000000000002",
  sessionB: "a4000000-0000-4000-8000-000000000003",
  // Practice events for browser tests and moderator rehearsal: C has an open
  // lecture and a scheduled one; D is published with nothing open.
  eventC: "a3000000-0000-4000-8000-000000000003",
  sessionC1: "a4000000-0000-4000-8000-000000000004",
  sessionC2: "a4000000-0000-4000-8000-000000000005",
  eventD: "a3000000-0000-4000-8000-000000000004",
  sessionD1: "a4000000-0000-4000-8000-000000000006",
};

/**
 * The Data API address and publishable key alone, for tools that act only as
 * a signed-in user (the moderator-only load listeners on a GitHub runner).
 */
export function testApiConfig() {
  const target = resolveTestTarget();
  const setup = target === "staging" ? "staging:env" : "backend:env";
  if (!process.env.TEST_SUPABASE_URL || !process.env.TEST_SUPABASE_KEY)
    throw new Error(
      `The ${target} test environment is missing. Run ${setup} first.`,
    );
  return {
    target,
    url: assertTestApiUrl(target, process.env.TEST_SUPABASE_URL),
    key: process.env.TEST_SUPABASE_KEY,
  };
}

export function testBackendConfig() {
  const target = resolveTestTarget();
  const setup = target === "staging" ? "staging:env" : "backend:env";
  if (
    !process.env.TEST_SUPABASE_URL ||
    !process.env.TEST_SUPABASE_KEY ||
    !process.env.TEST_SUPABASE_SECRET_KEY ||
    !process.env.TEST_DATABASE_URL
  )
    throw new Error(
      `The ${target} test environment is missing. Run ${setup} first.`,
    );
  return {
    target,
    url: assertTestApiUrl(target, process.env.TEST_SUPABASE_URL),
    key: process.env.TEST_SUPABASE_KEY,
    secret: process.env.TEST_SUPABASE_SECRET_KEY,
    database: testDatabaseConfig(target, process.env.TEST_DATABASE_URL),
  };
}

export async function seedTestBackend() {
  const config = testBackendConfig();
  const password = reviewPassword();
  const admin = createClient(config.url, config.secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const list = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (list.error) throw new Error("Could not read the review accounts.");
  const users: Record<string, string> = {};
  for (const [name, email] of Object.entries(reviewAccounts)) {
    const existing = list.data.users.find((user) => user.email === email);
    const result = existing
      ? await admin.auth.admin.updateUserById(existing.id, {
          password,
          email_confirm: true,
        })
      : await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });
    if (result.error || !result.data.user)
      throw new Error(`Could not provision review account ${name}.`);
    users[name] = result.data.user.id;
  }
  const db = new Client(config.database);
  await db.connect();
  try {
    await db.query("begin");
    await db.query(
      "insert into public.organisations (id,name,slug) values ($1,'Deen Communications','dcl'),($2,'Other Test Organisation','other-test') on conflict(id) do nothing",
      [demo.orgA, demo.orgB],
    );
    await db.query(
      "insert into public.organisation_memberships (organisation_id,user_id,role) values ($1,$2,'organisation_admin'),($1,$3,'moderator'),($1,$4,'moderator'),($5,$6,'organisation_admin') on conflict(organisation_id,user_id) do update set role=excluded.role",
      [
        demo.orgA,
        users.admin,
        users.moderator,
        users.unassigned,
        demo.orgB,
        users.otherAdmin,
      ],
    );
    await db.query(
      "insert into public.events (id,organisation_id,name,slug,published_at) values ($1,$2,'Knowledge Builder Course 2026','kbc-2026',now()),($3,$4,'Other Private Event','private-event',null) on conflict(id) do nothing",
      [demo.eventA, demo.orgA, demo.eventB, demo.orgB],
    );
    await db.query(
      "insert into public.lecture_sessions (id,organisation_id,event_id,title,status) values ($1,$2,$3,'Understanding Our Deen','open'),($4,$2,$3,'Questions and Answers','scheduled'),($5,$6,$7,'Other Private Session','scheduled') on conflict(id) do nothing",
      [
        demo.sessionA,
        demo.orgA,
        demo.eventA,
        demo.sessionA2,
        demo.sessionB,
        demo.orgB,
        demo.eventB,
      ],
    );
    await db.query(
      "insert into public.moderator_assignments (organisation_id,session_id,user_id) values ($1,$2,$3) on conflict do nothing",
      [demo.orgA, demo.sessionA, users.moderator],
    );
    await db.query(
      "insert into public.events (id,organisation_id,name,slug,short_code,published_at) values ($1,$2,'Moderator Practice','moderator-practice','practice',now()),($3,$2,'Closed Practice','closed-practice',null,now()) on conflict(id) do nothing",
      [demo.eventC, demo.orgA, demo.eventD],
    );
    await db.query(
      "insert into public.lecture_sessions (id,organisation_id,event_id,title,status,position) values ($1,$2,$3,'Practice Lecture 1','open',1),($4,$2,$3,'Practice Lecture 2','scheduled',2),($5,$2,$6,'Practice Lecture 3','scheduled',1) on conflict(id) do nothing",
      [
        demo.sessionC1,
        demo.orgA,
        demo.eventC,
        demo.sessionC2,
        demo.sessionD1,
        demo.eventD,
      ],
    );
    await db.query(
      "insert into public.moderator_assignments (organisation_id,session_id,user_id) values ($1,$2,$4),($1,$3,$4) on conflict do nothing",
      [demo.orgA, demo.sessionC1, demo.sessionC2, users.moderator],
    );
    await db.query(
      "insert into public.questions (organisation_id,event_id,session_id,submission_id,body) values ($1,$2,$3,'a6000000-0000-4000-8000-000000000001','Local private question A'),($1,$2,$4,'a6000000-0000-4000-8000-000000000002','Local private question A2'),($5,$6,$7,'a6000000-0000-4000-8000-000000000003','Local private question B') on conflict(session_id,submission_id) do nothing",
      [
        demo.orgA,
        demo.eventA,
        demo.sessionA,
        demo.sessionA2,
        demo.orgB,
        demo.eventB,
        demo.sessionB,
      ],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  } finally {
    await db.end();
  }
  return users;
}

if (process.argv[1]?.endsWith("seed-local-backend.ts")) {
  const target = resolveTestTarget();
  seedTestBackend()
    .then(() => {
      console.log(
        target === "staging"
          ? "Provisioned five invented review accounts and sample records on the STAGING project only. Production was not touched. See docs/staging-tests.md."
          : "Provisioned five LOCAL-ONLY review accounts and sample records. See docs/backend-foundation.md for the accounts. No remote environment was changed.",
      );
    })
    .catch((error) => {
      console.error(
        `Review account provisioning failed for the ${target} target: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      process.exitCode = 1;
    });
}
