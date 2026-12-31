import { expect, test, type Page, type Response } from "@playwright/test";
import { Client } from "pg";
import { demo, testBackendConfig } from "../scripts/seed-local-backend";
import { expectNoAxeViolations } from "./support/axe";

test.skip(
  !process.env.TEST_SUPABASE_URL,
  "Start and seed the local backend to run the attendee browser tests.",
);

const eventPage = "/e/dcl/kbc-2026";
const submitRoute = "**/rest/v1/rpc/submit_question";

// Every body this worker sends, so afterAll can remove exactly those rows and
// leave the seeded questions (and other workers' rows) alone.
const sentBodies: string[] = [];
function uniqueQuestion(prefix = "What does the lecturer say about") {
  const body = `${prefix} ${crypto.randomUUID()}?`;
  sentBodies.push(body);
  return body;
}

async function withDatabase<T>(work: (db: Client) => Promise<T>) {
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

test.afterAll(async () => {
  if (!sentBodies.length) return;
  await withDatabase((db) =>
    db.query("delete from public.questions where body = any($1)", [sentBodies]),
  );
});

const runtimeErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(({ page }) => {
  expect(runtimeErrors.get(page)).toEqual([]);
});

function questionBox(page: Page) {
  return page.getByRole("textbox", { name: "Your question" });
}

async function openEvent(page: Page, path = eventPage) {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Ask the lecturer", exact: true }),
  ).toBeVisible();
}

async function sendQuestion(page: Page, body: string) {
  await questionBox(page).fill(body);
  await page.getByRole("button", { name: "Send question" }).click();
}

const sentMessage = "Question sent. Only the event team will see it.";
// After a lost reply the phone cannot know whether the question was stored.
const unconfirmedMessage =
  "We couldn't confirm that your question was sent. It's saved on this device. Tap Try again to check.";
// The page asks this site which lecture is open. Only to check an answer that
// may be out of date does it ask the database itself.
const stateRoute = "**/api/lecture/**";
const directStateRoute = "**/rest/v1/rpc/attendee_event_state";

async function storedDraft(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) =>
      name.startsWith("majlis:draft:"),
    );
    return key ? JSON.parse(localStorage.getItem(key) ?? "null") : null;
  });
}

test("shows the open lecture and sends a question only after it is stored", async ({
  page,
}) => {
  await openEvent(page);
  await expect(page.getByText("Knowledge Builder Course 2026")).toBeVisible();
  await expect(
    page.getByText("Understanding Our Deen", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Anonymous. Only the event team sees your question. No account needed.",
    ),
  ).toBeVisible();
  await expectNoAxeViolations(page);
  const body = uniqueQuestion();
  await sendQuestion(page, body);
  await expect(page.getByText(sentMessage)).toBeVisible();
  await expectNoAxeViolations(page);
  const stored = await withDatabase((db) =>
    db.query("select status from public.questions where body = $1", [body]),
  );
  expect(stored.rows).toEqual([{ status: "new" }]);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("majlis:draft:"),
      ),
    ),
  ).toEqual([]);
  await page.getByRole("button", { name: "Ask another question" }).click();
  await expect(questionBox(page)).toHaveValue("");
  await expect(questionBox(page)).toBeFocused();
});

test("too-short questions are refused on the device", async ({ page }) => {
  const sends: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/rpc/submit_question")) sends.push(request.url());
  });
  await openEvent(page);
  await sendQuestion(page, "   Why?   ");
  await expect(
    page.getByText("Questions need at least 10 characters."),
  ).toBeVisible();
  await expect(questionBox(page)).toHaveAttribute("aria-invalid", "true");
  await expectNoAxeViolations(page);
  expect(sends).toEqual([]);
});

test("counter counts characters", async ({ page }) => {
  await openEvent(page);
  await questionBox(page).fill("😀".repeat(3));
  await expect(page.getByText("3 / 1,000")).toBeVisible();
  await expect(questionBox(page)).toHaveAttribute("dir", "auto");
  await questionBox(page).fill("ما هو التوكل؟");
  await expect(page.getByText("13 / 1,000")).toBeVisible();
});

