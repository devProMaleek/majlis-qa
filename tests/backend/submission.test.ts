import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Client } from "pg";
import { questionBodyProblem, questionLength } from "../../src/lib/questions/rules";
import { asUser, connect, expectSqlError, fixture, ids } from "./helpers";

type SubmitResult = { result: string; retry_after_seconds?: number };

// Calls the public RPC exactly as an attendee would: as anon, through the
// invoker wrapper. Returns to the owner role afterwards for assertions.
async function submit(
  db: Client,
  sessionId: string | null,
  submissionId: string | null,
  deviceId: string | null,
  body: string | null,
): Promise<SubmitResult> {
  await asUser(db, null);
  const { rows } = await db.query(
    "select public.submit_question($1,$2,$3,$4) as r",
    [sessionId, submissionId, deviceId, body],
  );
  await db.query("reset role");
  return rows[0].r;
}

async function countBodies(db: Client, body: string) {
  const { rows } = await db.query(
    "select count(*)::int as n from public.questions where body=$1",
    [body],
  );
  return rows[0].n as number;
}

describe("attendee question submission", () => {
  let db: Client;
  beforeEach(async () => {
    db = await connect();
    await db.query("begin");
    await fixture(db);
  });
  afterEach(async () => {
    await db.query("rollback");
    await db.end();
  });

  it("accepts a valid question for the open session and stores the trimmed body", async () => {
    const result = await submit(
      db,
      ids.sessionA,
      randomUUID(),
      randomUUID(),
      "  What is tawakkul?\n",
    );
    assert.deepEqual(result, { result: "accepted" });
    const { rows } = await db.query(
      "select session_id,event_id,organisation_id,status from public.questions where body='What is tawakkul?'",
    );
    assert.deepEqual(rows, [
      {
        session_id: ids.sessionA,
        event_id: ids.eventA,
        organisation_id: ids.orgA,
        status: "new",
      },
    ]);
  });

  it("returns accepted without a second row when the same submission is retried", async () => {
    const submission = randomUUID();
    const device = randomUUID();
    const body = "Is this asked only once?";
    for (let attempt = 0; attempt < 2; attempt++)
      assert.deepEqual(await submit(db, ids.sessionA, submission, device, body), {
        result: "accepted",
      });
    assert.equal(await countBodies(db, body), 1);
  });

  it("still reports accepted for a stored submission after its session closes", async () => {
    const submission = randomUUID();
    const device = randomUUID();
    const body = "Stored before the lecture closed";
    assert.equal(
      (await submit(db, ids.sessionA, submission, device, body)).result,
      "accepted",
    );
    await db.query(
      "update public.lecture_sessions set status='closed' where id=$1",
      [ids.sessionA],
    );
    assert.deepEqual(await submit(db, ids.sessionA, submission, device, body), {
      result: "accepted",
    });
    assert.equal(await countBodies(db, body), 1);
  });

  it("rejects closed, scheduled, unpublished and unknown sessions", async () => {
    // Session B belongs to an unpublished event; open it so only publication blocks it.
    await db.query(
      "update public.lecture_sessions set status='open' where id=$1",
      [ids.sessionB],
    );
    for (const session of [ids.sessionA2, ids.sessionB, randomUUID()])
      assert.deepEqual(
        await submit(db, session, randomUUID(), randomUUID(), "Which lecture is this?"),
        { result: "session_closed" },
      );
    await db.query(
      "update public.lecture_sessions set status='closed' where id=$1",
      [ids.sessionA],
    );
    assert.deepEqual(
      await submit(db, ids.sessionA, randomUUID(), randomUUID(), "Is it still open?"),
      { result: "session_closed" },
    );
    const { rows } = await db.query(
      "select count(*)::int as n from public.questions where body in ('Which lecture is this?','Is it still open?')",
    );
    assert.equal(rows[0].n, 0);
  });

  it("rejects bodies outside 10..1000 characters after trimming, and null arguments", async () => {
    for (const body of ["too short", " ".repeat(20), "x".repeat(1001)])
      assert.deepEqual(
        await submit(db, ids.sessionA, randomUUID(), randomUUID(), body),
        { result: "invalid" },
      );
    const valid = "A valid question body";
    const nullCases: Array<
      [string | null, string | null, string | null, string | null]
    > = [
      [null, randomUUID(), randomUUID(), valid],
      [ids.sessionA, null, randomUUID(), valid],
      [ids.sessionA, randomUUID(), null, valid],
      [ids.sessionA, randomUUID(), randomUUID(), null],
    ];
    for (const [session, submission, device, body] of nullCases)
      assert.deepEqual(await submit(db, session, submission, device, body), {
        result: "invalid",
      });
    assert.deepEqual(
      await submit(db, ids.sessionA, randomUUID(), randomUUID(), "x".repeat(1000)),
      { result: "accepted" },
    );
  });

  it("the phone trims and counts exactly as the database does", async () => {
    // Every candidate space character, at both ends of a 10-character body:
    // the database's verdict must match the phone's (src/lib/questions/rules).
    const candidates = [
      0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0,
      0x1680, 0x180e, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
      0x2007, 0x2008, 0x2009, 0x200a, 0x200b, 0x2028, 0x2029, 0x202f, 0x205f,
      0x3000, 0xfeff,
    ];
    for (const codePoint of candidates) {
      const space = String.fromCodePoint(codePoint);
      const body = `${space}${"x".repeat(9)}${space}`;
      const { rows } = await db.query(
        "select char_length(regexp_replace($1, '^[[:space:]]+|[[:space:]]+$', '', 'g')) as length",
        [body],
      );
      assert.equal(
        rows[0].length,
        questionLength(body),
        `U+${codePoint.toString(16).padStart(4, "0")}`,
      );
      assert.deepEqual(
        await submit(db, ids.sessionA, randomUUID(), randomUUID(), body),
        questionBodyProblem(body) ? { result: "invalid" } : { result: "accepted" },
        `U+${codePoint.toString(16).padStart(4, "0")}`,
      );
    }
  });

  it("counts characters, not bytes, for Arabic and emoji", async () => {
    for (const body of ["ما هو التوكل؟ ".repeat(2), "😀".repeat(1000)])
      assert.deepEqual(
        await submit(db, ids.sessionA, randomUUID(), randomUUID(), body),
        { result: "accepted" },
      );
    assert.deepEqual(
      await submit(db, ids.sessionA, randomUUID(), randomUUID(), "😀".repeat(1001)),
      { result: "invalid" },
    );
  });

  it("limits a device to 3 accepted questions per 5 minutes with a retry time", async () => {
    const device = randomUUID();
    for (let n = 1; n <= 3; n++)
      assert.deepEqual(
        await submit(db, ids.sessionA, randomUUID(), device, `Question number ${n}`),
        { result: "accepted" },
      );
    const limited = await submit(
      db,
      ids.sessionA,
      randomUUID(),
      device,
      "Question number 4",
    );
    assert.equal(limited.result, "rate_limited");
    assert.ok(
      Number.isInteger(limited.retry_after_seconds) &&
        limited.retry_after_seconds! >= 1 &&
        limited.retry_after_seconds! <= 300,
      `retry_after_seconds was ${limited.retry_after_seconds}`,
    );
    assert.equal(await countBodies(db, "Question number 4"), 0);
    // Another device on the same session is unaffected.
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), randomUUID(), "Another device asks"))
        .result,
      "accepted",
    );
  });

  it("does not count retries or rejected attempts against the device limit", async () => {
    const device = randomUUID();
    const first = randomUUID();
    assert.equal(
      (await submit(db, ids.sessionA, first, device, "First question here")).result,
      "accepted",
    );
    assert.equal(
      (await submit(db, ids.sessionA, first, device, "First question here")).result,
      "accepted",
    );
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), device, "short")).result,
      "invalid",
    );
    assert.equal(
      (await submit(db, ids.sessionA2, randomUUID(), device, "Wrong lecture here"))
        .result,
      "session_closed",
    );
    for (const body of ["Second question here", "Third question here"])
      assert.equal(
        (await submit(db, ids.sessionA, randomUUID(), device, body)).result,
        "accepted",
      );
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), device, "Fourth question here"))
        .result,
      "rate_limited",
    );
  });

  it("applies the per-address limit only when address_header is configured", async () => {
    await db.query(
      "update private.submission_limits set address_header='x-test-client', address_limit=2",
    );
    await db.query("select set_config('request.headers',$1,true)", [
      JSON.stringify({ "x-test-client": "192.0.2.1" }),
    ]);
    for (const body of ["From the first phone", "From the second phone"])
      assert.equal(
        (await submit(db, ids.sessionA, randomUUID(), randomUUID(), body)).result,
        "accepted",
      );
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), randomUUID(), "From the third phone"))
        .result,
      "rate_limited",
    );
    await db.query("update private.submission_limits set address_header=null");
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), randomUUID(), "From the third phone"))
        .result,
      "accepted",
    );
  });

  it("deletes attempt rows once they are older than the rate-limit window", async () => {
    await db.query(
      "insert into private.submission_attempts (kind,key_hash,accepted_at) values ('device','\\x00'::bytea, now() - interval '1 hour'),('address','\\x01'::bytea, now() - interval '6 minutes')",
    );
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), randomUUID(), "Triggers the cleanup"))
        .result,
      "accepted",
    );
    const { rows } = await db.query(
      "select count(*)::int as n from private.submission_attempts where accepted_at < now() - interval '5 minutes'",
    );
    assert.equal(rows[0].n, 0);
  });

  it("stores attempt keys salted, never as a plain hash of the device or address", async () => {
    const device = randomUUID();
    await db.query(
      "update private.submission_limits set address_header='x-test-client'",
    );
    await db.query("select set_config('request.headers',$1,true)", [
      JSON.stringify({ "x-test-client": "192.0.2.7" }),
    ]);
    assert.equal(
      (await submit(db, ids.sessionA, randomUUID(), device, "Salted key check")).result,
      "accepted",
    );
    const { rows } = await db.query(
      "select kind from private.submission_attempts where key_hash in (sha256(convert_to($1,'UTF8')), sha256(convert_to('192.0.2.7','UTF8')))",
      [device],
    );
    assert.deepEqual(rows, []);
    const salt = await db.query(
      "select octet_length(hash_salt) as n from private.submission_limits",
    );
    assert.ok(salt.rows[0].n >= 32);
  });

  it("gives anon and staff no direct access to questions, limits or attempts", async () => {
    for (const user of [null, ids.adminA]) {
      await asUser(db, user);
      for (const sql of [
        "select * from private.submission_limits",
        "select * from private.submission_attempts",
        "insert into public.questions (organisation_id,event_id,session_id,submission_id,body) values ('" +
          ids.orgA +
          "','" +
          ids.eventA +
          "','" +
          ids.sessionA +
          "',gen_random_uuid(),'Direct insert attempt')",
      ])
        await expectSqlError(db, sql, [], "42501");
    }
    await asUser(db, null);
    await expectSqlError(db, "select * from public.questions", [], "42501");
    await db.query("reset role");
    // The invoker wrapper needs anon to reach private.submit_question; nothing
    // else in the private schema may be executable by anon.
    const { rows } = await db.query(
      "select p.proname from pg_proc p where p.pronamespace='private'::regnamespace and has_function_privilege('anon', p.oid, 'execute') order by 1",
    );
    assert.deepEqual(rows, [{ proname: "submit_question" }]);
  });
});

