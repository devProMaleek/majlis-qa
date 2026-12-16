// Print-ready QR code files for the event page.
//
//   npm run qr -- https://majlis-qa.vercel.app/e/dcl/kbc-2026
//
// Writes artifacts/qr/kbc-qr.svg and artifacts/qr/kbc-qr.png, but only for
// the public production address, and only after the page has answered 200
// without a redirect: a protected deployment redirects to the Vercel login,
// and a code printed for it would fail on every attendee's phone.
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import QRCode from "qrcode";

// Q recovers about a quarter of the code, enough for a creased or scuffed
// print; four modules of border is the quiet zone scanners need.
export const QR_OPTIONS = {
  errorCorrectionLevel: "Q",
  margin: 4,
  width: 2048,
} as const;

const PRODUCTION_HOST = "majlis-qa.vercel.app";

// URL parsing already writes 127.1 or 2130706433 as 127.0.0.1, and IPv6 in
// its short form, so these cover every way of writing this computer.
function isLocalHost(host: string): boolean {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    /^127\.\d+\.\d+\.\d+$/.test(host) ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host === "[::]" ||
    host.startsWith("[::ffff:7f")
  );
}

/** The URL, parsed, if it can go on printed material; otherwise throws. */
export function assertPrintableUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Not a full address: "${url}". Start it with https://.`);
  }
  if (parsed.protocol !== "https:")
    throw new Error(`Use an https address, not ${parsed.protocol}`);
  // "majlis-qa.vercel.app." is the same host as without the final dot.
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  parsed.hostname = host;
  if (isLocalHost(host))
    throw new Error(`${host} only works on this computer.`);
  // Preview deployments sit behind the Vercel login.
  if (host.endsWith(".vercel.app") && host !== PRODUCTION_HOST)
    throw new Error(`${host} is a preview address; use ${PRODUCTION_HOST}.`);
  return parsed;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Checks that the page opens without a login, then writes the SVG and PNG.
 * Returns the paths written.
 */
export async function makeQr(
  url: string,
  { fetch: get = fetch as Fetch, outDir = "artifacts/qr" } = {},
): Promise<{ svg: string; png: string }> {
  const address = assertPrintableUrl(url).href;
  const response = await get(address, {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 200)
    throw new Error(
      `${address} answered ${response.status}, not 200. Check that the page ` +
        "is published and opens without a Vercel login, then try again.",
    );

  const files = {
    svg: join(outDir, "kbc-qr.svg"),
    png: join(outDir, "kbc-qr.png"),
  };
  const svg = await QRCode.toString(address, { ...QR_OPTIONS, type: "svg" });
  const png = await QRCode.toBuffer(address, { ...QR_OPTIONS, type: "png" });
  await mkdir(outDir, { recursive: true });
  await writeFile(files.svg, svg);
  await writeFile(files.png, png);
  return files;
}

async function main() {
  const [url, ...rest] = process.argv.slice(2);
  if (!url || rest.length > 0) {
    console.error("Usage: npm run qr -- <public https address>");
    process.exit(2);
  }
  try {
    const files = await makeQr(url);
    console.log(`QR code for ${assertPrintableUrl(url).href}`);
    console.log(`  ${resolve(files.svg)}`);
    console.log(`  ${resolve(files.png)}`);
    console.log("Scan the printed proof with two phones before printing more.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

// Run only from the command line, not when the tests import this file. The
// test runner loads it as CommonJS, where import.meta is unavailable.
if (process.argv[1]?.endsWith("make-qr.ts")) void main();
