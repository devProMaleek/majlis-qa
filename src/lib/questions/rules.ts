// PRD FR-QST-005 to FR-QST-007, enforced by public.submit_question and the
// questions_body_rule constraint. These helpers only let the phone agree with
// the database before sending; the database still decides.

export const QUESTION_MIN_LENGTH = 10;
export const QUESTION_MAX_LENGTH = 1000;

// The characters PostgreSQL's [[:space:]] matches on the project's databases
// (ICU, en-US). It differs from String.prototype.trim: it includes NEL and
// U+001C to U+001F, and excludes the byte order mark (U+FEFF).
const DATABASE_SPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0,
  0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
  0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

function isSurrogate(codeUnit: number) {
  return codeUnit >= 0xd800 && codeUnit <= 0xdfff;
}

// Removes what PostgreSQL text cannot hold (NUL and unpaired surrogates), then
// the surrounding whitespace the database trims. Runs in linear time, so a
// huge paste cannot stall typing.
export function normaliseQuestionBody(raw: string): string {
  let storable = "";
  for (const character of raw) {
    if (character === "\u0000") continue;
    if (character.length === 1 && isSurrogate(character.charCodeAt(0))) continue;
    storable += character;
  }
  let start = 0;
  let end = storable.length;
  while (start < end && DATABASE_SPACE.has(storable.charCodeAt(start))) start++;
  while (end > start && DATABASE_SPACE.has(storable.charCodeAt(end - 1))) end--;
  return storable.slice(start, end);
}

// Unicode code points of the normalised body, matching char_length in SQL.
export function questionLength(raw: string): number {
  return Array.from(normaliseQuestionBody(raw)).length;
}

export function questionBodyProblem(raw: string): "too_short" | "too_long" | null {
  const length = questionLength(raw);
  if (length < QUESTION_MIN_LENGTH) return "too_short";
  if (length > QUESTION_MAX_LENGTH) return "too_long";
  return null;
}
