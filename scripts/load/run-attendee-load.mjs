// Runs scripts/load/attendee-load.js in the pinned k6 image against staging
// (or the local stack), with the Data API URL and publishable key taken from
// the env file, so they are never typed or shown. See docs/kbc/load-test.md.
//
//   npm run load:attendee -- --session <id> --org <slug> --event <slug>
//     [--page-url <preview event page>] [--scale 1]
//     [--ramp-seconds 120] [--poll-minutes 10]
//
// A protected preview's bypass token is read from LOAD_BYPASS_TOKEN, never
// from the command line. Production is refused: load tests never run there.
import { spawn, spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { parseArgs } from "node:util";
import { assertTestApiUrl, resolveTestTarget } from "../test-target.mjs";

const K6_IMAGE =
  "grafana/k6:1.8.3@sha256:2cd9cd09e4119340a122aaf06f30cf3009c19db23b87954909fba0d3eda58e08";
// A production build also gets "majlis-qa-<hash>-…" addresses that look like
// a preview's, so only a branch alias (which never points at a production
// build, unless the branch is main) or this computer is accepted.
const PREVIEW_BRANCH_HOST =
  /^majlis-qa-git-(?!main-)[a-z0-9-]+-devpromaleeks-projects\.vercel\.app$/;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
// k6 stamps each question with the container's clock, and load:latency
// compares that with this computer's, so the two must agree. Docker's virtual
// machine (Colima, Docker Desktop) can drift after the computer sleeps.
const CLOCK_TOLERANCE_MS = 250;

// The local stack listens on this computer, which a container reaches by name.
const forDocker = (url) =>
  url.replace(/^http:\/\/(127\.0\.0\.1|localhost)(?=[:/]|$)/, "http://host.docker.internal");

/** The page URL, if one may be put under load; otherwise throws. */
function assertLoadablePage(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("--page-url is not a valid address.");
  }
  if (LOCAL_HOSTS.has(url.hostname) || PREVIEW_BRANCH_HOST.test(url.hostname))
    return url.href;
  throw new Error(
    "Load tests never run against production. Pass a branch preview's address (https://majlis-qa-git-<branch>-devpromaleeks-projects.vercel.app/…) or a local one.",
  );
}

/**
 * A time printed by busybox `stat -c %y` ("2026-12-16 10:17:19.859387098
 * +0000"), in milliseconds; undefined if it isn't one. Busybox `date` has no
 * milliseconds, but a file's modification time does.
 */
export function parseStatTime(text) {
  const match =
    /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\.(\d{3})\d* ([+-]\d{2})(\d{2})/.exec(text);
  if (!match) return undefined;
  const [, day, time, ms, zoneHours, zoneMinutes] = match;
  return Date.parse(`${day}T${time}.${ms}${zoneHours}:${zoneMinutes}`);
}

/**
 * Judges a container clock `reading` taken between `before` and `after` on
 * this computer's clock. The container's offset is then somewhere between
 * reading - after and reading - before: "agrees" only if all of that range
 * is within the tolerance, "off" if none of it is, otherwise "unclear".
 */
export function judgeClockSample({ before, after, reading }, toleranceMs = CLOCK_TOLERANCE_MS) {
  const low = reading - after;
  const high = reading - before;
  const offsetMs = Math.round((low + high) / 2);
  if (low > toleranceMs || high < -toleranceMs) return { verdict: "off", offsetMs };
  if (Math.max(Math.abs(low), Math.abs(high)) <= toleranceMs) return { verdict: "agrees", offsetMs };
  return { verdict: "unclear", offsetMs };
}

