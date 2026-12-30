import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildQuestionWorkbook,
  questionExportSchema,
  questionFileName,
  usableTimeZone,
  type QuestionExport,
} from "../../src/lib/export/question-workbook";
import { editableAsFormula, readXlsx } from "../support/xlsx";

type Question = QuestionExport["questions"][number];

const question = (body: string, extra: Partial<Question> = {}): Question => ({
  lecture: "Lecture 1",
  created_at: "2026-12-25T23:30:00.5+00:00",
  body,
  status: "new",
  ...extra,
});

async function rowsOf(questions: Question[], timeZone = "UTC") {
  return readXlsx(
    new Uint8Array(await buildQuestionWorkbook(questions, timeZone)),
  );
}

test("the sheet has the four columns, with the time in the zone its heading names", async () => {
  const rows = await rowsOf(
    [question("Is this permissible?", { status: "answered" })],
    "Africa/Lagos",
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], [
    "Lecture",
    "Time (Africa/Lagos)",
    "Question",
    "Status",
  ]);
  assert.equal(rows[1][0], "Lecture 1");
  // 26 December 2026, 00:30 in Lagos, as an Excel date (days since 1900).
  assert.ok(Math.abs(Number(rows[1][1]) - (46382 + 30 / 1440)) < 1e-4);
  assert.deepEqual(rows[1].slice(2), ["Is this permissible?", "Answered"]);
});

test("the time follows daylight saving in the chosen zone", async () => {
  const rows = await rowsOf(
    [
      question("Winter", { created_at: "2026-01-10T12:00:00+00:00" }),
      question("Summer", { created_at: "2026-07-10T12:00:00+00:00" }),
    ],
    "Europe/London",
  );
  const hour = (value: string | number) =>
    Math.round((Number(value) % 1) * 24);
  assert.deepEqual([hour(rows[1][1]), hour(rows[2][1])], [12, 13]);
});

test("every status uses the word the moderator screen shows", async () => {
  const statuses = ["new", "selected", "answered", "dismissed"] as const;
  const rows = await rowsOf(
    statuses.map((status) => question("A question", { status })),
  );
  assert.deepEqual(
    rows.slice(1).map((row) => row[3]),
    ["New", "Selected", "Answered", "Dismissed"],
  );
});

test("questions stay text exactly as typed", async () => {
  const bodies = [
    '=HYPERLINK("http://x.test","click")',
    "+1 is it allowed?",
    "-5 or @name?",
    "12345678901",
    "ما حكم صلاة الجماعة؟",
    "First line\nSecond line",
    "  spaces around it  ",
    '<b>&amp;</b> "quotes" 🤲🏽',
    "_x0041_ is not an A",
  ];
  const rows = await rowsOf(bodies.map((body) => question(body)));
  assert.deepEqual(
    rows.slice(1).map((row) => row[2]),
    bodies,
  );
});

test("a lecture title that looks like a formula stays text", async () => {
  const rows = await rowsOf([question("A question", { lecture: "=1+1" })]);
  assert.equal(rows[1][0], "=1+1");
});

test("text cells stay text even when someone edits them in Excel", async () => {
  const file = await buildQuestionWorkbook(
    [question('=HYPERLINK("http://x.test","click")')],
    "UTC",
  );
  assert.deepEqual(editableAsFormula(new Uint8Array(file)), []);
});

test("characters a spreadsheet can't hold are left out, not fatal", async () => {
  const rows = await rowsOf([question("Before\u0001after\u000b")]);
  assert.equal(rows[1][2], "Beforeafter");
});

test("a lost character stays visible, as a box", async () => {
  const rows = await rowsOf([question("What does \ufffd mean?")]);
  assert.equal(rows[1][2], "What does □ mean?");
});

test("5,000 long questions fit in one Vercel reply (4.5 MB)", async () => {
  // Varied text, because repeated text would compress far better than real
  // questions do.
  let seed = 7;
  const letter = () => {
    seed = (seed * 48271) % 2147483647;
    return "abcdefghijklmnopqrstuvwxyz     "[seed % 31];
  };
  const questions = Array.from({ length: 5000 }, () =>
    question(Array.from({ length: 1000 }, letter).join("")),
  );
  const file = await buildQuestionWorkbook(questions, "UTC");
  assert.ok(
    file.byteLength < 4.5 * 1024 * 1024,
    `${(file.byteLength / 1024 / 1024).toFixed(2)} MB`,
  );
  assert.equal(readXlsx(new Uint8Array(file)).length, 5001);
});

test("an unknown time zone becomes UTC", () => {
  assert.equal(usableTimeZone("Africa/Lagos"), "Africa/Lagos");
  for (const value of ["Mars/Olympus", "", undefined, null, 5, {}])
    assert.equal(usableTimeZone(value), "UTC");
});

test("the file is named after the event and today's date in the same zone", () => {
  const now = new Date("2026-12-29T23:30:00Z");
  assert.equal(
    questionFileName("kbc-2026", now, "Africa/Lagos"),
    "kbc-2026-questions-2026-12-30.xlsx",
  );
  assert.equal(
    questionFileName("kbc-2026", now, "UTC"),
    "kbc-2026-questions-2026-12-29.xlsx",
  );
});

test("the schema accepts the database's answer and refuses an unknown status", () => {
  const file = {
    event_slug: "kbc-2026",
    questions: [
      question("A question", {
        created_at: "2026-12-26T10:00:00.123456+00:00",
      }),
    ],
  };
  assert.deepEqual(questionExportSchema.parse(file), file);
  assert.equal(
    questionExportSchema.safeParse({
      ...file,
      questions: [{ ...file.questions[0], status: "archived" }],
    }).success,
    false,
  );
});
