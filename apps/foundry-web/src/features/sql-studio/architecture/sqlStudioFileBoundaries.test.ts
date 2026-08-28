import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";

const SQL_STUDIO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const MAX_FILE_LINES = 1000;

describe("SQL Studio responsibility boundaries", () => {
  it("keeps every TypeScript module and test within the 1,000-line architecture limit", () => {
    const oversized = typeScriptFiles(SQL_STUDIO_ROOT)
      .map((file) => ({
        file,
        lines: readFileSync(file, "utf8").split(/\r?\n/u).length
      }))
      .filter(({ lines }) => lines > MAX_FILE_LINES);

    assert.deepEqual(
      oversized,
      [],
      `Split oversized SQL Studio responsibilities: ${oversized
        .map(({ file, lines }) => `${file} (${lines} lines)`)
        .join(", ")}`
    );
  });
});

function typeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return typeScriptFiles(path);
    if (!/\.(?:ts|tsx)$/u.test(entry.name)) return [];
    return [path];
  });
}
