import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Client } from "pg";
import { asUser, connect, expectSqlError, fixture, ids } from "./helpers";

type QuestionRow = { id: string; status: string; revision: number };

const transitionSql = "select * from public.transition_question($1,$2,$3)";

// PRD section 9, in an order where each step starts from the previous one's
// status. It covers all 7 allowed pairs (new→selected appears twice).
const sectionNineSteps: Array<[string, string]> = [
  ["new", "selected"],
  ["selected", "answered"],
  ["answered", "selected"],
  ["selected", "new"],
  ["new", "dismissed"],
  ["dismissed", "new"],
  ["new", "selected"],
  ["selected", "dismissed"],
];

describe("question moderation", () => {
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

  async function questionId(body: string): Promise<string> {
    const { rows } = await db.query(
      "select id from public.questions where body=$1",
      [body],
    );
    return rows[0].id;
  }
  async function current(id: string): Promise<QuestionRow> {
    const { rows } = await db.query(
      "select id, status, revision from public.questions where id=$1",
      [id],
    );
    return rows[0];
  }
  // Calls the public RPC as the given user, then returns to the owner role.
  async function transition(
    userId: string,
    id: string,
    revision: number,
    status: string,
  ): Promise<QuestionRow> {
    await asUser(db, userId);
    const { rows } = await db.query(transitionSql, [id, revision, status]);
    await db.query("reset role");
    return { id: rows[0].id, status: rows[0].status, revision: rows[0].revision };
  }
  async function activityCount(questionIdValue?: string): Promise<number> {
    const { rows } = await db.query(
      questionIdValue
        ? "select count(*)::int as n from public.question_activity where question_id=$1"
        : "select count(*)::int as n from public.question_activity",
      questionIdValue ? [questionIdValue] : [],
    );
    return rows[0].n;
  }

  it("every section 9 transition succeeds for an assigned moderator and records one activity row", async () => {
    const id = await questionId("Private SQL question A");
    let revision = (await current(id)).revision;
    for (const [from, to] of sectionNineSteps) {
      assert.equal((await current(id)).status, from);
      const row = await transition(ids.moderatorA, id, revision, to);
      assert.deepEqual(row, { id, status: to, revision: revision + 1 });
      revision = row.revision;
    }
    const { rows } = await db.query(
      "select actor_id, from_status, to_status from public.question_activity where question_id=$1 order by id",
      [id],
    );
    assert.deepEqual(
      rows,
      sectionNineSteps.map(([from, to]) => ({
        actor_id: ids.moderatorA,
        from_status: from,
        to_status: to,
      })),
    );
    assert.equal(new Set(sectionNineSteps.map((s) => s.join(">"))).size, 7);
    await asUser(db, ids.moderatorA);
    assert.equal(await activityCount(id), sectionNineSteps.length);
    await db.query("reset role");
  });

  it("transitions outside the table are rejected with 22023", async () => {
    const id = await questionId("Private SQL question A");
    for (const [from, to] of [
      ["new", "answered"],
      ["answered", "new"],
      ["dismissed", "selected"],
      ["answered", "dismissed"],
      ["new", "new"],
    ]) {
      await db.query("update public.questions set status=$1 where id=$2", [
        from,
        id,
      ]);
      const before = await current(id);
      await asUser(db, ids.moderatorA);
      await expectSqlError(db, transitionSql, [id, before.revision, to], "22023");
      await db.query("reset role");
      assert.deepEqual(await current(id), before, `${from}→${to}`);
    }
    const before = await current(id);
    await asUser(db, ids.moderatorA);
    for (const args of [
      [id, null, "dismissed"],
      [id, -1, "dismissed"],
      [id, before.revision, null],
    ])
      await expectSqlError(db, transitionSql, args, "22023");
    await db.query("reset role");
    assert.equal(await activityCount(id), 0);
  });

  it("a stale revision is rejected with 40001 and changes nothing", async () => {
    const id = await questionId("Private SQL question A");
    const start = await current(id);
    await transition(ids.moderatorA, id, start.revision, "selected");
    const after = await current(id);
    // A second moderator still holds the revision from before the first change.
    await asUser(db, ids.adminA);
    await expectSqlError(
      db,
      transitionSql,
      [id, start.revision, "dismissed"],
      "40001",
    );
    await db.query("reset role");
    assert.deepEqual(await current(id), after);
    assert.equal(await activityCount(id), 1);
  });

  it("unassigned moderators, other organisations and anon cannot transition or read activity", async () => {
    const id = await questionId("Private SQL question A");
    await transition(ids.moderatorA, id, (await current(id)).revision, "selected");
    const unassignedSession = await questionId("Private SQL question A2");
    for (const [userId, target] of [
      [ids.outsider, id],
      [ids.adminB, id],
      [null, id],
      // moderatorA is assigned to session A only.
      [ids.moderatorA, unassignedSession],
    ] as const) {
      const before = await current(target);
      await asUser(db, userId);
      await expectSqlError(
        db,
        transitionSql,
        [target, before.revision, "dismissed"],
        "42501",
      );
      if (userId === null)
        await expectSqlError(
          db,
          "select * from public.question_activity",
          [],
          "42501",
        );
      else if (userId !== ids.moderatorA)
        assert.equal(await activityCount(), 0, userId);
      await db.query("reset role");
      assert.deepEqual(await current(target), before);
    }
    await asUser(db, ids.moderatorA);
    await expectSqlError(
      db,
      transitionSql,
      ["50000000-0000-4000-8000-000000000099", 0, "selected"],
      "42501",
    );
    await db.query("reset role");
    // Only the fixture's organisations: the local database may also hold
    // activity from the review accounts.
    const { rows } = await db.query(
      "select count(*)::int as n from public.question_activity where organisation_id = any($1::uuid[])",
      [[ids.orgA, ids.orgB]],
    );
    assert.equal(rows[0].n, 1);
  });

  it("organisation admins can transition any question in their organisation", async () => {
    // No moderator is assigned to session A2.
    const id = await questionId("Private SQL question A2");
    const row = await transition(
      ids.adminA,
      id,
      (await current(id)).revision,
      "dismissed",
    );
    assert.equal(row.status, "dismissed");
    const { rows } = await db.query(
      "select actor_id, from_status, to_status from public.question_activity where question_id=$1",
      [id],
    );
    assert.deepEqual(rows, [
      { actor_id: ids.adminA, from_status: "new", to_status: "dismissed" },
    ]);
    await asUser(db, ids.adminA);
    assert.equal(await activityCount(id), 1);
    await db.query("reset role");
  });

  it("nobody can insert, update or delete activity directly", async () => {
    const id = await questionId("Private SQL question A");
    await transition(ids.moderatorA, id, (await current(id)).revision, "selected");
    for (const userId of [ids.adminA, ids.moderatorA]) {
      await asUser(db, userId);
      await expectSqlError(
        db,
        "insert into public.question_activity (organisation_id,session_id,question_id,actor_id,from_status,to_status) values ($1,$2,$3,$4,'new','answered')",
        [ids.orgA, ids.sessionA, id, userId],
        "42501",
      );
      await expectSqlError(
        db,
        "update public.question_activity set to_status='answered'",
        [],
        "42501",
      );
      await expectSqlError(db, "delete from public.question_activity", [], "42501");
      await db.query("reset role");
    }
    const { rows } = await db.query(
      "select to_status from public.question_activity where question_id=$1",
      [id],
    );
    assert.deepEqual(rows, [{ to_status: "selected" }]);
  });

  it("questions are in no Realtime publication, so row changes are never broadcast", async () => {
    const { rows } = await db.query(
      "select pubname from pg_publication_tables where schemaname='public' and tablename='questions'",
    );
    assert.deepEqual(rows, []);
  });

  it("each question change sends one private signal to its lecture's topic, without its text", async () => {
    const id = await questionId("Private SQL question A");
    await asUser(db, ids.moderatorA);
    await db.query(transitionSql, [id, 0, "selected"]);
    await db.query("reset role");
    await db.query("delete from public.questions where id=$1", [id]);
    const { rows } = await db.query(
      "select topic, event, extension, private, payload from realtime.messages where payload->>'question_id'=$1 order by inserted_at, payload->>'revision'",
      [id],
    );
    // The fixture's insert, the transition and the delete.
    assert.deepEqual(
      rows.map((row) => ({
        topic: row.topic,
        event: row.event,
        extension: row.extension,
        private: row.private,
        keys: Object.keys(row.payload).sort(),
        revision: row.payload.revision,
      })),
      [0, 1, 1].map((revision) => ({
        topic: `questions:${ids.sessionA}`,
        event: "changed",
        extension: "broadcast",
        private: true,
        keys: ["id", "question_id", "revision"],
        revision,
      })),
    );
    const leaked = await db.query(
      "select count(*)::int as n from realtime.messages where payload::text like '%Private SQL question%'",
    );
    assert.equal(leaked.rows[0].n, 0);
  });

  it("only staff who can access a lecture can read its signal topic, and nobody can send on it", async () => {
    async function canRead(userId: string | null, topic: string) {
      await asUser(db, userId);
      await db.query("select set_config('realtime.topic',$1,true)", [topic]);
      const { rows } = await db.query(
        "select count(*)::int as n from realtime.messages where topic=$1",
        [topic],
      );
      await db.query("reset role");
      return rows[0].n > 0;
    }
    const topicA = `questions:${ids.sessionA}`;
    const topicA2 = `questions:${ids.sessionA2}`;
    const topicB = `questions:${ids.sessionB}`;
    for (const [userId, topic, expected] of [
      [ids.moderatorA, topicA, true],
      [ids.adminA, topicA, true],
      [ids.adminA, topicA2, true],
      [ids.moderatorA, topicA2, false],
      [ids.outsider, topicA, false],
      [ids.adminB, topicA, false],
      [ids.adminA, topicB, false],
      [null, topicA, false],
    ] as const)
      assert.equal(await canRead(userId, topic), expected, `${userId} on ${topic}`);

    // Setting an allowed topic does not open other topics' rows.
    await asUser(db, ids.moderatorA);
    await db.query("select set_config('realtime.topic',$1,true)", [topicA]);
    const other = await db.query(
      "select count(*)::int as n from realtime.messages where topic=$1",
      [topicA2],
    );
    assert.equal(other.rows[0].n, 0);
    // Malformed topics are refused, not errors, even when messages exist.
    const malformed = [
      `questions:${ids.sessionA}\n`,
      "questions:not-a-uuid",
      `session:${ids.sessionA}`,
      `questions:${ids.sessionA}:extra`,
    ];
    await db.query("reset role");
    for (const topic of malformed)
      await db.query(
        "select realtime.send('{}'::jsonb,'changed',$1,true)",
        [topic],
      );
    for (const topic of malformed)
      assert.equal(await canRead(ids.moderatorA, topic), false, topic);
    await asUser(db, ids.moderatorA);
    await db.query("select set_config('realtime.topic',$1,true)", [topicA]);
    await expectSqlError(
      db,
      "insert into realtime.messages (topic, extension, event, payload, private) values ($1,'broadcast','changed','{}'::jsonb,true)",
      [topicA],
      "42501",
    );
  });
});
