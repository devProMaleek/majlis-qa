import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import {
  demo,
  reviewAccounts,
  reviewPassword,
  testBackendConfig,
} from "../scripts/seed-local-backend";

test.skip(
  !process.env.TEST_SUPABASE_URL,
  "Start and seed the local backend to run the session control browser tests.",
);
test.setTimeout(90_000);
// Both tests change which practice lecture is open, so they run one after
// the other, and only in the mobile project. The hooks below do nothing in
// the other projects, or they could record and "restore" a half-finished
// state while the mobile run is going.
test.describe.configure({ mode: "serial" });
const runsHere = (project: string) => project === "mobile";
test.beforeEach(({}, testInfo) => {
  test.skip(
    !runsHere(testInfo.project.name),
    "Changes which practice lecture is open, so it runs once.",
  );
});

// The Moderator Practice event: Practice Lecture 1 is open in the seed and
// Practice Lecture 2 is not started. The review moderator is assigned to both.
const lectureOne = `/staff/sessions/${demo.sessionC1}`;
const lectureTwo = `/staff/sessions/${demo.sessionC2}`;
const attendeePage = "/e/dcl/moderator-practice";
const practiceLectures = [demo.sessionC1, demo.sessionC2];

let seedStatus = new Map<string, string>();
let sentBody: string | null = null;

async function withDatabase<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

test.beforeAll(async ({}, testInfo) => {
  if (!runsHere(testInfo.project.name)) return;
  seedStatus = await withDatabase(async (db) => {
    const { rows } = await db.query(
      "select id, status from public.lecture_sessions where id = any($1)",
      [practiceLectures],
    );
    return new Map(rows.map((row) => [row.id, row.status]));
  });
});

// Puts the practice lectures back however the test ended. One open lecture
// per event is enforced, so the others are closed before any is reopened.
test.afterAll(async ({}, testInfo) => {
  if (!runsHere(testInfo.project.name)) return;
  await withDatabase(async (db) => {
    const entries = [...seedStatus].sort(([, a], [, b]) =>
      a === "open" ? 1 : b === "open" ? -1 : 0,
    );
    for (const [id, status] of entries)
      await db.query(
        "update public.lecture_sessions set status = $2 where id = $1 and status <> $2",
        [id, status],
      );
    if (sentBody)
      await db.query("delete from public.questions where body = $1", [
        sentBody,
      ]);
  });
});

async function signIn(page: Page) {
  await page.goto("/auth/sign-in");
  await page
    .getByRole("textbox", { name: "Email address" })
    .fill(reviewAccounts.moderator);
  await page.getByLabel("Password", { exact: true }).fill(reviewPassword());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/staff$/);
}

const openButton = (page: Page) =>
  page.getByRole("button", { name: "Open questions", exact: true });
const closeButton = (page: Page) =>
  page.getByRole("button", { name: "Close questions", exact: true });

async function closeQuestions(page: Page, title: string) {
  await closeButton(page).click();
  const confirmation = page.getByRole("dialog", {
    name: `Close questions for '${title}'?`,
  });
  await expect(
    confirmation.getByText(
      "Attendees won't be able to send new questions. Questions already sent stay here.",
      { exact: true },
    ),
  ).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Close questions", exact: true })
    .click();
  await expect(openButton(page)).toBeVisible();
  await expect(page.getByTestId("lecture-status")).toHaveText("Closed");
}

async function openQuestions(page: Page) {
  await openButton(page).click();
  await expect(closeButton(page)).toBeVisible();
  await expect(page.getByTestId("lecture-status")).toHaveText("Open");
}

async function questionCount(body: string) {
  return withDatabase(async (db) => {
    const { rows } = await db.query(
      "select count(*)::int as n from public.questions where body = $1",
      [body],
    );
    return rows[0].n as number;
  });
}

