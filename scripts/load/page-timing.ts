// How soon the attendee page is usable on a slow mobile connection.
//
//   npm run load:page -- <url> [--runs 5] [--text "<visible text>"]
//
// Opens the page in Chromium on a phone-sized screen, throttled to
// 1.6 Mbps down, 750 kbps up and 300 ms round trips, each run with an empty
// cache. A run ends when the open lecture is shown ("Now speaking") and the
// "Your question" box can be typed in; with --text, when that text is
// visible instead (for a page with no question box, such as /). Fails if the
// median run takes more than 5 seconds. A protected preview's bypass token
// is read from LOAD_BYPASS_TOKEN. See docs/kbc/load-test.md.
import { chromium, devices } from "@playwright/test";
import { parseArgs } from "node:util";

const SLOW_MOBILE = {
  offline: false,
  latency: 300,
  // Chromium takes bytes per second.
  downloadThroughput: 1_600_000 / 8,
  uploadThroughput: 750_000 / 8,
};
const MEDIAN_LIMIT_MS = 5_000;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      runs: { type: "string", default: "5" },
      text: { type: "string" },
      timeout: { type: "string", default: "30000" },
    },
  });
  const [url] = positionals;
  if (!url) throw new Error("Pass the page address.");
  const runs = Number(values.runs);
  const timeout = Number(values.timeout);
  if (!Number.isInteger(runs) || runs < 1)
    throw new Error(`--runs must be a whole number of at least 1, not "${values.runs}".`);
  if (!Number.isInteger(timeout) || timeout < 1)
    throw new Error(`--timeout must be a whole number of milliseconds, not "${values.timeout}".`);
  const bypass = process.env.LOAD_BYPASS_TOKEN;

  const browser = await chromium.launch();
  const times: number[] = [];
  try {
    for (let run = 1; run <= runs; run++) {
      const context = await browser.newContext(devices["Pixel 7"]);
      // Only the page's own site gets the bypass token: sent to the Supabase
      // API as well, it would fail the browser's cross-site checks.
      if (bypass) {
        const origin = new URL(url).origin;
        await context.route(
          (requestUrl) => requestUrl.origin === origin,
          (route) =>
            route.continue({
              headers: {
                ...route.request().headers(),
                "x-vercel-protection-bypass": bypass,
              },
            }),
        );
      }
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", SLOW_MOBILE);

      const start = performance.now();
      const response = await page.goto(url, { waitUntil: "commit", timeout });
      if (response?.status() !== 200)
        throw new Error(`${url} answered ${response?.status()}, not 200.`);
      let shown: string;
      try {
        if (values.text) {
          await page.getByText(values.text).first().waitFor({ timeout });
          shown = values.text;
        } else {
          const title = page
            .getByText("Now speaking", { exact: true })
            .locator("xpath=following-sibling::h2[1]");
          await title.waitFor({ timeout });
          await page
            .getByRole("textbox", { name: "Your question", disabled: false })
            .waitFor({ timeout });
          shown = await title.innerText();
        }
      } catch {
        // A missing event also answers 200, so this is where a wrong address
        // or a closed lecture shows up.
        throw new Error(
          values.text
            ? `"${values.text}" didn't appear within ${timeout} ms.`
            : `No open lecture with a usable question box within ${timeout} ms. Is the address right, and is a lecture open?`,
        );
      }
      const elapsed = Math.round(performance.now() - start);
      times.push(elapsed);
      console.log(`Run ${run}: ${elapsed} ms (${shown})`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (times.length !== runs)
    throw new Error(`Only ${times.length} of ${runs} runs were measured.`);
  const middle = median(times);
  console.log(`Median: ${middle} ms over ${runs} runs (limit ${MEDIAN_LIMIT_MS} ms)`);
  if (middle > MEDIAN_LIMIT_MS) {
    console.error("FAIL: the page is too slow on a slow mobile connection.");
    process.exitCode = 1;
  } else console.log("PASS");
}

if (process.argv[1]?.endsWith("page-timing.ts"))
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
