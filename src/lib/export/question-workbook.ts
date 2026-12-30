import type { CellObject, Row } from "write-excel-file/universal-single-thread";
// The single-thread build needs no worker files, which the server bundle
// would otherwise have to carry.
import writeExcelFile from "write-excel-file/universal-single-thread";
import { z } from "zod";
import { QUESTION_STATUSES, STATUS_LABEL } from "@/lib/moderation/queue";

/** What `public.export_event_questions` returns. */
export const questionExportSchema = z.object({
  event_slug: z.string(),
  questions: z.array(
    z.object({
      lecture: z.string(),
      created_at: z.iso.datetime({ offset: true }),
      body: z.string(),
      status: z.enum(QUESTION_STATUSES),
    }),
  ),
});

export type QuestionExport = z.infer<typeof questionExportSchema>;

/** The time zone if this server knows it, otherwise UTC. */
export function usableTimeZone(value: unknown): string {
  if (typeof value !== "string" || !value) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}

// Reads a moment as the clock on the wall shows it in a time zone. The result
// is that reading stored as if it were UTC, because an Excel date has no zone.
function wallClock(timeZone: string) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return (moment: Date) => {
    const parts = Object.fromEntries(
      format
        .formatToParts(moment)
        .map((part) => [part.type, Number(part.value)]),
    );
    return new Date(
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      ),
    );
  };
}

export function questionFileName(
  eventSlug: string,
  now: Date,
  timeZone: string,
): string {
  const today = wallClock(timeZone)(now).toISOString().slice(0, 10);
  return `${eventSlug}-questions-${today}.xlsx`;
}

// Always text, so a question that starts with "=" doesn't run as a formula and a
// long number is not rounded. The "@" (Text) format keeps it that way if
// someone edits the cell in Excel.
//
// The package removes "\uFFFD", the mark left where a character was lost before
// the question reached us, so a box takes its place and the gap still shows.
function textCell(
  value: string,
  style: { fontWeight?: "bold"; wrap?: boolean } = {},
): CellObject {
  return {
    ...style,
    value: value.replaceAll("\uFFFD", "□"),
    type: String,
    format: "@",
    alignVertical: "top",
  };
}

/** One sheet with a row for each question, in the order given. */
export async function buildQuestionWorkbook(
  questions: QuestionExport["questions"],
  timeZone: string,
): Promise<ArrayBuffer> {
  const toWallClock = wallClock(timeZone);
  const heading: Row = [
    "Lecture",
    `Time (${timeZone})`,
    "Question",
    "Status",
  ].map((title) => textCell(title, { fontWeight: "bold" }));
  const rows = questions.map(
    (question): Row => [
      textCell(question.lecture, { wrap: true }),
      {
        value: toWallClock(new Date(question.created_at)),
        type: Date,
        format: "yyyy-mm-dd hh:mm",
        alignVertical: "top",
      },
      textCell(question.body, { wrap: true }),
      textCell(STATUS_LABEL[question.status]),
    ],
  );
  return writeExcelFile([heading, ...rows], {
    sheet: "Questions",
    stickyRowsCount: 1,
    columns: [{ width: 32 }, { width: 24 }, { width: 80 }, { width: 12 }],
  }).toArrayBuffer();
}