test("an unconfirmed send keeps the draft and retries with the same submission id", async ({
  page,
}) => {
  await openEvent(page);
  // The database stores the question, but the phone never hears back.
  await page.route(
    submitRoute,
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  const body = uniqueQuestion();
  await sendQuestion(page, body);
  await expect(
    page.getByText(unconfirmedMessage),
  ).toBeVisible();
  await expectNoAxeViolations(page);
  await page.reload();
  await expect(questionBox(page)).toHaveValue(body);
  await page.unroute(submitRoute);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(sentMessage)).toBeVisible();
  const stored = await withDatabase((db) =>
    db.query("select count(*)::int as count from public.questions where body = $1", [
      body,
    ]),
  );
  expect(stored.rows).toEqual([{ count: 1 }]);
});

// A published event with one open lecture, used only by the calling test, so
// closing the lecture cannot disturb tests running in other browser projects.
async function withOwnLecture(
  work: (lecture: { path: string; id: string; title: string }) => Promise<void>,
) {
  const eventId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const slug = `closing-${eventId.slice(0, 8)}`;
  const title = `Closing Lecture ${eventId.slice(0, 8)}`;
  await withDatabase(async (db) => {
    await db.query(
      "insert into public.events (id,organisation_id,name,slug,published_at) values ($1,$2,'Closing Practice',$3,now())",
      [eventId, demo.orgA, slug],
    );
    await db.query(
      "insert into public.lecture_sessions (id,organisation_id,event_id,title,status,position) values ($1,$2,$3,$4,'open',1)",
      [id, demo.orgA, eventId, title],
    );
  });
  try {
    await work({ path: `/e/dcl/${slug}`, id, title });
  } finally {
    await withDatabase((db) =>
      db.query("delete from public.events where id=$1", [eventId]),
    );
  }
}

async function closeLecture(page: Page, id: string) {
  await withDatabase((db) =>
    db.query("update public.lecture_sessions set status='closed' where id=$1", [id]),
  );
  // The page checks the lecture again when the connection comes back.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Questions closed", { exact: true })).toBeVisible();
}

// Changes a lecture without prompting the page to check it.
async function setLectureStatus(id: string, status: "open" | "closed") {
  await withDatabase((db) =>
    db.query("update public.lecture_sessions set status=$2 where id=$1", [id, status]),
  );
}
async function storedCount(body: string, sessionId?: string) {
  const result = await withDatabase((db) =>
    db.query(
      "select count(*)::int as count from public.questions where body = $1 and ($2::uuid is null or session_id = $2)",
      [body, sessionId ?? null],
    ),
  );
  return result.rows[0].count as number;
}

