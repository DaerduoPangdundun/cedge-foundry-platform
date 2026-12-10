export type PipelineDelimitedInputIssue =
  | { kind: "missingHeader" }
  | { kind: "unclosedQuote"; line: number }
  | { kind: "extraFields"; line: number; expected: number; observed: number };

export class PipelineDelimitedInputError extends Error {
  constructor(readonly fileName: string, readonly issue: PipelineDelimitedInputIssue) {
    const reason = issue.kind === "missingHeader" ? "there is no header record"
      : issue.kind === "unclosedQuote" ? `the quoted record starting on line ${issue.line} was not closed`
        : `line ${issue.line} contains ${issue.observed} fields, expected ${issue.expected}`;
    super(`${fileName}: ${reason}`);
    this.name = "PipelineDelimitedInputError";
  }
}

/** CSV/TSV parsing shared by Pipeline upload preview and publication. */
export function parsePipelineDelimitedInput(fileName: string, input: string): { header: string[]; rows: string[][] } {
  const delimiter = fileName.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let header: string[] | undefined;
  let fields: string[] = [];
  let field = "";
  let quoted = false;
  let explicitField = false;
  let line = 1;
  let recordLine = 1;

  function finishRecord() {
    if (fields.length || field.trim() || explicitField) {
      const values = [...fields, field];
      if (header) {
        if (values.length > header.length) {
          throw new PipelineDelimitedInputError(fileName, {
            kind: "extraFields", line: recordLine, expected: header.length, observed: values.length
          });
        }
        rows.push(header.map((_, index) => values[index] ?? ""));
      } else {
        header = values.map((label, index) => label.trim() || `Column ${index + 1}`);
      }
    }
    fields = [];
    field = "";
    explicitField = false;
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === "\"" && next === "\"") {
        field += "\"";
        i += 1;
      } else if (char === "\"") {
        quoted = false;
      } else {
        field += char;
        if (char === "\n" || (char === "\r" && next !== "\n")) line += 1;
      }
    } else if (char === "\"") {
      quoted = true;
      explicitField = true;
    } else if (char === delimiter) {
      fields.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      finishRecord();
      if (char === "\r" && next === "\n") i += 1;
      line += 1;
      recordLine = line;
    } else {
      field += char;
    }
  }
  if (quoted) throw new PipelineDelimitedInputError(fileName, { kind: "unclosedQuote", line: recordLine });
  finishRecord();
  if (!header) throw new PipelineDelimitedInputError(fileName, { kind: "missingHeader" });
  return { header, rows };
}
