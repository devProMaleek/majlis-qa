import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type Route,
  type WebSocketRoute,
} from "@playwright/test";
import { Client } from "pg";
import {
  demo,
  reviewAccounts,
  reviewPassword,
  testBackendConfig,
} from "../scripts/seed-local-backend";
import { expectNoAxeViolations } from "./support/axe";

test.skip(
  !process.env.TEST_SUPABASE_URL,
  "Start and seed the local backend to run the moderator browser tests.",
);
test.setTimeout(60_000);

// Understanding Our Deen: open, in the published KBC 2026 event, and assigned
// to the review moderator.
const moderatorPage = `/staff/sessions/${demo.sessionA}`;
const attendeePage = "/e/dcl/kbc-2026";

// Every body this worker sends, so afterAll removes exactly those rows.
const sentBodies: string[] = [];

test.afterAll(async () => {
  if (!sentBodies.length) return;
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    await db.query("delete from public.questions where body = any($1)", [
      sentBodies,
    ]);
  } finally {
    await db.end();
  }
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

/** A word no other question contains, for searching and cleaning up. */
const token = () => `q${crypto.randomUUID().replaceAll("-", "")}`;

// Sends each body from its own fresh attendee phone (a new device).
async function sendAsAttendee(browser: Browser, ...bodies: string[]) {
  for (const body of bodies) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(attendeePage);
      sentBodies.push(body);
      await page.getByRole("textbox", { name: "Your question" }).fill(body);
      await page.getByRole("button", { name: "Send question" }).click();
      await expect(
        page.getByText("Question sent. Only the event team will see it.", {
          exact: true,
        }),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  }
}

async function signIn(page: Page) {
  await page.goto("/auth/sign-in");
  await page
    .getByRole("textbox", { name: "Email address" })
    .fill(reviewAccounts.moderator);
  await page.getByLabel("Password", { exact: true }).fill(reviewPassword());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/staff$/);
}

async function openModeratorScreen(page: Page, path = moderatorPage) {
  await signIn(page);
  await page.goto(path);
  await expect(connection(page)).toHaveText("Live", { timeout: 10_000 });
}

const realtimeSocket = /\/realtime\/v1\/websocket/;
const pausedNote =
  "Live updates are paused. The list refreshes every 30 seconds.";

const connection = (page: Page) => page.getByTestId("connection-status");
const lastSynced = (page: Page) => page.getByTestId("last-synced");

async function search(page: Page, text: string) {
  await page.getByRole("searchbox", { name: "Search questions" }).fill(text);
}

async function showFilter(page: Page, name: string) {
  await page.getByRole("tab", { name: new RegExp(`^${name}\\b`) }).click();
}

