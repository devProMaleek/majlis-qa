import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { k6DockerArgs } from "../../scripts/load/run-attendee-load.mjs";

/** The arguments without the pinned image, which is checked separately. */
function withoutImage(args: string[]) {
  const image = args.find((arg) => arg.startsWith("grafana/k6:"));
  assert.ok(image?.startsWith("grafana/k6:1.8.3@sha256:"));
  return args.filter((arg) => arg !== image);
}

test("k6 reads the script from stdin and writes no summary file by default", () => {
  assert.deepEqual(withoutImage(k6DockerArgs(["SUPABASE_URL", "SESSION_ID"])), [
    "run", "--rm", "-i", "--add-host=host.docker.internal:host-gateway",
    "-e", "SUPABASE_URL", "-e", "SESSION_ID", "run", "-",
  ]);
});

test("a summary file is written through a mounted folder, as this machine's user", () => {
  assert.deepEqual(
    withoutImage(
      k6DockerArgs(["SUPABASE_URL"], {
        file: "/tmp/load/k6-summary.json",
        uid: 1001,
        gid: 118,
      }),
    ),
    [
      "run", "--rm", "-i", "--add-host=host.docker.internal:host-gateway",
      "--user", "1001:118", "-v", "/tmp/load:/summary",
      "-e", "SUPABASE_URL",
      "run", "--summary-export", "/summary/k6-summary.json", "-",
    ],
  );
});

test("a relative summary path is mounted by its absolute folder", () => {
  const args = k6DockerArgs([], { file: "out/k6.json", uid: 1, gid: 1 });
  assert.equal(args[args.indexOf("-v") + 1], `${path.resolve("out")}:/summary`);
  assert.equal(args[args.indexOf("--summary-export") + 1], "/summary/k6.json");
});
