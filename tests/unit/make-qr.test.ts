import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  QR_OPTIONS,
  assertPrintableUrl,
  makeQr,
} from "../../scripts/make-qr";

const eventUrl = "https://majlis-qa.vercel.app/e/dcl/kbc-2026";

test("only the public production address can go on a printed QR code", () => {
  assert.equal(assertPrintableUrl(eventUrl).pathname, "/e/dcl/kbc-2026");
  assert.equal(
    assertPrintableUrl("https://majlis-qa.vercel.app/kbc").pathname,
    "/kbc",
  );
  for (const bad of [
    "http://majlis-qa.vercel.app/e/dcl/kbc-2026",
    "https://majlis-qa-abc123-devpromaleeks-projects.vercel.app/e/dcl/kbc-2026",
    "https://majlis-qa-git-main-devpromaleeks-projects.vercel.app/e/dcl/kbc-2026",
    "https://localhost:3000/e/dcl/kbc-2026",
    "https://127.0.0.1/e/dcl/kbc-2026",
    "https://[::1]/e/dcl/kbc-2026",
    "majlis-qa.vercel.app/e/dcl/kbc-2026",
    "",
  ])
    assert.throws(() => assertPrintableUrl(bad), Error, bad);
});

test("QR codes are large, with room for print damage and a quiet border", () => {
  assert.deepEqual(QR_OPTIONS, {
    errorCorrectionLevel: "Q",
    margin: 4,
    width: 2048,
  });
});

async function withOutDir(work: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "make-qr-"));
  try {
    await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function answering(status: number, seen: { url?: string; redirect?: string }) {
  return async (input: string | URL | Request, init?: RequestInit) => {
    seen.url = String(input);
    seen.redirect = init?.redirect;
    return new Response(null, { status });
  };
}

test("a page that opens without a login becomes SVG and PNG files", async () => {
  await withOutDir(async (dir) => {
    const seen: { url?: string; redirect?: string } = {};
    const files = await makeQr(eventUrl, {
      fetch: answering(200, seen),
      outDir: dir,
    });
    // A redirect is not followed: a Vercel login page answers 200 too.
    assert.deepEqual(seen, { url: eventUrl, redirect: "manual" });
    assert.deepEqual(files, {
      svg: join(dir, "kbc-qr.svg"),
      png: join(dir, "kbc-qr.png"),
    });
    const svg = await readFile(files.svg, "utf8");
    assert.match(svg, /^<svg /);
    const png = await readFile(files.png);
    assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47]);
    // 2,048 pixels wide, as the PNG header records it.
    assert.equal(png.readUInt32BE(16), 2048);
  });
});

test("no files are written for a page that redirects or needs a login", async () => {
  for (const status of [301, 302, 307, 308, 401, 403, 404, 500]) {
    await withOutDir(async (dir) => {
      await assert.rejects(
        makeQr(eventUrl, { fetch: answering(status, {}), outDir: dir }),
        new RegExp(String(status)),
      );
      await assert.rejects(stat(join(dir, "kbc-qr.svg")));
      await assert.rejects(stat(join(dir, "kbc-qr.png")));
    });
  }
});

test("an address that can't be printed is refused before anything is fetched", async () => {
  let fetched = false;
  await assert.rejects(
    makeQr("https://localhost:3000/e/dcl/kbc-2026", {
      fetch: async () => {
        fetched = true;
        return new Response(null, { status: 200 });
      },
      outDir: tmpdir(),
    }),
  );
  assert.equal(fetched, false);
});