describe("attendee event lookups and short codes", () => {
  let db: Client;
  beforeEach(async () => {
    db = await connect();
    await db.query("begin");
    await fixture(db);
  });
  afterEach(async () => {
    await db.query("rollback");
    await db.end();
  });

  async function asAnon<T>(sql: string, values: unknown[]): Promise<T> {
    await asUser(db, null);
    const { rows } = await db.query(sql, values);
    await db.query("reset role");
    return rows[0].r as T;
  }
  const eventState = (organisationSlug: string, eventSlug: string) =>
    asAnon("select public.attendee_event_state($1,$2) as r", [
      organisationSlug,
      eventSlug,
    ]);
  const resolve = (code: string) =>
    asAnon("select public.resolve_short_code($1) as r", [code]);

  it("attendee_event_state returns the event and its open session to anon", async () => {
    assert.deepEqual(await eventState("sql-org-a", "sql-event"), {
      event: { id: ids.eventA, name: "SQL Published A", description: "" },
      session: { id: ids.sessionA, title: "SQL Session A", lecturer_name: null },
    });
  });

  it("attendee_event_state returns a null session when nothing is open", async () => {
    await db.query(
      "update public.lecture_sessions set status='closed' where id=$1",
      [ids.sessionA],
    );
    assert.deepEqual(await eventState("sql-org-a", "sql-event"), {
      event: { id: ids.eventA, name: "SQL Published A", description: "" },
      session: null,
    });
  });

  it("attendee_event_state returns null for unpublished, unknown or cross-organisation slugs", async () => {
    // Event B is unpublished, and both organisations use the slug "sql-event".
    for (const [organisationSlug, eventSlug] of [
      ["sql-org-b", "sql-event"],
      ["sql-org-a", "missing"],
      ["missing", "sql-event"],
    ])
      assert.equal(await eventState(organisationSlug, eventSlug), null);
  });

  it("resolve_short_code is case-insensitive and ignores unpublished events", async () => {
    await db.query("update public.events set short_code='kbc' where id=$1", [
      ids.eventA,
    ]);
    await db.query("update public.events set short_code='draft' where id=$1", [
      ids.eventB,
    ]);
    for (const code of ["kbc", "KBC", " kbc "])
      assert.deepEqual(await resolve(code), {
        organisation_slug: "sql-org-a",
        event_slug: "sql-event",
      });
    for (const code of ["draft", "nope", ""])
      assert.equal(await resolve(code), null);
  });

  it("short_code rejects reserved, malformed and duplicate codes", async () => {
    for (const code of ["staff", "Kbc", "k b c", "-kbc"])
      await expectSqlError(
        db,
        "update public.events set short_code=$1 where id=$2",
        [code, ids.eventA],
        "23514",
      );
    await db.query("update public.events set short_code='kbc' where id=$1", [
      ids.eventA,
    ]);
    await expectSqlError(
      db,
      "update public.events set short_code='kbc' where id=$1",
      [ids.eventB],
      "23505",
    );
  });

  it("organisation admins cannot set short codes through the Data API grants", async () => {
    await asUser(db, ids.adminA);
    await expectSqlError(
      db,
      "update public.events set short_code='mine' where id=$1",
      [ids.eventA],
      "42501",
    );
  });
});
