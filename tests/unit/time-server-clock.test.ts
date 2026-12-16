import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNtpTime } from "../../scripts/load/run-attendee-load.mjs";

// Seconds between the NTP epoch (1900) and the Unix epoch (1970).
const NTP_UNIX_EPOCH_S = 2_208_988_800;

/** A 48-byte (S)NTP reply whose transmit time is `unixMs`. */
function reply(unixMs: number, { mode = 4, stratum = 2, length = 48 } = {}) {
  const buffer = Buffer.alloc(length);
  buffer[0] = (4 << 3) | mode; // no leap warning, version 4
  buffer[1] = stratum;
  if (length >= 48) {
    buffer.writeUInt32BE(Math.floor(unixMs / 1_000) + NTP_UNIX_EPOCH_S, 40);
    buffer.writeUInt32BE(Math.round(((unixMs % 1_000) / 1_000) * 2 ** 32), 44);
  }
  return buffer;
}

test("a time server's reply is read to the millisecond", () => {
  const sent = Date.parse("2026-12-16T18:30:12.500Z");
  assert.equal(parseNtpTime(reply(sent)), sent);
  assert.equal(parseNtpTime(reply(sent + 1)), sent + 1);
});

test("anything but a usable server reply gives no time", () => {
  const now = Date.parse("2026-12-16T18:30:12.500Z");
  assert.equal(parseNtpTime(reply(now, { length: 40 })), undefined);
  // A client's own request, not a server's reply.
  assert.equal(parseNtpTime(reply(now, { mode: 3 })), undefined);
  // Stratum 0 is a refusal ("kiss-o'-death"); 16 is a server that isn't synced.
  assert.equal(parseNtpTime(reply(now, { stratum: 0 })), undefined);
  assert.equal(parseNtpTime(reply(now, { stratum: 16 })), undefined);
  const empty = reply(now);
  empty.fill(0, 40, 48);
  assert.equal(parseNtpTime(empty), undefined);
});
