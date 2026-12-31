import { readFile } from "node:fs/promises";
import { expect, test, type APIResponse, type Page } from "@playwright/test";
import { Client } from "pg";
import {
  demo,
  reviewAccounts,
  reviewPassword,
  testBackendConfig,
} from "../scripts/seed-local-backend";
import { expectNoAxeViolations } from "./support/axe";
import { readXlsx } from "./support/xlsx";

test.skip(
  !process.env.TEST_SUPABASE_URL,
  "Start and seed the local backend to run the question export tests.",
);

// Not this computer's own zone by accident: the file must use the browser's.
test.use({ timezoneId: "Africa/Lagos" });

const xlsxType =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const address = (eventId: string) => `/staff/events/${eventId}/questions`;

test.afterAll(async () => {
  const db = new Client(testBackendConfig().database);
  await db.connect();
  try {
    await db.query("delete from public.question_exports where event_id=$1", [
      demo.eventA,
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

async function login(page: Page, email: string) {
  await page.goto("/auth/sign-in");
  await page.getByRole("textbox", { name: "Email address" }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(reviewPassword());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/staff$/);
}

/** The question column, without the heading. */
async function questionsIn(response: APIResponse) {
  return readXlsx(new Uint8Array(await response.body()))
    .slice(1)
    .map((row) => row[2]);
}

test.describe("download address", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Checks the server, which is the same at every width.",
    );
  });

  test("refuses a visitor who is not signed in", async ({ page }) => {
    const response = await page.request.post(address(demo.eventA), {
      data: { timeZone: "UTC" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(401);
    expect(await response.body()).toHaveLength(0);
    expect(response.headers()["cache-control"]).toContain("no-store");
  });

  test("answers 'not found' for an event the moderator has no lecture in", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    for (const event of [demo.eventB, crypto.randomUUID(), "not-a-uuid"]) {
      const response = await page.request.post(address(event), { data: {} });
      expect(response.status(), event).toBe(404);
      expect(await response.body(), event).toHaveLength(0);
      expect(response.headers()["cache-control"], event).toContain("no-store");
    }
  });

  test("gives a moderator only the assigned lecture's questions", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    const response = await page.request.post(address(demo.eventA), {
      data: { timeZone: "Africa/Lagos" },
    });
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["content-type"]).toBe(xlsxType);
    expect(headers["content-disposition"]).toMatch(
      /^attachment; filename="kbc-2026-questions-\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    expect(headers["cache-control"]).toContain("private");
    expect(headers["cache-control"]).toContain("no-store");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(readXlsx(new Uint8Array(await response.body()))[0]).toEqual([
      "Lecture",
      "Time (Africa/Lagos)",
      "Question",
      "Status",
    ]);
    const questions = await questionsIn(response);
    expect(questions).toContain("Local private question A");
    expect(questions).not.toContain("Local private question A2");
  });

  test("gives an admin every lecture's questions", async ({ page }) => {
    await login(page, reviewAccounts.admin);
    const questions = await questionsIn(
      await page.request.post(address(demo.eventA), { data: {} }),
    );
    expect(questions).toContain("Local private question A");
    expect(questions).toContain("Local private question A2");
  });

  test("gives no file for an event without questions", async ({ page }) => {
    await login(page, reviewAccounts.admin);
    // Closed Practice, which never takes questions.
    const response = await page.request.post(address(demo.eventD), {
      data: {},
    });
    expect(response.status()).toBe(204);
    expect(response.headers()["content-disposition"]).toBeUndefined();
  });

  test("uses UTC when the time zone is missing or unknown", async ({ page }) => {
    await login(page, reviewAccounts.moderator);
    for (const options of [
      {},
      { data: {} },
      { data: { timeZone: "Mars/Olympus" } },
      { data: "not json", headers: { "Content-Type": "application/json" } },
    ]) {
      const response = await page.request.post(address(demo.eventA), options);
      expect(response.status()).toBe(200);
      expect(readXlsx(new Uint8Array(await response.body()))[0][1]).toBe(
        "Time (UTC)",
      );
    }
  });

  test("cannot be opened as a link, so nothing downloads by itself", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    const response = await page.request.get(address(demo.eventA));
    expect(response.status()).toBe(405);
  });
});

test.describe("download button", () => {
  const section = (page: Page) =>
    page.getByRole("region", { name: "Download questions" });
  const eventCard = (page: Page, name: string) =>
    section(page)
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
  const kbc = (page: Page) =>
    eventCard(page, "Knowledge Builder Course 2026");
  const button = (page: Page) =>
    kbc(page).getByRole("button", { name: "Download questions (Excel)" });

  test("offers one file for each event the moderator has a lecture in", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    await expect(section(page).getByRole("listitem")).toHaveCount(2);
    await expect(kbc(page).getByText("1 lecture", { exact: true })).toBeVisible();
    await expect(
      eventCard(page, "Moderator Practice").getByText("2 lectures", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(eventCard(page, "Closed Practice")).toHaveCount(0);
    await expect(section(page)).toContainText(
      "Keep it within the event team, and delete it when you no longer need it.",
    );
    // A screen reader hears which event each button is for.
    await expect(button(page)).toHaveAccessibleDescription(
      "Knowledge Builder Course 2026",
    );
    await expectNoAxeViolations(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

  test("someone without an organisation sees no download section", async ({
    page,
  }) => {
    await login(page, reviewAccounts.outsider);
    await expect(
      page.getByText("No organisation access", { exact: true }),
    ).toBeVisible();
    await expect(section(page)).toHaveCount(0);
  });

  test("saves the Excel file, in the browser's own time zone", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button(page).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      /^kbc-2026-questions-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    const rows = readXlsx(new Uint8Array(await readFile(await download.path())));
    expect(rows[0][1]).toBe("Time (Africa/Lagos)");
    expect(rows.map((row) => row[2])).toContain("Local private question A");
    await expect(kbc(page).getByRole("status")).toHaveText(
      "Downloaded. Look in your downloads.",
    );
    await expectNoAxeViolations(page);
  });

  test("a double tap on a slow connection makes one request and one file", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    let requests = 0;
    let downloads = 0;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    page.on("download", () => (downloads += 1));
    await page.route(`**${address(demo.eventA)}`, async (route) => {
      requests += 1;
      await held;
      await route.continue();
    });
    await button(page).dblclick();
    const working = kbc(page).getByRole("button", { name: "Preparing file…" });
    await expect(working).toBeVisible();
    await working.dispatchEvent("click");
    release();
    await expect(kbc(page).getByRole("status")).toContainText("Downloaded.");
    expect({ requests, downloads }).toEqual({ requests: 1, downloads: 1 });
  });

  test("keeps keyboard focus on the button while the file is prepared", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**${address(demo.eventA)}`, async (route) => {
      await held;
      await route.fulfill({ status: 204 });
    });
    await button(page).focus();
    await page.keyboard.press("Enter");
    await expect(
      kbc(page).getByRole("button", { name: "Preparing file…" }),
    ).toBeFocused();
    release();
    await expect(kbc(page).getByRole("status")).toBeVisible();
    await expect(button(page)).toBeFocused();
  });

  test("says what went wrong, saves nothing, and can be tried again", async ({
    page,
  }) => {
    await login(page, reviewAccounts.moderator);
    let downloads = 0;
    page.on("download", () => (downloads += 1));
    const failed =
      "The file could not be prepared. Check your connection and try again.";
    for (const [reply, role, message] of [
      [{ status: 204 }, "status", "No questions to download yet."],
      [
        { status: 401 },
        "alert",
        "You have been signed out. Sign in again to download.",
      ],
      [{ status: 404 }, "alert", "You no longer have access to this event."],
      [{ status: 500 }, "alert", failed],
      // A hotel or venue Wi-Fi sign-in page answers 200 with its own page.
      [
        { status: 200, contentType: "text/html", body: "<p>Sign in</p>" },
        "alert",
        failed,
      ],
      ["no connection", "alert", failed],
    ] as const) {
      await page.route(`**${address(demo.eventA)}`, (route) =>
        typeof reply === "string" ? route.abort() : route.fulfill(reply),
      );
      await button(page).click();
      await expect(kbc(page).getByRole(role)).toHaveText(message);
      await expect(button(page)).toBeEnabled();
      await page.unroute(`**${address(demo.eventA)}`);
    }
    await expectNoAxeViolations(page);
    expect(downloads).toBe(0);

    await button(page).click();
    await expect(kbc(page).getByRole("status")).toContainText("Downloaded.");
    await expect(kbc(page).getByRole("alert")).toHaveCount(0);
  });
});