function questionCard(page: Page, text: string) {
  return page
    .getByRole("list", { name: "Questions" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

const isLaptop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

// Phones act on the card itself; laptops open the question in the detail
// panel and act there (FINAL 12:194 and 12:136).
async function actionsFor(page: Page, text: string): Promise<Locator> {
  const card = questionCard(page, text);
  if (!isLaptop(page)) return card;
  await card.getByRole("button", { name: /^Open question/ }).click();
  return page.getByRole("region", { name: "Question details" });
}

const ACTION_LABELS = [
  "Select",
  "Dismiss",
  "Mark answered",
  "Return to queue",
  "Reopen",
  "Restore",
];

async function expectOnlyActions(scope: Locator, allowed: string[]) {
  for (const label of ACTION_LABELS)
    await expect(
      scope.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(allowed.includes(label) ? 1 : 0);
}

test("a new question appears without reloading", async ({ page, browser }) => {
  await openModeratorScreen(page);
  const word = token();
  await search(page, word);
  await expect(
    page.getByText("No questions match your search.", { exact: true }),
  ).toBeVisible();
  await sendAsAttendee(browser, `How should we prepare for Ramadan? ${word}`);
  await expect(questionCard(page, word)).toBeVisible({ timeout: 5_000 });
  await expect(connection(page)).toHaveText("Live");
  await expect(lastSynced(page)).toHaveText(/^Last updated \d\d:\d\d:\d\d$/);
  await expectNoAxeViolations(page);
});

test("select, return, dismiss, restore, answer and reopen follow section 9", async ({
  page,
  browser,
}) => {
  const word = token();
  await sendAsAttendee(browser, `What breaks the fast by mistake? ${word}`);
  await openModeratorScreen(page);
  await search(page, word);
  await showFilter(page, "All");
  const steps: [action: string | null, status: string, allowed: string[]][] = [
    [null, "New", ["Select", "Dismiss"]],
    ["Select", "Selected", ["Mark answered", "Return to queue", "Dismiss"]],
    ["Return to queue", "New", ["Select", "Dismiss"]],
    ["Dismiss", "Dismissed", ["Restore"]],
    ["Restore", "New", ["Select", "Dismiss"]],
    ["Select", "Selected", ["Mark answered", "Return to queue", "Dismiss"]],
    ["Mark answered", "Answered", ["Reopen"]],
    ["Reopen", "Selected", ["Mark answered", "Return to queue", "Dismiss"]],
  ];
  for (const [action, status, allowed] of steps) {
    if (action)
      await (await actionsFor(page, word))
        .getByRole("button", { name: action, exact: true })
        .click();
    await expect(questionCard(page, word)).toContainText(status);
    await expectOnlyActions(await actionsFor(page, word), allowed);
  }
  // The question is listed under its own status, and only there.
  await showFilter(page, "Selected");
  await expect(questionCard(page, word)).toBeVisible();
  await showFilter(page, "New");
  await expect(questionCard(page, word)).toHaveCount(0);
});

test("search finds a question by its text", async ({ page, browser }) => {
  const word = token();
  await sendAsAttendee(browser, `Is it permissible to combine prayers? ${word}`);
  await openModeratorScreen(page);
  await search(page, `  ${word.toUpperCase()} `);
  await expect(questionCard(page, word)).toBeVisible();
  await search(page, `absent${token()}`);
  await expect(
    page.getByText("No questions match your search.", { exact: true }),
  ).toBeVisible();
  await expect(questionCard(page, word)).toHaveCount(0);
});

test("a stale action shows the conflict message and the current state", async ({
  page,
  context,
  browser,
}) => {
  const word = token();
  await sendAsAttendee(browser, `How do we make up missed prayers? ${word}`);
  await openModeratorScreen(page);
  const second = await context.newPage();
  await second.goto(moderatorPage);
  await expect(connection(second)).toHaveText("Live", { timeout: 10_000 });
  for (const screen of [page, second]) await search(screen, word);
  await expect(questionCard(second, word)).toBeVisible();

  // Keep the second page's list stale while the first page selects.
  await second.route("**/rest/v1/questions?*", (route) => route.abort());
  await (await actionsFor(page, word))
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await showFilter(page, "Selected");
  await expect(questionCard(page, word)).toBeVisible();
  // Only once the stale action is on its way may the list refresh again, so
  // no reload (after joining, or a signal) can update it before the click.
  await second.route("**/rest/v1/rpc/transition_question", async (route) => {
    await second.unroute("**/rest/v1/questions?*");
    await route.continue();
  });

  await (await actionsFor(second, word))
    .getByRole("button", { name: "Dismiss", exact: true })
    .click();
  await expect(
    second.getByText(
      "Another moderator changed this question. The list has been refreshed.",
      { exact: true },
    ),
  ).toBeVisible();
  await showFilter(second, "Selected");
  await expect(questionCard(second, word)).toContainText("Selected");
  await second.close();
});

test("after going offline the screen reconciles", async ({
  page,
  context,
  browser,
}) => {
  await openModeratorScreen(page);
  const word = token();
  await search(page, word);
  await context.setOffline(true);
  await expect(connection(page)).toHaveText("Offline");
  await expect(
    page.getByText("Connection interrupted", { exact: true }),
  ).toBeVisible();
  await sendAsAttendee(browser, `Can we pray in our shoes? ${word}`);
  await context.setOffline(false);
  await expect(connection(page)).toHaveText("Live", { timeout: 10_000 });
  await expect(questionCard(page, word)).toBeVisible({ timeout: 10_000 });

  // Waking the phone reloads the list from the database.
  const before = await lastSynced(page).textContent();
  await page.waitForTimeout(1_100); // let the clock pass a second
  const reload = page.waitForRequest(
    (request) =>
      request.method() === "GET" && request.url().includes("/rest/v1/questions?"),
  );
  await page.evaluate(() => {
    const setVisibility = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    setVisibility("hidden");
    setVisibility("visible");
  });
  await reload;
  await expect(lastSynced(page)).not.toHaveText(before ?? "");
});

test("awkward text renders safely and wraps at 320 px", async ({
  page,
  browser,
}) => {
  const word = token();
  const long = `${word}${"x".repeat(1000 - word.length)}`;
  const arabic = `ما حكم الجمع بين الصلاتين في السفر؟ ${word}`;
  const markup = `<b>bold</b><img src=x onerror="window.__xss=1"> ${word}`;
  await sendAsAttendee(browser, long, arabic, markup);
  await openModeratorScreen(page);
  await search(page, word);
  await expect(
    page.getByRole("list", { name: "Questions" }).getByRole("listitem"),
  ).toHaveCount(3);

  for (const card of await questionCard(page, word).all())
    expect(
      await card.evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await expect(
    questionCard(page, "ما حكم").locator('[dir="auto"]', { hasText: "ما حكم" }),
  ).toHaveCount(1);
  const markupCard = questionCard(page, "<b>bold</b>");
  await expect(markupCard).toContainText('<b>bold</b><img src=x onerror="window.__xss=1">');
  await expect(markupCard.locator("b, img")).toHaveCount(0);
  expect(await page.evaluate(() => "__xss" in window)).toBe(false);
});

test("the list loads and actions work while live updates are blocked", async ({
  page,
  browser,
}) => {
  const word = token();
  await sendAsAttendee(browser, `Should we fast on the day of Arafah? ${word}`);
  // A venue network that refuses WebSockets: Realtime never connects.
  await page.routeWebSocket(realtimeSocket, (socket) => socket.close());
  await signIn(page);
  await page.goto(moderatorPage);
  await search(page, word);
  await expect(questionCard(page, word)).toBeVisible({ timeout: 5_000 });
  await expect(connection(page)).toHaveText(/^(Connecting|Reconnecting)…$/);
  await expect(page.getByText(pausedNote, { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await (await actionsFor(page, word))
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await showFilter(page, "Selected");
  await expect(questionCard(page, word)).toContainText("Selected");
});

test("a stalled request does not freeze the list", async ({
  page,
  browser,
}) => {
  const word = token();
  await signIn(page);
  // The first read of the list is never answered, as on a lossy mobile
  // connection; later reads go through.
  let stalled = false;
  await page.route("**/rest/v1/questions?*", async (route) => {
    if (stalled) return route.continue();
    stalled = true;
  });
  await page.goto(moderatorPage);
  await expect(connection(page)).toHaveText("Live", { timeout: 10_000 });
  await search(page, word);
  await sendAsAttendee(browser, `When does the time for Fajr end? ${word}`);
  await expect(questionCard(page, word)).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a dropped connection rejoins and live updates resume", async ({
  page,
  browser,
}) => {
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket(realtimeSocket, (socket) => {
    socket.connectToServer();
    sockets.push(socket);
  });
  await openModeratorScreen(page);
  const word = token();
  await search(page, word);

  // The socket drops, as when a phone sleeps or changes network.
  await sockets.at(-1)?.close();
  await expect(connection(page)).toHaveText("Reconnecting…");
  await expect(connection(page)).toHaveText("Live", { timeout: 15_000 });
  expect(sockets.length).toBeGreaterThan(1);

  // New questions arrive through Realtime again, with no reload prompted by
  // the page becoming visible or the network returning.
  await sendAsAttendee(browser, `Is it permissible to pray sitting down? ${word}`);
  await expect(questionCard(page, word)).toBeVisible({ timeout: 5_000 });
});

test("the newest questions stay listed in a lecture with over 1,000", async ({
  page,
}) => {
  const word = token();
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    // Practice Lecture 1, so the other tests' lecture stays small.
    await db.query(
      `insert into public.questions (organisation_id, event_id, session_id, submission_id, body, created_at)
       select s.organisation_id, s.event_id, s.id, gen_random_uuid(), 'Earlier question ' || g || ' ' || $2,
              now() - interval '2 hours' + g * interval '1 second'
       from public.lecture_sessions s, generate_series(1, 1000) g where s.id = $1`,
      [demo.sessionC1, word],
    );
    await db.query(
      `insert into public.questions (organisation_id, event_id, session_id, submission_id, body)
       select s.organisation_id, s.event_id, s.id, gen_random_uuid(), 'The newest question ' || $2
       from public.lecture_sessions s where s.id = $1`,
      [demo.sessionC1, word],
    );
    await openModeratorScreen(page, `/staff/sessions/${demo.sessionC1}`);
    await search(page, `newest question ${word}`);
    await expect(questionCard(page, word)).toBeVisible();
    await expect(
      page.getByText("Showing the newest 1,000 questions.", { exact: true }),
    ).toBeVisible();
  } finally {
    await db.query("delete from public.questions where body like $1", [
      `%${word}`,
    ]);
    await db.end();
  }
});

test("an action waiting for the database blocks only its own question", async ({
  page,
  browser,
}) => {
  const word = token();
  const first = `${word} first`;
  const second = `${word} second`;
  await sendAsAttendee(
    browser,
    `Is wudu needed to hold a mushaf? ${first}`,
    `Can we pray wearing shoes? ${second}`,
  );
  await openModeratorScreen(page);
  await search(page, word);
  const held: Route[] = [];
  await page.route("**/rest/v1/rpc/transition_question", (route) => {
    held.push(route);
  });
  const select = async (text: string) =>
    (await actionsFor(page, text)).getByRole("button", {
      name: "Select",
      exact: true,
    });

  await (await select(first)).click();
  await expect.poll(() => held.length).toBe(1);
  await (await select(second)).click();
  await expect.poll(() => held.length).toBe(2);
  // The first question's action is still waiting, so it cannot be sent twice.
  await expect(await select(first)).toBeDisabled();

  // The first reply arrives; the second question is still waiting.
  await held[0].continue();
  await expect(questionCard(page, first)).toBeHidden();
  await expect(await select(second)).toBeDisabled();
  await held[1].continue();
  await expect(questionCard(page, second)).toBeHidden();
  await showFilter(page, "Selected");
  for (const text of [first, second])
    await expect(questionCard(page, text)).toBeVisible();
});

test("a change whose reply is lost is not reported as unsaved", async ({
  page,
  browser,
}) => {
  const word = token();
  await sendAsAttendee(browser, `Should the imam recite aloud at Asr? ${word}`);
  await openModeratorScreen(page);
  await search(page, word);
  // The change reaches the database, but its reply never reaches the screen.
  await page.route("**/rest/v1/rpc/transition_question", async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await (await actionsFor(page, word))
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await expect(
    page.getByText(
      "Couldn't confirm the change. Check the question's status before trying again.",
      { exact: true },
    ),
  ).toBeVisible();
  await showFilter(page, "Selected");
  await expect(questionCard(page, word)).toContainText("Selected");
});

test("a refused change does not claim a refresh that failed", async ({
  page,
  browser,
}) => {
  const word = token();
  await sendAsAttendee(browser, `May a traveller join Zuhr and Asr? ${word}`);
  await openModeratorScreen(page);
  await search(page, word);
  await expect(questionCard(page, word)).toBeVisible();
  // From here every read of the list fails, so the screen keeps its old copy
  // while the question changes in the database.
  await page.route("**/rest/v1/questions?*", (route) => route.abort());
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    await db.query(
      "update public.questions set status = 'selected' where body like $1",
      [`%${word}`],
    );
  } finally {
    await db.end();
  }
  await (await actionsFor(page, word))
    .getByRole("button", { name: "Dismiss", exact: true })
    .click();
  // supabase-js retries a failed read three times (1, 2 and 4 s), and the
  // action waits for the read already running plus its own: up to ~14 s.
  await expect(
    page.getByText("Another moderator changed this question.", { exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByText("Couldn't refresh the list. Trying again automatically.", {
      exact: true,
    }),
  ).toBeVisible();
});

async function openReadingMode(page: Page) {
  await page
    .getByRole("button", { name: "Open reading mode", exact: true })
    .click();
  const reader = page.getByRole("dialog", { name: "Reading mode" });
  await expect(reader).toBeVisible();
  return reader;
}

// Other tests select questions in the same lecture, so step through reading
// mode until this one shows.
async function readUntil(reader: Locator, text: string) {
  const body = reader.getByText(text, { exact: true });
  const next = reader.getByRole("button", { name: "Next", exact: true });
  await expect(reader.getByText(/^\d+ of \d+$/)).toBeVisible();
  while (!(await body.isVisible())) {
    await expect(next).toBeEnabled();
    await next.click();
  }
  return body;
}

test("reading mode shows selected questions in large text and marks them answered", async ({
  page,
  browser,
}) => {
  const word = token();
  const first = `What is the best time for dhikr? ${word}`;
  const second = `How do we keep our intentions sincere? ${word}`;
  await sendAsAttendee(browser, first, second);
  await openModeratorScreen(page);
  await search(page, word);
  await showFilter(page, "All");
  for (const body of [first, second]) {
    await (await actionsFor(page, body))
      .getByRole("button", { name: "Select", exact: true })
      .click();
    await expect(questionCard(page, body)).toContainText("Selected");
  }

  const reader = await openReadingMode(page);
  await expect(reader).toHaveAttribute("aria-modal", "true");
  const firstBody = await readUntil(reader, first);
  const size = await firstBody.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );
  expect(size).toBeGreaterThanOrEqual(isLaptop(page) ? 40 : 28);
  await expectNoAxeViolations(page);

  // The arrow keys move between questions.
  await page.keyboard.press("ArrowRight");
  await expect(firstBody).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(firstBody).toBeVisible();

  // Marking it answered moves on to the next selected question, and the
  // keys still work from there.
  const markAnswered = reader.getByRole("button", {
    name: "Mark answered",
    exact: true,
  });
  await markAnswered.click();
  await expect(firstBody).toHaveCount(0);
  await expect(markAnswered).toBeFocused();
  await expect(reader.getByText(/^\d+ of \d+$/)).toBeVisible();
  await reader
    .getByRole("button", { name: "Close reading view", exact: true })
    .click();
  await expect(reader).toHaveCount(0);

  await showFilter(page, "Answered");
  await expect(questionCard(page, first)).toBeVisible();
  await showFilter(page, "Selected");
  await expect(questionCard(page, first)).toHaveCount(0);
  await expect(questionCard(page, second)).toBeVisible();
});

test("Escape closes reading mode and returns focus to the button that opened it", async ({
  page,
}) => {
  // Records the screen wake lock the reading view asks for and gives back.
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { __wakeLock: log });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          log.push("request");
          return {
            released: false,
            release: async () => void log.push("release"),
            addEventListener() {},
            removeEventListener() {},
          };
        },
      },
    });
  });
  const wakeLock = () =>
    page.evaluate(
      () => (window as unknown as { __wakeLock: string[] }).__wakeLock,
    );
  // Practice Lecture 2 has no selected questions.
  await openModeratorScreen(page, `/staff/sessions/${demo.sessionC2}`);
  const opener = page.getByRole("button", {
    name: "Open reading mode",
    exact: true,
  });
  const reader = await openReadingMode(page);
  await expect(reader).toHaveAttribute("aria-modal", "true");
  await expect(
    reader.getByText(
      "No selected questions. Select questions from the list to read them here.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect.poll(wakeLock).toEqual(["request"]);
  // Focus stays inside while it is open.
  for (let step = 0; step < 4; step++) {
    await page.keyboard.press("Tab");
    expect(
      await reader.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(reader).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect.poll(wakeLock).toEqual(["request", "release"]);
});

test("a 1,000-character unbroken question wraps in reading mode at 320 px", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "narrow", "Checks the 320 px layout.");
  const word = token();
  const long = `${word}${"x".repeat(1000 - word.length)}`;
  await sendAsAttendee(browser, long);
  await openModeratorScreen(page);
  await search(page, word);
  await (await actionsFor(page, word))
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await expect(questionCard(page, word)).toHaveCount(0);

  const reader = await openReadingMode(page);
  const body = await readUntil(reader, long);
  // The question, the box that scrolls it and the dialog all fit across: an
  // unwrapped question would scroll sideways inside its box.
  for (const element of [body, body.locator(".."), reader])
    expect(
      await element.evaluate(
        (node) => node.scrollWidth <= node.clientWidth,
      ),
    ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

async function withDatabase<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

// A lecture of its own, open and assigned to the review moderator, holding
// these questions as selected, so no other test's questions show in reading
// mode. It goes with its event afterwards.
async function withOwnLecture(
  selected: string[],
  work: (path: string) => Promise<void>,
) {
  const eventId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  await withDatabase(async (db) => {
    await db.query(
      "insert into public.events (id,organisation_id,name,slug) values ($1,$2,'Reading Practice',$3)",
      [eventId, demo.orgA, `reading-${eventId.slice(0, 8)}`],
    );
    await db.query(
      "insert into public.lecture_sessions (id,organisation_id,event_id,title,status) values ($1,$2,$3,'Reading Practice Lecture','open')",
      [sessionId, demo.orgA, eventId],
    );
    await db.query(
      "insert into public.moderator_assignments (organisation_id,session_id,user_id) select $1,$2,id from auth.users where email = $3",
      [demo.orgA, sessionId, reviewAccounts.moderator],
    );
    for (const [index, body] of selected.entries())
      await db.query(
        "insert into public.questions (organisation_id,event_id,session_id,submission_id,body,status,created_at) values ($1,$2,$3,gen_random_uuid(),$4,'selected',now() + $5 * interval '1 second')",
        [demo.orgA, eventId, sessionId, body, index],
      );
  });
  try {
    await work(`/staff/sessions/${sessionId}`);
  } finally {
    await withDatabase((db) =>
      db.query("delete from public.events where id = $1", [eventId]),
    );
  }
}

const lostReply =
  "Couldn't confirm the change. Check the question's status before trying again.";
const noSelected =
  "No selected questions. Select questions from the list to read them here.";

// Holds each "Mark answered" request until the test lets it go.
async function holdAnswers(page: Page, finish: (route: Route) => Promise<void>) {
  const held: Array<() => void> = [];
  await page.route("**/rest/v1/rpc/transition_question", async (route) => {
    await new Promise<void>((resolve) => held.push(resolve));
    await finish(route);
  });
  return {
    waiting: () => held.length,
    release: () => held.shift()?.(),
  };
}

test("a laptop keeps the open question and its actions in view down a long list", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Checks the laptop layout.");
  await page.setViewportSize({ width: 1280, height: 720 });
  const long = (opening: string) =>
    `${opening} ${"how do we stay patient and grateful in daily life ".repeat(19)}`.trim();
  const short = Array.from({ length: 12 }, (_, n) => `Short question ${n + 1}.`);
  await withOwnLecture(
    [...short, long("First long:"), long("Second long:")],
    async (path) => {
      await openModeratorScreen(page, path);
      await showFilter(page, "Selected");
      const panel = page.getByRole("region", { name: "Question details" });
      const expectInView = async (text: string) => {
        await questionCard(page, text)
          .getByRole("button", { name: /^Open question/ })
          .click();
        await expect(panel.getByText(text)).toBeInViewport();
        for (const name of ["Mark answered", "Return to queue", "Dismiss"])
          await expect(
            panel.getByRole("button", { name, exact: true }),
          ).toBeInViewport({ ratio: 1 });
      };
      await expectInView("Short question 12.");
      await expect(panel).toContainText(
        "Submitted anonymously · Only the event team can view this question.",
      );

      // A long question scrolls inside the panel, above its actions, and the
      // next one starts at the top.
      await expectInView("First long:");
      await panel.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      expect(
        await panel.evaluate((element) => element.scrollTop),
      ).toBeGreaterThan(0);
      await expectNoAxeViolations(page);
      await expectInView("Second long:");
      expect(await panel.evaluate((element) => element.scrollTop)).toBe(0);
    },
  );
});

test("reading mode starts each question at the top", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Checks reading mode once.");
  const long = (opening: string) =>
    `${opening} ${"how do we stay patient and grateful in daily life ".repeat(18)}`.trim();
  await withOwnLecture([long("First:"), long("Second:")], async (path) => {
    await openModeratorScreen(page, path);
    const reader = await openReadingMode(page);
    await expect(reader.getByText("1 of 2", { exact: true })).toBeVisible();
    const scroller = reader.locator("p[dir=auto]").locator("..");
    await scroller.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await reader.getByRole("button", { name: "Next", exact: true }).click();
    await expect(reader.getByText("2 of 2", { exact: true })).toBeVisible();
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);
  });
});

test("a lost reply for the last selected question still shows in reading mode", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Checks reading mode once.");
  const body = `Is it permissible to combine prayers when travelling? ${token()}`;
  await withOwnLecture([body], async (path) => {
    await openModeratorScreen(page, path);
    // The change saves, but its reply never arrives.
    await page.route("**/rest/v1/rpc/transition_question", async (route) => {
      await route.fetch();
      await route.abort();
    });
    const reader = await openReadingMode(page);
    await expect(reader.getByText(body, { exact: true })).toBeVisible();
    await reader
      .getByRole("button", { name: "Mark answered", exact: true })
      .click();
    // The refreshed list no longer has it as selected.
    await expect(reader.getByText(noSelected, { exact: true })).toBeVisible();
    await expect(reader.getByRole("alert")).toHaveText(
      `About 'Is it permissible to combine prayers when travelling?…': ${lostReply}`,
    );
  });
});

test("a failed answer in reading mode says which question it was about", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Checks reading mode once.");
  const word = token();
  const first = `What does sabr mean in hardship? ${word}`;
  const second = `How do we keep our prayers on time? ${word}`;
  await withOwnLecture([first, second], async (path) => {
    await openModeratorScreen(page, path);
    const answers = await holdAnswers(page, (route) => route.abort());
    const reader = await openReadingMode(page);
    await expect(reader.getByText(first, { exact: true })).toBeVisible();
    const markAnswered = reader.getByRole("button", {
      name: "Mark answered",
      exact: true,
    });

    // The first question's reply fails after the moderator has moved on.
    // Until it arrives, no other question can be marked, so only one
    // failure can be waiting to show.
    await markAnswered.click();
    await expect.poll(answers.waiting).toBe(1);
    await reader.getByRole("button", { name: "Next", exact: true }).click();
    await expect(reader.getByText(second, { exact: true })).toBeVisible();
    await expect(markAnswered).toHaveAttribute("aria-disabled", "true");
    answers.release();
    await expect(reader.getByRole("alert")).toHaveText(
      `About 'What does sabr mean in hardship?…': ${lostReply}`,
    );
    await expect(markAnswered).not.toHaveAttribute("aria-disabled");

    // A failure for the question on screen is shown as it is.
    await markAnswered.click();
    await expect.poll(answers.waiting).toBe(1);
    answers.release();
    await expect(reader.getByRole("alert")).toHaveText(lostReply);
  });
});

