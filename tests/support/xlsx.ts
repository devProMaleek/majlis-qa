import { strFromU8, unzipSync } from "fflate";

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

// Undoes XML escaping, then Excel's own `_x000A_` style escapes.
function decode(xml: string) {
  return xml
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (match, hex, dec, name) =>
      hex || dec
        ? String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10))
        : (entities[name] ?? match),
    )
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
}

// The text of a string item, which can be split over several <t> elements.
function text(xml: string) {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((match) => decode(match[1]))
    .join("");
}

/**
 * Reads the first sheet of an .xlsx back as rows of values, the way a
 * spreadsheet app would. Throws if any cell holds a formula, because every
 * question must stay plain text.
 */
export function readXlsx(file: Uint8Array): (string | number)[][] {
  const parts = unzipSync(file);
  const part = (name: string) => (parts[name] ? strFromU8(parts[name]) : "");
  const sheet = part("xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("The file has no first sheet");
  if (/<f[\s>/]/.test(sheet)) throw new Error("A cell holds a formula");
  const shared = [
    ...part("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g),
  ].map((match) => text(match[1]));
  return [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(
      ([, attributes, content = ""]) => {
        const type = /\bt="(\w+)"/.exec(attributes)?.[1];
        if (type === "inlineStr") return text(content);
        const value = /<v>([\s\S]*?)<\/v>/.exec(content)?.[1] ?? "";
        if (type === "s") return shared[Number(value)];
        return type === "str" ? decode(value) : Number(value);
      },
    ),
  );
}

/**
 * The first sheet's text cells whose number format is not Text ("@", Excel's
 * built-in format 49). Excel turns such a cell into a formula if someone edits
 * it and it starts with "=".
 */
export function editableAsFormula(file: Uint8Array): string[] {
  const parts = unzipSync(file);
  const sheet = strFromU8(parts["xl/worksheets/sheet1.xml"]);
  const styles = strFromU8(parts["xl/styles.xml"]);
  const cellStyles = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1];
  const formats = [...(cellStyles ?? "").matchAll(/<xf\b([^>]*)>/g)].map(
    (match) => /\bnumFmtId="(\d+)"/.exec(match[1])?.[1],
  );
  return [...sheet.matchAll(/<c\b([^>]*)>/g)]
    .map((match) => match[1])
    .filter((cell) => /\bt="(s|str|inlineStr)"/.test(cell))
    .filter((cell) => {
      const style = Number(/\bs="(\d+)"/.exec(cell)?.[1] ?? 0);
      return formats[style] !== "49";
    })
    .map((cell) => /\br="(\w+)"/.exec(cell)?.[1] ?? "?");
}
