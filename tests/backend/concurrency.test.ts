import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { asUser, connect, fixture, ids } from "./helpers";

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
    void secondResult.finally(() => {
      secondSettled = true;
    });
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