test("a send stored just before its lecture closes can still be confirmed", async ({
  page,
}) => {
  await withOwnLecture(async (lecture) => {
    await openEvent(page, lecture.path);
    await expect(page.getByText(lecture.title, { exact: true })).toBeVisible();
    // The database stores the question, but the phone never hears back.
    await page.route(
      submitRoute,
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    const body = uniqueQuestion();
    await sendQuestion(page, body);
    await expect(
      page.getByText(unconfirmedMessage),
    ).toBeVisible();
    await closeLecture(page, lecture.id);
    // The phone cannot know whether the question arrived, so it must not say
    // it wasn't sent, and it must let the attendee ask the server.
    await expect(
      page.getByText(
        `We couldn't confirm that your question reached '${lecture.title}' before it closed. Tap Try again to check.`,
      ),
    ).toBeVisible();
    await expect(page.getByText("so your question wasn't sent")).toHaveCount(0);
    await expectNoAxeViolations(page);
    // While the retry is in flight, no closed message competes with it.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      submitRoute,
      async (route) => {
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("button", { name: "Sending…" })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("has closed")).toHaveCount(0);
    await expect(page.getByText("couldn't confirm")).toHaveCount(0);
    release();
    await expect(page.getByText(sentMessage)).toBeVisible();
    expect(await storedCount(body, lecture.id)).toBe(1);
  });
});

test("a draft the server reports as closed is kept and not sent anywhere", async ({
  page,
}) => {
  await withOwnLecture(async (lecture) => {
    await openEvent(page, lecture.path);
    await expect(page.getByText(lecture.title, { exact: true })).toBeVisible();
    // The request never reaches the database.
    await page.route(submitRoute, (route) => route.abort(), { times: 1 });
    const body = uniqueQuestion();
    await sendQuestion(page, body);
    await expect(
      page.getByText(unconfirmedMessage),
    ).toBeVisible();
    await closeLecture(page, lecture.id);
    // Recorded as they arrive and read afterwards: reading a body takes
    // longer than the page takes to show the reply.
    const replies: Response[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/rpc/submit_question")) replies.push(response);
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(
      page.getByText(
        `'${lecture.title}' has closed, so your question wasn't sent. It's saved on this device.`,
      ),
    ).toBeVisible();
    expect(await Promise.all(replies.map((reply) => reply.json()))).toEqual([
      expect.objectContaining({ result: "session_closed" }),
    ]);
    await expect(questionBox(page)).toHaveValue(body);
    await expect(page.getByRole("button", { name: "Send question" })).toBeDisabled();
    expect(await storedCount(body)).toBe(0);
    await page.reload();
    await expect(questionBox(page)).toHaveValue(body);
    await expect(
      page.getByText(
        `'${lecture.title}' has closed, so your question wasn't sent. It's saved on this device.`,
      ),
    ).toBeVisible();
  });
});

test("a lecture the server reports as closed stays closed until a check succeeds, even after a reload", async ({
  page,
}) => {
  await withOwnLecture(async (lecture) => {
    await openEvent(page, lecture.path);
    await expect(page.getByText(lecture.title, { exact: true })).toBeVisible();
    const body = uniqueQuestion();
    await questionBox(page).fill(body);
    // The lecture closes and every later check fails, so only the server's
    // reply to the send says so.
    await setLectureStatus(lecture.id, "closed");
    await page.route(stateRoute, (route) => route.abort());
    const closedMessage = `'${lecture.title}' has closed, so your question wasn't sent. It's saved on this device.`;
    const send = page.getByRole("button", { name: "Send question" });
    await send.click();
    await expect(page.getByText(closedMessage)).toBeVisible();
    await expect(page.getByText("Questions closed", { exact: true })).toBeVisible();
    await expect(send).toBeDisabled();
    // Editing keeps the draft with its closed lecture.
    const edited = `${body}?`;
    await questionBox(page).fill(edited);
    await expect(page.getByText(closedMessage)).toBeVisible();
    await expect(send).toBeDisabled();
    await expectNoAxeViolations(page);
    // The saved draft remembers it, so a reload whose check fails still
    // knows the lecture closed.
    await page.reload();
    await expect(
      page.getByText("We couldn't check for the current lecture.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(questionBox(page)).toHaveValue(edited);
    await expect(page.getByText(closedMessage)).toBeVisible();
    await expect(send).toBeDisabled();
    expect(await storedCount(body)).toBe(0);
    expect(await storedCount(edited)).toBe(0);
    // A check that succeeds confirms it is still closed.
    await page.unroute(stateRoute);
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByText("Questions closed", { exact: true })).toBeVisible();
    await expect(send).toBeDisabled();
    // Once the lecture reopens, the draft can be sent to it.
    await setLectureStatus(lecture.id, "open");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("Questions open", { exact: true })).toBeVisible();
    await send.click();
    await expect(page.getByText(sentMessage)).toBeVisible();
    expect(await storedCount(edited, lecture.id)).toBe(1);
    expect(await storedDraft(page)).toBeNull();
  });
});

test("a draft refused as closed can be sent once its lecture reopens, even after a reload", async ({
  page,
}) => {
  await withOwnLecture(async (lecture) => {
    await openEvent(page, lecture.path);
    await expect(page.getByText(lecture.title, { exact: true })).toBeVisible();
    const body = uniqueQuestion();
    await questionBox(page).fill(body);
    await setLectureStatus(lecture.id, "closed");
    const closedMessage = `'${lecture.title}' has closed, so your question wasn't sent. It's saved on this device.`;
    const send = page.getByRole("button", { name: "Send question" });
    await send.click();
    await expect(page.getByText(closedMessage)).toBeVisible();
    await expect(page.getByText("Questions closed", { exact: true })).toBeVisible();
    await expect(send).toBeDisabled();
    // A check after the lecture reopens shows it open, and nothing says it
    // closed any more.
    await setLectureStatus(lecture.id, "open");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("Questions open", { exact: true })).toBeVisible();
    await expect(page.getByText(closedMessage)).toHaveCount(0);
    await expect(send).toBeEnabled();
    // So a reload whose check fails does not treat it as closed again.
    await page.route(stateRoute, (route) => route.abort());
    await page.reload();
    await expect(
      page.getByText("We couldn't check for the current lecture.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(questionBox(page)).toHaveValue(body);
    await expect(page.getByText(closedMessage)).toHaveCount(0);
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.getByText(sentMessage)).toBeVisible();
    expect(await storedCount(body, lecture.id)).toBe(1);
  });
});

test("a draft kept from a closed lecture waits for the next one, and can be discarded", async ({
  page,
}) => {
  await withOwnLecture(async (lecture) => {
    await openEvent(page, lecture.path);
    await expect(page.getByText(lecture.title, { exact: true })).toBeVisible();
    const body = uniqueQuestion();
    await questionBox(page).fill(body);
    await closeLecture(page, lecture.id);
    await expect(
      page.getByText(
        `'${lecture.title}' has closed, so your question wasn't sent. It's saved on this device. You can send it when the next lecture opens.`,
        { exact: true },
      ),
    ).toBeVisible();
    // Nothing else is open, so there is nowhere to send it.
    await expect(page.getByRole("button", { name: /^Send to/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send question" })).toBeDisabled();

    // Keeping it changes nothing.
    const discard = page.getByRole("button", { name: "Discard question" });
    await discard.click();
    const confirmation = page.getByRole("dialog", {
      name: "Discard this question?",
    });
    await expect(
      confirmation.getByText(
        "It will be removed from this device and can't be recovered.",
        { exact: true },
      ),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    await confirmation.getByRole("button", { name: "Keep question" }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(discard).toBeFocused();
    await expect(questionBox(page)).toHaveValue(body);

    // Discarding removes it from this device, and it stays gone.
    await discard.click();
    await confirmation
      .getByRole("button", { name: "Discard question" })
      .click();
    // The open dialog hides the page from the accessibility tree, so wait
    // for it to go before looking for the box.
    await expect(confirmation).toHaveCount(0);
    await expect(page.locator("textarea")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Ask the lecturer", exact: true }),
    ).toBeFocused();
    expect(await storedDraft(page)).toBeNull();
    await page.reload();
    await expect(page.getByText("Questions closed", { exact: true })).toBeVisible();
    await expect(questionBox(page)).toHaveCount(0);
    expect(await storedCount(body)).toBe(0);
  });
});

// An event of the test's own with an open lecture and a second one that
// hasn't started.
async function withTwoLectures(
  work: (
    first: { path: string; id: string; title: string },
    second: { id: string; title: string },
  ) => Promise<void>,
) {
  const eventId = crypto.randomUUID();
  const slug = `next-${eventId.slice(0, 8)}`;
  const first = {
    id: crypto.randomUUID(),
    title: `First Lecture ${eventId.slice(0, 8)}`,
  };
  const second = {
    id: crypto.randomUUID(),
    title: `Second Lecture ${eventId.slice(0, 8)}`,
  };
  await withDatabase(async (db) => {
    await db.query(
      "insert into public.events (id,organisation_id,name,slug,published_at) values ($1,$2,'Next Lecture Practice',$3,now())",
      [eventId, demo.orgA, slug],
    );
    await db.query(
      "insert into public.lecture_sessions (id,organisation_id,event_id,title,status,position) values ($1,$3,$4,$5,'open',1),($2,$3,$4,$6,'scheduled',2)",
      [first.id, second.id, demo.orgA, eventId, first.title, second.title],
    );
  });
  try {
    await work({ path: `/e/dcl/${slug}`, ...first }, second);
  } finally {
    await withDatabase((db) =>
      db.query("delete from public.events where id=$1", [eventId]),
    );
  }
}

// The first lecture closes and the second opens; the page checks again.
async function moveToSecondLecture(
  page: Page,
  first: { id: string },
  second: { id: string; title: string },
) {
  await setLectureStatus(first.id, "closed");
  await setLectureStatus(second.id, "open");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(second.title, { exact: true })).toBeVisible();
}

test("an unconfirmed send stays with its lecture when the next one opens, and is stored once", async ({
  page,
}) => {
  await withTwoLectures(async (first, second) => {
    await openEvent(page, first.path);
    await expect(page.getByText(first.title, { exact: true })).toBeVisible();
    // The database stores the question, but the phone never hears back.
    await page.route(
      submitRoute,
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    const body = uniqueQuestion();
    await sendQuestion(page, body);
    await expect(page.getByText(unconfirmedMessage)).toBeVisible();
    await moveToSecondLecture(page, first, second);
    // The question may already be in the first lecture, so only a retry
    // there is offered, never a send to the second.
    await expect(
      page.getByText(
        `We couldn't confirm that your question reached '${first.title}' before it closed. Tap Try again to check.`,
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Send to/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText(sentMessage)).toBeVisible();
    expect(await storedCount(body)).toBe(1);
    expect(await storedCount(body, first.id)).toBe(1);
  });
});

test("an unconfirmed send that never arrived goes to the next lecture only after the attendee taps Send to", async ({
  page,
}) => {
  await withTwoLectures(async (first, second) => {
    await openEvent(page, first.path);
    await expect(page.getByText(first.title, { exact: true })).toBeVisible();
    // The request never reaches the database.
    await page.route(submitRoute, (route) => route.abort(), { times: 1 });
    const body = uniqueQuestion();
    await sendQuestion(page, body);
    await expect(page.getByText(unconfirmedMessage)).toBeVisible();
    await moveToSecondLecture(page, first, second);
    await expect(page.getByRole("button", { name: /^Send to/ })).toHaveCount(0);
    // The retry finds the first lecture closed; only then is the second
    // offered, and nothing goes there until the attendee taps it.
    await page.getByRole("button", { name: "Try again" }).click();
    const sendTo = page.getByRole("button", {
      name: `Send to '${second.title}'`,
    });
    await expect(sendTo).toBeVisible();
    expect(await storedCount(body)).toBe(0);
    await sendTo.click();
    await expect(page.getByText(sentMessage)).toBeVisible();
    expect(await storedCount(body)).toBe(1);
    expect(await storedCount(body, second.id)).toBe(1);
  });
});

test("an edited draft is sent as a new question, not as the failed one", async ({
  page,
}) => {
  await openEvent(page);
  await page.route(
    submitRoute,
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  const first = uniqueQuestion();
  await sendQuestion(page, first);
  await expect(
    page.getByText(unconfirmedMessage),
  ).toBeVisible();
  const edited = uniqueQuestion("Edited: what does the lecturer say about");
  await sendQuestion(page, edited);
  await expect(page.getByText(sentMessage)).toBeVisible();
  const stored = await withDatabase((db) =>
    db.query(
      "select body from public.questions where body = any($1) order by created_at",
      [[first, edited]],
    ),
  );
  expect(stored.rows).toEqual([{ body: first }, { body: edited }]);
});

test("offline keeps the draft", async ({ page, context }) => {
  await openEvent(page);
  await expect(
    page.getByText("Understanding Our Deen", { exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  const body = uniqueQuestion();
  await questionBox(page).fill(body);
  await expect(
    page.getByText(
      "You're offline. Your question is saved on this device and you can send it when you're back online.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send question" }),
  ).toBeDisabled();
  await expectNoAxeViolations(page);
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Send question" })).toBeEnabled();
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText(sentMessage)).toBeVisible();
});

test("the fourth question in five minutes is rate limited and kept", async ({
  page,
}) => {
  await openEvent(page);
  for (let sent = 0; sent < 3; sent++) {
    await sendQuestion(page, uniqueQuestion());
    await expect(page.getByText(sentMessage)).toBeVisible();
    await page.getByRole("button", { name: "Ask another question" }).click();
  }
  const fourth = uniqueQuestion();
  await sendQuestion(page, fourth);
  await expect(
    page.getByText(/Please wait \d+ minutes? before sending another/),
  ).toBeVisible();
  await expect(questionBox(page)).toHaveValue(fourth);
  // The server refused it, so nothing was stored: no "Try again", and the
  // next send gets a new submission ID.
  await expect(page.getByRole("button", { name: "Send question" })).toBeVisible();
  expect(await storedDraft(page)).toMatchObject({
    body: fourth,
    submissionId: null,
    attemptedBody: null,
  });
  await expectNoAxeViolations(page);
});

test("an invalid reply keeps the draft as unsent", async ({ page }) => {
  await openEvent(page);
  await page.route(
    submitRoute,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ result: "invalid" }),
      }),
    { times: 1 },
  );
  const body = uniqueQuestion();
  await sendQuestion(page, body);
  await expect(
    page.getByText(
      "Your question wasn't sent. Questions need 10 to 1,000 characters.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Send question" })).toBeVisible();
  expect(await storedDraft(page)).toMatchObject({
    body,
    submissionId: null,
    attemptedBody: null,
  });
});

test("a saved draft stays visible and sendable while the lecture cannot be checked", async ({
  page,
}) => {
  await openEvent(page);
  await expect(
    page.getByText("Understanding Our Deen", { exact: true }),
  ).toBeVisible();
  const body = uniqueQuestion();
  await questionBox(page).fill(body);
  await page.route(stateRoute, (route) => route.abort());
  await page.reload();
  await expect(
    page.getByText("We couldn't check for the current lecture.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(questionBox(page)).toHaveValue(body);
  await expectNoAxeViolations(page);
  // The draft is tied to its lecture, so the server can still accept it.
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText(sentMessage)).toBeVisible();
  const stored = await withDatabase((db) =>
    db.query("select count(*)::int as count from public.questions where body = $1", [
      body,
    ]),
  );
  expect(stored.rows).toEqual([{ count: 1 }]);
});

// Opens an event with the page's clock stopped, then counts its checks while
// the test moves the clock on, half a minute at a time.
async function checksInFourMinutes(page: Page, path: string, ready: string) {
  // Counted inside the page, because Playwright can report a request a moment
  // after it starts, too late for the waits below to see it.
  await page.addInitScript(() => {
    const counts = { shared: 0, direct: 0, unanswered: 0 };
    const send = window.fetch;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/rpc/attendee_event_state")) counts.direct += 1;
      if (!url.includes("/api/lecture/")) return send(input, init);
      counts.shared += 1;
      counts.unanswered += 1;
      try {
        return await send(input, init);
      } finally {
        counts.unanswered -= 1;
      }
    };
    Object.assign(window, { lectureChecks: counts });
  });
  const counts = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            lectureChecks: { shared: number; direct: number; unanswered: number };
          }
        ).lectureChecks,
    );
  // The page's clock is stopped before it loads, so a slow load can't start a
  // check or time one out. The page needs a few ticks before it appears.
  const start = new Date("2026-12-25T09:00:00Z").getTime();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1_000);
  await page.goto(path);
  await expect(async () => {
    await page.clock.runFor(100);
    await expect(page.getByText(ready, { exact: true })).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 20_000 });
  const whenOpened = await counts();
  expect(whenOpened.shared).toBe(1);
  for (let step = 0; step < 8; step += 1) {
    await page.clock.runFor(30_000);
    // Let a check that has just started finish before the next is due.
    await expect.poll(async () => (await counts()).unanswered).toBe(0);
  }
  const after = await counts();
  expect(after.direct).toBe(0);
  return after.shared - whenOpened.shared;
}

// docs/kbc/load-test.md works out Vercel's monthly requests from these rates.
test("checks every 30 seconds while waiting for a lecture", async ({ page }) => {
  expect(
    await checksInFourMinutes(
      page,
      "/e/dcl/closed-practice",
      "Questions are closed right now.",
    ),
  ).toBe(8);
});

test("checks every 2 minutes while a lecture is open", async ({ page }) => {
  expect(
    await checksInFourMinutes(page, eventPage, "Understanding Our Deen"),
  ).toBe(2);
});

test("an out-of-date answer can't reopen a lecture the server said had closed", async ({
  page,
}) => {
  await withOwnLecture(async (lecture) => {
    await openEvent(page, lecture.path);
    await expect(page.getByText(lecture.title, { exact: true })).toBeVisible();
    const saved = await page.evaluate(async (path) => {
      const reply = await fetch(path.replace("/e/", "/api/lecture/"));
      return reply.text();
    }, lecture.path);
    expect(JSON.parse(saved).session.id).toBe(lecture.id);
    // The lecture closes, but the saved answer still says it is open.
    await setLectureStatus(lecture.id, "closed");
    await page.route(stateRoute, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: saved }),
    );
    const body = uniqueQuestion();
    const confirmed = page.waitForResponse(directStateRoute);
    await sendQuestion(page, body);
    await confirmed;
    const closedMessage = `'${lecture.title}' has closed, so your question wasn't sent. It's saved on this device.`;
    await expect(page.getByText(closedMessage)).toBeVisible();
    await expect(page.getByText("Questions closed", { exact: true })).toBeVisible();
    // Nor after a reload.
    const confirmedAgain = page.waitForResponse(directStateRoute);
    await page.reload();
    await confirmedAgain;
    await expect(page.getByText(closedMessage)).toBeVisible();
    await expect(page.getByRole("button", { name: "Send question" })).toBeDisabled();
    // Once it really reopens, the same answer is right again.
    await setLectureStatus(lecture.id, "open");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("Questions open", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send question" })).toBeEnabled();
    expect(await storedCount(body)).toBe(0);
  });
});

