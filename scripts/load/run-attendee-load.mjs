// Runs scripts/load/attendee-load.js in the pinned k6 image against staging
// (or the local stack), with the Data API URL and publishable key taken from
// the env file, so they are never typed or shown. See docs/kbc/load-test.md.
//
//   npm run load:attendee -- --session <id> --org <slug> --event <slug>
//     [--page-url <preview event page>] [--scale 1]
//     [--ramp-seconds 120] [--poll-minutes 10] [--summary-file <path>]
//
// --summary-file saves k6's end-of-test summary as JSON there, so a later
// step can read how many questions k6 confirmed (questions_accepted).
//
// A protected preview's bypass token is read from LOAD_BYPASS_TOKEN, never
// from the command line. Production is refused: load tests never run there.
import { spawn, spawnSync } from "node:child_process";
import dgram from "node:dgram";
import { lookup } from "node:dns/promises";
import { createReadStream, existsSync, rmSync } from "node:fs";
import path from "node:path";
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
// When k6 runs on another machine (a GitHub runner), its send times and
// load:latency's receive times come from two clocks. Each machine checks its
// own against the same time server: within half the tolerance of it, the two
// are within the tolerance of each other.
const TIME_SERVER = "time.google.com";
const TIME_SERVER_TOLERANCE_MS = CLOCK_TOLERANCE_MS / 2;
// Seconds between the NTP epoch (1900) and the Unix epoch (1970).
const NTP_UNIX_EPOCH_S = 2_208_988_800;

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

/**
 * The transmit time of an (S)NTP server's reply, in Unix milliseconds, or
 * undefined if `reply` isn't a usable one: too short, not from a server, a
 * refusal (stratum 0) or from a server that isn't synced (stratum 16).
 */
export function parseNtpTime(reply) {
  if (reply.length < 48) return undefined;
  const mode = reply[0] & 0b111;
  const stratum = reply[1];
  if (mode !== 4 || stratum < 1 || stratum > 15) return undefined;
  const seconds = reply.readUInt32BE(40);
  if (seconds === 0) return undefined;
  const fraction = reply.readUInt32BE(44) / 2 ** 32;
  return (seconds - NTP_UNIX_EPOCH_S) * 1_000 + Math.round(fraction * 1_000);
}

/** Asks the time server at `address` once: its time, bracketed by this machine's. */
function askTimeServer(address, timeoutMs = 3_000) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    let finished = false;
    const finish = (sample) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.close();
      resolve(sample);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    socket.on("error", () => finish(undefined));
    const request = Buffer.alloc(48);
    request[0] = (4 << 3) | 3; // version 4, client
    const before = Date.now();
    socket.on("message", (reply) => {
      const after = Date.now();
      const reading = parseNtpTime(reply);
      finish(reading === undefined ? undefined : { before, after, reading });
    });
    socket.send(request, 123, address, (error) => {
      if (error) finish(undefined);
    });
  });
}

/**
 * Throws unless this machine's clock is within TIME_SERVER_TOLERANCE_MS of
 * the time server's; returns its offset in milliseconds (positive if ahead).
 */
export async function checkTimeServerClock() {
  let address;
  try {
    ({ address } = await lookup(TIME_SERVER, { family: 4 }));
  } catch {
    throw new Error(`Couldn't look up the time server ${TIME_SERVER}. Check the connection and try again.`);
  }
  let answered = false;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const sample = await askTimeServer(address);
    if (!sample) continue;
    answered = true;
    // judgeClockSample gives the server's offset from this machine.
    const { verdict, offsetMs } = judgeClockSample(sample, TIME_SERVER_TOLERANCE_MS);
    const ahead = -offsetMs;
    if (verdict === "agrees") return ahead;
    if (verdict === "off")
      throw new Error(
        `This machine's clock is about ${Math.abs(ahead)} ms ${ahead > 0 ? "ahead of" : "behind"} ${TIME_SERVER}, more than the ${TIME_SERVER_TOLERANCE_MS} ms the times to the moderator screen allow. Set the clock automatically, then try again.`,
      );
  }
  throw new Error(
    answered
      ? `Couldn't confirm that this machine's clock is within ${TIME_SERVER_TOLERANCE_MS} ms of ${TIME_SERVER}: it answered too slowly. Try again.`
      : `${TIME_SERVER} didn't answer. Time servers use UDP port 123; check that the network allows it, then try again.`,
  );
}

