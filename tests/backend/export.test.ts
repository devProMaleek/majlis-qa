import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Client } from "pg";
import { asUser, connect, expectSqlError, fixture, ids } from "./helpers";

type ExportedQuestion = {
  lecture: string;
  created_at: string;
  body: string;
  status: string;
};
type ExportFile = { event_slug: string; questions: ExportedQuestion[] };

const exportSql = "select public.export_event_questions($1) as file";
const unknownEvent = "30000000-0000-4000-8000-0000000000ff";

describe("question export", () => {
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

  // Exports as the given user, then returns to the owner role.
  async function exportAs(userId: string, eventId: string): Promise<ExportFile> {
    await asUser(db, userId);
    const { rows } = await db.query(exportSql, [eventId]);
    await db.query("reset role");
    return rows[0].file;
  }
  async function recordCount(): Promise<number> {
    await db.query("reset role");
    const { rows } = await db.query(
      "select count(*)::int as n from public.question_exports where event_id = any($1)",
      [[ids.eventA, ids.eventB, unknownEvent]],
    );
    return rows[0].n;
  }

  it("an admin gets every lecture and a moderator only the assigned one", async () => {
    for (const [user, bodies] of [
      [ids.adminA, ["Private SQL question A", "Private SQL question A2"]],
      [ids.moderatorA, ["Private SQL question A"]],
    ] as const) {
      const file = await exportAs(user, ids.eventA);
      assert.equal(file.event_slug, "sql-event");
      assert.deepEqual(file.questions.map((q) => q.body).sort(), bodies);
      assert.deepEqual(Object.keys(file.questions[0]).sort(), [
        "body",
        "created_at",
        "lecture",
        "status",
      ]);
    }
  });

  it("records who downloaded what, without question text", async () => {
    await exportAs(ids.moderatorA, ids.eventA);
    const { rows } = await db.query(
      "select * from public.question_exports where event_id=$1",
      [ids.eventA],
    );
    assert.equal(rows.length, 1);
    const { id, created_at, ...record } = rows[0];
    assert.ok(id);
    assert.ok(created_at instanceof Date);
    assert.deepEqual(record, {
      organisation_id: ids.orgA,
      event_id: ids.eventA,
      actor_id: ids.moderatorA,
      session_ids: [ids.sessionA],
      question_count: 1,
    });
  });

  it("an admin's record names every lecture in the file", async () => {
    await exportAs(ids.adminA, ids.eventA);
    const { rows } = await db.query(
      "select session_ids, question_count from public.question_exports where event_id=$1",
      [ids.eventA],
    );
    assert.deepEqual(
      rows.map((row) => ({ ...row, session_ids: row.session_ids.sort() })),
      [{ session_ids: [ids.sessionA, ids.sessionA2], question_count: 2 }],
    );
  });

  it("refuses anyone without a lecture in the event, and records nothing", async () => {
    for (const user of [ids.outsider, ids.adminB]) {
      await asUser(db, user);
      await expectSqlError(db, exportSql, [ids.eventA], "42501");
    }
    await asUser(db, ids.adminA);
    for (const event of [ids.eventB, unknownEvent, null])
      await expectSqlError(db, exportSql, [event], "42501");
    await asUser(db, null);
    await expectSqlError(db, exportSql, [ids.eventA], "42501");
    assert.equal(await recordCount(), 0);
  });

  it("stops as soon as the moderator's assignment is removed", async () => {
    await exportAs(ids.moderatorA, ids.eventA);
    await db.query(
      "delete from public.moderator_assignments where user_id=$1",
      [ids.moderatorA],
    );
    await asUser(db, ids.moderatorA);
    await expectSqlError(db, exportSql, [ids.eventA], "42501");
  });

  it("orders questions by lecture, then by the time they were sent", async () => {
    await db.query(
      "update public.lecture_sessions set position = case id when $1 then 2 else 1 end where event_id=$2",
      [ids.sessionA, ids.eventA],
    );
    await db.query("delete from public.questions where event_id=$1", [
      ids.eventA,
    ]);
    await db.query(
      `insert into public.questions (organisation_id,event_id,session_id,submission_id,body,created_at)
       select $1,$2,sent.session_id::uuid,gen_random_uuid(),sent.body,sent.at::timestamptz
       from (values
         ($3,'Second lecture, later','2026-12-26T10:05:00Z'),
         ($3,'Second lecture, first','2026-12-26T10:00:00Z'),
         ($4,'First lecture, though sent last','2026-12-26T12:00:00Z')
       ) as sent(session_id, body, at)`,
      [ids.orgA, ids.eventA, ids.sessionA, ids.sessionA2],
    );
    const file = await exportAs(ids.adminA, ids.eventA);
    assert.deepEqual(
      file.questions.map((q) => [q.lecture, q.body]),
      [
        ["SQL Session A2", "First lecture, though sent last"],
        ["SQL Session A", "Second lecture, first"],
        ["SQL Session A", "Second lecture, later"],
      ],
    );
    assert.equal(
      new Date(file.questions[1].created_at).toISOString(),
      "2026-12-26T10:00:00.000Z",
    );
  });

  it("includes every status", async () => {
    await db.query(
      "update public.questions set status='dismissed' where session_id=$1",
      [ids.sessionA],
    );
    const file = await exportAs(ids.adminA, ids.eventA);
    assert.deepEqual(file.questions.map((q) => q.status).sort(), [
      "dismissed",
      "new",
    ]);
  });

  it("an event without questions gives an empty list and no record", async () => {
    await db.query("delete from public.questions where event_id=$1", [
      ids.eventA,
    ]);
    assert.deepEqual(await exportAs(ids.adminA, ids.eventA), {
      event_slug: "sql-event",
      questions: [],
    });
    assert.equal(await recordCount(), 0);
  });

  it("only the organisation's admins read the records, and nobody writes them", async () => {
    await exportAs(ids.moderatorA, ids.eventA);
    for (const [user, expected] of [
      [ids.adminA, 1],
      [ids.moderatorA, 0],
      [ids.adminB, 0],
    ] as const) {
      await asUser(db, user);
      const { rows } = await db.query(
        "select id from public.question_exports where event_id=$1",
        [ids.eventA],
      );
      assert.equal(rows.length, expected, user);
    }
    await asUser(db, ids.adminA);
    for (const [sql, values] of [
      [
        "insert into public.question_exports (organisation_id,event_id,actor_id,session_ids,question_count) values ($1,$2,$3,array[$4]::uuid[],1)",
        [ids.orgA, ids.eventA, ids.adminA, ids.sessionA],
      ],
      [
        "update public.question_exports set question_count=9 where event_id=$1",
        [ids.eventA],
      ],
      ["delete from public.question_exports where event_id=$1", [ids.eventA]],
    ] as Array<[string, unknown[]]>)
      await expectSqlError(db, sql, values, "42501");
  });

  it("deleting the event removes its records", async () => {
    await exportAs(ids.adminA, ids.eventA);
    assert.equal(await recordCount(), 1);
    await db.query("delete from public.events where id=$1", [ids.eventA]);
    assert.equal(await recordCount(), 0);
  });
});