/** Throws unless Docker's clock is within CLOCK_TOLERANCE_MS of this computer's. */
function checkDockerClock() {
  // Starting a container takes a second or more, too long to bracket a
  // reading, so the readings come from one that is already running.
  const started = spawnSync(
    "docker",
    ["run", "-d", "--rm", "--entrypoint", "sleep", K6_IMAGE, "60"],
    { encoding: "utf8" },
  );
  const id = started.stdout?.trim();
  if (started.status !== 0 || !id) throw new Error("Couldn't run k6 in Docker. Is Docker running?");
  try {
    for (let attempt = 1; attempt <= 5; attempt++) {
      const before = Date.now();
      const probe = spawnSync(
        "docker",
        ["exec", id, "sh", "-c", "touch /tmp/now && stat -c %y /tmp/now"],
        { encoding: "utf8" },
      );
      const after = Date.now();
      const reading = parseStatTime(probe.stdout ?? "");
      if (reading === undefined) continue;
      const { verdict, offsetMs } = judgeClockSample({ before, after, reading });
      if (verdict === "agrees") return;
      if (verdict === "off")
        throw new Error(
          `Docker's clock is about ${offsetMs} ms off this computer's, which would skew the times to the moderator screen. Restart Docker (for Colima: colima restart) and try again.`,
        );
    }
    throw new Error(
      `Couldn't confirm that Docker's clock is within ${CLOCK_TOLERANCE_MS} ms of this computer's: Docker answered too slowly. Try again, or restart Docker (for Colima: colima restart).`,
    );
  } finally {
    spawnSync("docker", ["rm", "-f", id], { stdio: "ignore" });
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      session: { type: "string" },
      org: { type: "string" },
      event: { type: "string" },
      "page-url": { type: "string" },
      scale: { type: "string", default: "1" },
      "ramp-seconds": { type: "string", default: "120" },
      "poll-minutes": { type: "string", default: "10" },
    },
  });
  if (!values.session || !values.org || !values.event)
    throw new Error("Pass --session, --org and --event.");
  const target = resolveTestTarget();
  if (!process.env.TEST_SUPABASE_URL || !process.env.TEST_SUPABASE_KEY)
    throw new Error("The test environment is missing. Run staging:env (or backend:env) first.");
  const url = assertTestApiUrl(target, process.env.TEST_SUPABASE_URL);
  const pageUrl = values["page-url"] ? assertLoadablePage(values["page-url"]) : "";
  checkDockerClock();

  // Values go through the environment, not the command line, so the key and
  // the bypass token never appear in a process list.
  const passed = {
    SUPABASE_URL: forDocker(url),
    SUPABASE_KEY: process.env.TEST_SUPABASE_KEY,
    SESSION_ID: values.session,
    ORG_SLUG: values.org,
    EVENT_SLUG: values.event,
    PAGE_URL: pageUrl && forDocker(pageUrl),
    BYPASS_TOKEN: process.env.LOAD_BYPASS_TOKEN ?? "",
    SCALE: values.scale,
    RAMP_SECONDS: values["ramp-seconds"],
    POLL_MINUTES: values["poll-minutes"],
  };
  console.log(
    `k6 against the ${target} Data API, lecture ${values.session}, scale ${values.scale}.`,
  );
  const k6 = spawn(
    "docker",
    [
      "run", "--rm", "-i",
      "--add-host=host.docker.internal:host-gateway",
      ...Object.keys(passed).flatMap((name) => ["-e", name]),
      K6_IMAGE, "run", "-",
    ],
    { env: { ...process.env, ...passed }, stdio: ["pipe", "inherit", "inherit"] },
  );
  createReadStream(new URL("./attendee-load.js", import.meta.url)).pipe(k6.stdin);
  k6.on("exit", (code) => {
    // k6 exits 99 when a threshold is crossed.
    if (code === 0) console.log("PASS");
    else if (code === 99) console.error("FAIL: a threshold was crossed (marked ✗ above).");
    else console.error(`FAIL: k6 stopped with exit code ${code}.`);
    process.exitCode = code ?? 1;
  });
}

if (process.argv[1]?.endsWith("run-attendee-load.mjs")) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