/** Prints this machine's offset from the time server, or throws (see above). */
export async function reportTimeServerClock() {
  const ahead = await checkTimeServerClock();
  console.log(
    `This machine's clock is ${Math.abs(ahead)} ms ${ahead >= 0 ? "ahead of" : "behind"} ${TIME_SERVER} (limit ${TIME_SERVER_TOLERANCE_MS} ms).`,
  );
}

/**
 * The `docker` arguments that run k6 on the script it reads from stdin,
 * passing the named environment variables through. With a summary file, its
 * folder is mounted and k6 runs as this machine's user: the image's own user
 * can't write to a GitHub runner's folders, and k6 still exits 0 when it
 * can't save the summary.
 */
export function k6DockerArgs(envNames, summary) {
  const args = ["run", "--rm", "-i", "--add-host=host.docker.internal:host-gateway"];
  const k6 = ["run"];
  if (summary) {
    const file = path.resolve(summary.file);
    args.push("--user", `${summary.uid}:${summary.gid}`, "-v", `${path.dirname(file)}:/summary`);
    k6.push("--summary-export", `/summary/${path.basename(file)}`);
  }
  return [...args, ...envNames.flatMap((name) => ["-e", name]), K6_IMAGE, ...k6, "-"];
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

async function main() {
  const { values } = parseArgs({
    options: {
      session: { type: "string" },
      org: { type: "string" },
      event: { type: "string" },
      "page-url": { type: "string" },
      scale: { type: "string", default: "1" },
      "ramp-seconds": { type: "string", default: "120" },
      "poll-minutes": { type: "string", default: "10" },
      "summary-file": { type: "string" },
    },
  });
  if (!values.session || !values.org || !values.event)
    throw new Error("Pass --session, --org and --event.");
  const target = resolveTestTarget();
  if (!process.env.TEST_SUPABASE_URL || !process.env.TEST_SUPABASE_KEY)
    throw new Error("The test environment is missing. Run staging:env (or backend:env) first.");
  const url = assertTestApiUrl(target, process.env.TEST_SUPABASE_URL);
  const pageUrl = values["page-url"] ? assertLoadablePage(values["page-url"]) : "";
  await reportTimeServerClock();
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
  // An old summary must not stand in for this run's.
  const summaryFile = values["summary-file"];
  if (summaryFile) rmSync(summaryFile, { force: true });
  console.log(
    `k6 against the ${target} Data API, lecture ${values.session}, scale ${values.scale}.`,
  );
  const k6 = spawn(
    "docker",
    k6DockerArgs(
      Object.keys(passed),
      summaryFile && { file: summaryFile, uid: process.getuid(), gid: process.getgid() },
    ),
    { env: { ...process.env, ...passed }, stdio: ["pipe", "inherit", "inherit"] },
  );
  createReadStream(new URL("./attendee-load.js", import.meta.url)).pipe(k6.stdin);
  k6.on("exit", (code) => {
    // k6 exits 99 when a threshold is crossed.
    if (code === 0 && summaryFile && !existsSync(summaryFile)) {
      console.error(`FAIL: k6 didn't write its summary to ${summaryFile}.`);
      process.exitCode = 1;
      return;
    }
    if (code === 0) console.log("PASS");
    else if (code === 99) console.error("FAIL: a threshold was crossed (marked ✗ above).");
    else console.error(`FAIL: k6 stopped with exit code ${code}.`);
    process.exitCode = code ?? 1;
  });
}

if (process.argv[1]?.endsWith("run-attendee-load.mjs")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
