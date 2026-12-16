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

/** Throws if Docker's clock is more than CLOCK_TOLERANCE_MS off this computer's. */
function checkDockerClock() {
  const before = Date.now();
  const probe = spawnSync(
    "docker",
    ["run", "--rm", "-i", K6_IMAGE, "run", "--quiet", "--iterations", "1", "-"],
    { input: 'export default () => console.log("now=" + Date.now());', encoding: "utf8" },
  );
  const after = Date.now();
  const match = /now=(\d+)/.exec(`${probe.stdout}${probe.stderr}`);
  if (!match) throw new Error("Couldn't run k6 in Docker. Is Docker running?");
  // The container read its clock between `before` and `after`, so a reading
  // outside that window is clock drift, not start-up time.
  const reading = Number(match[1]);
  const off = reading < before ? reading - before : reading > after ? reading - after : 0;
  if (Math.abs(off) > CLOCK_TOLERANCE_MS)
    throw new Error(
      `Docker's clock is ${off} ms off this computer's, which would skew the times to the moderator screen. Restart Docker (for Colima: colima restart) and try again.`,
    );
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