test("question time moves to the next lecture, and an unsent question moves only when the attendee chooses", async ({
  browser,
  page,
}) => {
  const body = `Practice question q${crypto.randomUUID().replaceAll("-", "")}`;
  sentBody = body;

  // 1. Practice Lecture 1 is open.
  await signIn(page);
  await page.goto(lectureOne);
  await expect(openButton(page).or(closeButton(page))).toBeVisible();
  if (await openButton(page).isVisible()) await openQuestions(page);
  await expect(closeButton(page)).toBeVisible();

  // 2. A second lecture cannot open while the first is open.
  await page.goto(lectureTwo);
  await openButton(page).click();
  await expect(
    page.getByText(
      "'Practice Lecture 1' is still open. Close it first, or ask the admin.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(openButton(page)).toBeVisible();

  // 3. An attendee types a question for Lecture 1 and doesn't send it.
  const attendeeContext = await browser.newContext();
  try {
    const attendee = await attendeeContext.newPage();
    await attendee.goto(attendeePage);
    await expect(
      attendee.getByText("Practice Lecture 1", { exact: true }),
    ).toBeVisible();
    await attendee.getByRole("textbox", { name: "Your question" }).fill(body);

    // 4. The moderator closes Lecture 1 and opens Lecture 2.
    await page.goto(lectureOne);
    await closeQuestions(page, "Practice Lecture 1");
    await page.goto(lectureTwo);
    await openQuestions(page);
    await expect(page.getByTestId("connection-status")).toHaveText("Live", {
      timeout: 10_000,
    });

    // 5. The attendee's page catches up. Nothing is sent by itself.
    await attendee.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      attendee.getByText(
        "'Practice Lecture 1' has closed, so your question wasn't sent. It's saved on this device.",
        { exact: true },
      ),
    ).toBeVisible();
    const sendToNext = attendee.getByRole("button", {
      name: "Send to 'Practice Lecture 2'",
      exact: true,
    });
    await expect(sendToNext).toBeVisible();
    await expect(
      attendee.getByRole("textbox", { name: "Your question" }),
    ).toHaveValue(body);
    const moderatorList = page.getByRole("list", { name: "Questions" });
    await expect(page.getByText("Loading questions…")).toHaveCount(0);
    await expect(moderatorList.getByText(body)).toHaveCount(0);
    expect(await questionCount(body)).toBe(0);

    // 6. One tap sends it to the lecture the button names.
    await sendToNext.click();
    await expect(
      attendee.getByText("Question sent. Only the moderators will see it.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(moderatorList.getByText(body)).toBeVisible({ timeout: 5_000 });
    expect(await questionCount(body)).toBe(1);
  } finally {
    await attendeeContext.close();
  }

  // 7. Restore: Lecture 1 open again.
  await closeQuestions(page, "Practice Lecture 2");
  await page.goto(lectureOne);
  await openQuestions(page);
});

test("a close from an out-of-date screen is refused, and a lecture changed elsewhere shows up", async ({
  page,
}) => {
  await signIn(page);
  // The screen reads the lecture as soon as it shows. If that read finished
  // after the change below, the screen would already hold the new revision
  // and the close would go through, so wait for it first.
  const firstRead = page.waitForResponse((response) =>
    response.url().includes("/rest/v1/lecture_sessions"),
  );
  await page.goto(lectureOne);
  await firstRead;
  await expect(closeButton(page)).toBeVisible();

  // Someone else changes the lecture (its revision moves on), so this
  // screen's close is refused and the lecture is read again.
  await withDatabase((db) =>
    db.query(
      "update public.lecture_sessions set status = status where id = $1",
      [demo.sessionC1],
    ),
  );
  await closeButton(page).click();
  await page
    .getByRole("dialog", { name: "Close questions for 'Practice Lecture 1'?" })
    .getByRole("button", { name: "Close questions", exact: true })
    .click();
  await expect(
    page.getByText(
      "This lecture was changed by someone else. It has been refreshed.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByTestId("lecture-status")).toHaveText("Open");
  // The refreshed lecture can be closed.
  await closeQuestions(page, "Practice Lecture 1");

  // Opened elsewhere: the screen shows it once it reads the lecture again.
  await withDatabase((db) =>
    db.query(
      "update public.lecture_sessions set status = 'open' where id = $1",
      [demo.sessionC1],
    ),
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(page.getByTestId("lecture-status")).toHaveText("Open");
  await expect(closeButton(page)).toBeVisible();
});

test("a lecture changed while the moderator was on another page shows its status on return", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(lectureOne);
  await expect(closeButton(page)).toBeVisible();
  await page.getByRole("link", { name: "All lectures", exact: true }).click();
  await expect(page).toHaveURL(/\/staff$/);
  await withDatabase((db) =>
    db.query(
      "update public.lecture_sessions set status = 'closed' where id = $1",
      [demo.sessionC1],
    ),
  );
  await page.locator(`a[href="${lectureOne}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${lectureOne}$`));
  // Well before the 30-second refresh. Next keeps the lecture list in the
  // page, hidden, so only the visible page is checked.
  await expect(
    page.getByRole("main").getByTestId("lecture-status"),
  ).toHaveText("Closed", { timeout: 5_000 });
  await expect(openButton(page)).toBeVisible();
  await withDatabase((db) =>
    db.query(
      "update public.lecture_sessions set status = 'open' where id = $1",
      [demo.sessionC1],
    ),
  );
});

test("a double tap on the close confirmation closes once, without a false conflict", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(lectureOne);
  await expect(closeButton(page)).toBeVisible();
  const sent: string[] = [];
  const finished: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/rpc/set_session_status"))
      sent.push(request.url());
  });
  page.on("requestfinished", (request) => {
    if (request.url().includes("/rpc/set_session_status"))
      finished.push(request.url());
  });
  await closeButton(page).click();
  await page
    .getByRole("dialog", { name: "Close questions for 'Practice Lecture 1'?" })
    .getByRole("button", { name: "Close questions", exact: true })
    .dblclick();
  await expect(page.getByTestId("lecture-status")).toHaveText("Closed");
  await expect.poll(() => finished.length).toBe(sent.length);
  expect(sent).toHaveLength(1);
  await expect(
    page.getByText("This lecture was changed by someone else.", {
      exact: false,
    }),
  ).toHaveCount(0);
});
