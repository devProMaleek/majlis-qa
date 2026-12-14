import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Client } from "pg";
import { asUser, connect, fixture, ids } from "./helpers";

// Waits until the backend `pid` is blocked on a lock, so a test knows the
// competing statement really reached the lock before it releases it.
async function waitUntilBlocked(observer: Client, pid: number) {
  const deadline = Date.now() + 5_000;
  for (;;) {
    const { rows } = await observer.query(
      "select wait_event_type from pg_stat_activity where pid=$1",
      [pid],
    );
    if (rows[0]?.wait_event_type === "Lock") return;
    if (Date.now() > deadline)
      throw new Error(`Backend ${pid} never waited on a lock`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function removeFixture(owner: Client) {
  await owner.query(
    "delete from public.organisations where id = any($1::uuid[])",
    [[ids.orgA, ids.orgB]],
  );
  await owner.query("delete from auth.users where id = any($1::uuid[])", [
    [ids.adminA, ids.adminB, ids.moderatorA, ids.outsider],
  ]);
}

test("five parallel submissions from one device accept exactly three", async (t) => {
  const owner = await connect();
  t.after(() => owner.end());
  const clients = await Promise.all(Array.from({ length: 5 }, () => connect()));
  t.after(() => Promise.all(clients.map((client) => client.end())));
  const device = randomUUID();
  try {
    await owner.query("begin");
    await fixture(owner);
    await owner.query("commit");
    for (const client of clients) {
      await client.query("begin");
      await client.query("set local statement_timeout='5s'");
      await asUser(client, null);
    }
    const results = await Promise.all(
      clients.map(async (client, index) => {
        try {
          const { rows } = await client.query(
            "select public.submit_question($1,$2,$3,$4) as r",
            [ids.sessionA, randomUUID(), device, `Parallel question ${index}`],
          );
          await client.query("commit");
          return rows[0].r.result as string;
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }),
    );
    assert.equal(results.filter((r) => r === "accepted").length, 3);
    assert.equal(results.filter((r) => r === "rate_limited").length, 2);
    const stored = await owner.query(
      "select count(*)::int as n from public.questions where body like 'Parallel question %'",
    );
    assert.equal(stored.rows[0].n, 3);
  } finally {
    await owner.query("rollback");
    await owner.query(
      "delete from public.organisations where id = any($1::uuid[])",
      [[ids.orgA, ids.orgB]],
    );
    await owner.query("delete from auth.users where id = any($1::uuid[])", [
      [ids.adminA, ids.adminB, ids.moderatorA, ids.outsider],
    ]);
    await owner.query(
      "delete from private.submission_attempts a using private.submission_limits l where a.key_hash = sha256(l.hash_salt || convert_to($1,'UTF8'))",
      [device],
    );
  }
});

test("two devices behind one address cannot both take its last slot", async (t) => {
  const owner = await connect();
  t.after(() => owner.end());
  const first = await connect();
  t.after(() => first.end());
  const second = await connect();
  t.after(() => second.end());
  const address = "192.0.2.50";
  const devices = [randomUUID(), randomUUID()];
  const send = (client: typeof first, device: string, body: string) =>
    client
      .query("select public.submit_question($1,$2,$3,$4) as r", [
        ids.sessionA,
        randomUUID(),
        device,
        body,
      ])
      .then(({ rows }) => rows[0].r.result as string);
  let secondResult: Promise<string> | undefined;
  try {
    await owner.query("begin");
    await fixture(owner);
    await owner.query(
      "update private.submission_limits set address_header='x-test-client', address_limit=1",
    );
    await owner.query("commit");
    for (const client of [first, second]) {
      await client.query("begin");
      await client.query("set local statement_timeout='5s'");
      await client.query("select set_config('request.headers',$1,true)", [
        JSON.stringify({ "x-test-client": address }),
      ]);
      await asUser(client, null);
    }
    // The first device takes the address's only slot and stays uncommitted.
    assert.equal(
      await send(first, devices[0], "Shared address question 1"),
      "accepted",
    );
    let secondSettled = false;
    secondResult = send(second, devices[1], "Shared address question 2");
    // Mark settlement on both outcomes, so a rejection is not left unhandled
    // here; the awaited assertion below still sees it.
    const markSecond = () => {
      secondSettled = true;
    };
    secondResult.then(markSecond, markSecond);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The second device must wait for the first rather than count stale attempts.
    assert.equal(secondSettled, false);
    await first.query("commit");
    assert.equal(await secondResult, "rate_limited");
    await second.query("commit");
  } finally {
    await first.query("rollback").catch(() => {});
    await secondResult?.catch(() => {});
    await second.query("rollback").catch(() => {});
    await owner.query(
      "update private.submission_limits set address_header=null, address_limit=600",
    );
    await owner.query(
      "delete from public.organisations where id = any($1::uuid[])",
      [[ids.orgA, ids.orgB]],
    );
    await owner.query("delete from auth.users where id = any($1::uuid[])", [
      [ids.adminA, ids.adminB, ids.moderatorA, ids.outsider],
    ]);
    await owner.query(
      "delete from private.submission_attempts a using private.submission_limits l where a.key_hash in (sha256(l.hash_salt || convert_to($1,'UTF8')), sha256(l.hash_salt || convert_to($2,'UTF8')), sha256(l.hash_salt || convert_to($3,'UTF8')))",
      [devices[0], devices[1], address],
    );
  }
});

test("a question sent while its lecture is closing waits and is refused", async (t) => {
  const owner = await connect();
  t.after(() => owner.end());
  const closer = await connect();
  t.after(() => closer.end());
  const sender = await connect();
  t.after(() => sender.end());
  const device = randomUUID();
  let sent: Promise<string> | undefined;
  try {
    await owner.query("begin");
    await fixture(owner);
    await owner.query("commit");
    // The close holds the session row until it commits.
    await closer.query("begin");
    await asUser(closer, ids.adminA);
    await closer.query("select public.set_session_status($1,0,'closed')", [
      ids.sessionA,
    ]);
    const senderPid: number = (
      await sender.query("select pg_backend_pid() as pid")
    ).rows[0].pid;
    await sender.query("begin");
    await sender.query("set local statement_timeout='5s'");
    await asUser(sender, null);
    let settled = false;
    sent = sender
      .query("select public.submit_question($1,$2,$3,$4) as r", [
        ids.sessionA,
        randomUUID(),
        device,
        "Sent while the lecture closes",
      ])
      .then(({ rows }) => rows[0].r.result as string);
    // Mark settlement on both outcomes, so a rejection is not left unhandled
    // here; the awaited assertion below still sees it.
    const markSent = () => {
      settled = true;
    };
    sent.then(markSent, markSent);
    await waitUntilBlocked(owner, senderPid);
    assert.equal(settled, false);
    await closer.query("commit");
    assert.equal(await sent, "session_closed");
    await sender.query("commit");
    const stored = await owner.query(
      "select count(*)::int as n from public.questions where body='Sent while the lecture closes'",
    );
    assert.equal(stored.rows[0].n, 0);
  } finally {
    await closer.query("rollback").catch(() => {});
    await sent?.catch(() => {});
    await sender.query("rollback").catch(() => {});
    await removeFixture(owner);
    await owner.query(
      "delete from private.submission_attempts a using private.submission_limits l where a.key_hash = sha256(l.hash_salt || convert_to($1,'UTF8'))",
      [device],
    );
  }
});

test("two staff moving the same question at once: one wins, the other gets 40001", async (t) => {
  const owner = await connect();
  t.after(() => owner.end());
  const first = await connect();
  t.after(() => first.end());
  const second = await connect();
  t.after(() => second.end());
  let pending: Promise<unknown> | undefined;
  try {
    await owner.query("begin");
    await fixture(owner);
    await owner.query("commit");
    const question: string = (
      await owner.query(
        "select id from public.questions where body='Private SQL question A'",
      )
    ).rows[0].id;
    const secondPid: number = (
      await second.query("select pg_backend_pid() as pid")
    ).rows[0].pid;
    // The moderator's change holds the question row until it commits.
    await first.query("begin");
    await asUser(first, ids.moderatorA);
    await first.query("select * from public.transition_question($1,0,'selected')", [
      question,
    ]);
    // The admin read the same revision and acts at the same moment.
    await second.query("begin");
    await second.query("set local statement_timeout='5s'");
    await asUser(second, ids.adminA);
    pending = second
      .query("select * from public.transition_question($1,0,'dismissed')", [
        question,
      ])
      .then(
        () => null,
        (error: { code?: string }) => error,
      );
    await waitUntilBlocked(owner, secondPid);
    await first.query("commit");
    assert.equal(((await pending) as { code?: string } | null)?.code, "40001");
    await second.query("rollback");
    const stored = await owner.query(
      "select status, revision from public.questions where id=$1",
      [question],
    );
    assert.deepEqual(stored.rows, [{ status: "selected", revision: 1 }]);
    const activity = await owner.query(
      "select actor_id, from_status, to_status from public.question_activity where question_id=$1",
      [question],
    );
    assert.deepEqual(activity.rows, [
      { actor_id: ids.moderatorA, from_status: "new", to_status: "selected" },
    ]);
  } finally {
    await first.query("rollback").catch(() => {});
    await pending?.catch(() => {});
    await second.query("rollback").catch(() => {});
    await removeFixture(owner);
  }
});

test("competing admin activations leave exactly one open session", async (t) => {
  const owner = await connect();
  t.after(() => owner.end());
  const first = await connect();
  t.after(() => first.end());
  const second = await connect();
  t.after(() => second.end());
  try {
    await owner.query("begin");
    await fixture(owner);
    await owner.query(
      "update public.lecture_sessions set status='scheduled' where event_id=$1",
      [ids.eventA],
    );
    await owner.query("commit");
    for (let attempt = 0; attempt < 5; attempt++) {
      await owner.query(
        "update public.lecture_sessions set status='scheduled' where event_id=$1",
        [ids.eventA],
      );
      const rows = await owner.query(
        "select id,revision from public.lecture_sessions where event_id=$1 order by id",
        [ids.eventA],
      );
      for (const client of [first, second]) {
        await client.query("begin");
        await client.query("set local statement_timeout='5s'");
        await asUser(client, ids.adminA);
      }
      const outcomes = await Promise.allSettled(
        [first, second].map(async (client, index) => {
          try {
            await client.query(
              "select public.set_session_status($1,$2,'open')",
              [rows.rows[index].id, rows.rows[index].revision],
            );
            await client.query("commit");
          } catch (error) {
            await client.query("rollback");
            throw error;
          }
        }),
      );
      assert.equal(
        outcomes.filter((outcome) => outcome.status === "fulfilled").length,
        1,
      );
      const failure = outcomes.find((outcome) => outcome.status === "rejected");
      assert.equal(
        failure?.status === "rejected" ? failure.reason.code : null,
        "23505",
      );
      assert.equal(
        (
          await owner.query(
            "select * from public.lecture_sessions where event_id=$1 and status='open'",
            [ids.eventA],
          )
        ).rowCount,
        1,
      );
    }
  } finally {
    await owner.query("rollback");
    await owner.query(
      "delete from public.organisations where id = any($1::uuid[])",
      [[ids.orgA, ids.orgB]],
    );
    await owner.query("delete from auth.users where id = any($1::uuid[])", [
      [ids.adminA, ids.adminB, ids.moderatorA, ids.outsider],
    ]);
  }
});