test("a published event with nothing open shows the closed state", async ({
  page,
}) => {
  await openEvent(page, "/e/dcl/closed-practice");
  await expect(page.getByText("Closed Practice")).toBeVisible();
  await expect(page.getByText("Questions are closed right now.")).toBeVisible();
  await expect(
    page.getByText(
      "You can ask during the next lecture. This page updates by itself.",
    ),
  ).toBeVisible();
  await expect(questionBox(page)).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("unknown and unpublished events are not found", async ({ page }) => {
  for (const path of [
    "/e/dcl/missing",
    "/e/other-test/private-event",
    "/e/other/kbc-2026",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(questionBox(page)).toHaveCount(0);
  }
  await expectNoAxeViolations(page);
});

test("question text is shown as typed, never as markup", async ({ page }) => {
  await openEvent(page);
  const body = uniqueQuestion(`<img src=x onerror="window.__x=1"> padding`);
  await questionBox(page).fill(body);
  await expect(questionBox(page)).toHaveValue(body);
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText(sentMessage)).toBeVisible();
  expect(
    await page.evaluate(() => (window as { __x?: number }).__x),
  ).toBeUndefined();
  const stored = await withDatabase((db) =>
    db.query("select count(*)::int as count from public.questions where body = $1", [
      body,
    ]),
  );
  expect(stored.rows).toEqual([{ count: 1 }]);
});

test("the home page explains how to ask and links staff sign-in", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByText("Scan the QR code at your event to ask a question."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Staff sign in" }),
  ).toHaveAttribute("href", "/auth/sign-in");
  await expectNoAxeViolations(page);
});

test("short codes redirect regardless of case", async ({ page }) => {
  for (const code of ["/practice", "/PRACTICE", "/Practice"]) {
    await page.goto(code);
    await expect(page).toHaveURL(/\/e\/dcl\/moderator-practice$/);
    // The event, not a lecture: tests/session-control.spec.ts changes which
    // practice lecture is open while this runs.
    await expect(
      page.getByText("Moderator Practice", { exact: true }),
    ).toBeVisible();
    // The lecture check and Next's link prefetches have finished, so the
    // next navigation doesn't cut them off: WebKit reports a cut-off fetch
    // as a page error.
    await expect(
      page.getByText(/^(Accepting questions|Questions closed)$/),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  for (const code of ["/no-such-code", "/kbc-2026", "/practice-"]) {
    await page.goto(code);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
});

test("the real attendee page has no review navigation", async ({ page }) => {
  for (const path of [eventPage, "/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Preview navigation" }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Previews" })).toHaveCount(0);
  }
  await page.goto("/preview/attendee");
  await expect(page.getByText("Design preview")).toBeVisible();
  const menu = page.getByRole("button", { name: "Previews", exact: true });
  if (await menu.isVisible()) await menu.click();
  await expect(
    page.getByRole("navigation", { name: "Preview navigation" }),
  ).toBeVisible();
});