test("a question marked answered in reading mode stays locked in the list until its reply arrives", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Checks reading mode once.");
  const body = `Can we pray in a moving vehicle? ${token()}`;
  await withOwnLecture([body], async (path) => {
    await openModeratorScreen(page, path);
    const answers = await holdAnswers(page, (route) => route.continue());
    await showFilter(page, "Selected");
    const listButton = questionCard(page, body).getByRole("button", {
      name: "Mark answered",
      exact: true,
    });
    await expect(listButton).toBeEnabled();

    let reader = await openReadingMode(page);
    await reader
      .getByRole("button", { name: "Mark answered", exact: true })
      .click();
    await expect.poll(answers.waiting).toBe(1);
    await reader
      .getByRole("button", { name: "Close reading view", exact: true })
      .click();
    await expect(reader).toHaveCount(0);
    // Still waiting for the reply: neither the list nor reading mode can act
    // on it again.
    await expect(listButton).toBeDisabled();
    reader = await openReadingMode(page);
    await expect(
      reader.getByRole("button", { name: "Mark answered", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");

    answers.release();
    await expect(reader.getByText(noSelected, { exact: true })).toBeVisible();
  });
});

type WakeLockLog = {
  requested: number;
  released: number;
  grants: Array<() => void>;
};

test("reading mode holds one screen wake lock at a time and gives it back", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Checks reading mode once.");
  // Each request waits until the test grants it.
  await page.addInitScript(() => {
    const log: WakeLockLog = { requested: 0, released: 0, grants: [] };
    Object.assign(window, { __wakeLock: log });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: () =>
          new Promise((resolve) => {
            log.requested += 1;
            log.grants.push(() => {
              const sentinel = {
                released: false,
                release: async () => {
                  sentinel.released = true;
                  log.released += 1;
                },
                addEventListener() {},
                removeEventListener() {},
              };
              resolve(sentinel);
            });
          }),
      },
    });
  });
  const wakeLock = () =>
    page.evaluate(() => {
      const log = (window as unknown as { __wakeLock: WakeLockLog })
        .__wakeLock;
      return {
        requested: log.requested,
        released: log.released,
        waiting: log.grants.length,
      };
    });

  await withOwnLecture([], async (path) => {
    await openModeratorScreen(page, path);
    const reader = await openReadingMode(page);
    await expect
      .poll(wakeLock)
      .toEqual({ requested: 1, released: 0, waiting: 1 });
    // The tab comes back into view before the first request is granted.
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await page.evaluate(() => {
      const log = (window as unknown as { __wakeLock: WakeLockLog })
        .__wakeLock;
      for (const grant of log.grants.splice(0)) grant();
    });
    await reader
      .getByRole("button", { name: "Close reading view", exact: true })
      .click();
    await expect(reader).toHaveCount(0);
    await expect
      .poll(wakeLock)
      .toEqual({ requested: 1, released: 1, waiting: 0 });
  });
});
