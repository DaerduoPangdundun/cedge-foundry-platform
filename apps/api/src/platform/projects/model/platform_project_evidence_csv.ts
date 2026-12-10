/** Strict parsing for immutable CSV evidence; malformed rows cannot be history. */
export function readProjectEvidenceCsv(content: Buffer, requiredColumns: string[] = []): Record<string, string>[] {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(content).replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  const endCell = () => { row.push(cell); cell = ""; closed = false; };
  const endRow = () => { endCell(); records.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else cell += char;
    } else if (char === ",") endCell();
    else if (char === "\r" || char === "\n") {
      endRow();
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else if (char === '"' && !cell && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new Error("History CSV has malformed quoting.");
      cell += char;
    }
  }
  if (quoted) throw new Error("History CSV has an unterminated quoted cell.");
  if (cell || row.length || closed) endRow();
  const header = records.shift();
  if (!header?.length || header.some(key => !key.trim()) || new Set(header).size !== header.length)
    throw new Error("History CSV requires unique nonempty column names.");
  if (requiredColumns.some(key => !header.includes(key))) throw new Error("History CSV is missing a required published column.");
  return records.map(values => {
    if (values.length !== header.length) throw new Error("History CSV row width differs from its header.");
    return Object.fromEntries(header.map((key, index) => [key, values[index]!]));
  });
}
