import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const SQL_STUDIO_MAX_FILE_LINES = 1000;

describe("SQL Studio backend architecture", () => {
  it("keeps every TypeScript responsibility below the 1000-line boundary", async () => {
    const directory = dirname(fileURLToPath(import.meta.url));
    const files = (await readdir(directory))
      .filter((file) => file.endsWith(".ts"));
    const violations: string[] = [];

    for (const file of files) {
      const source = await readFile(join(directory, file), "utf8");
      const lineCount = source.split(/\r?\n/u).length;
      if (lineCount > SQL_STUDIO_MAX_FILE_LINES) {
        violations.push(`${file}: ${lineCount} lines`);
      }
    }

    assert.deepEqual(
      violations,
      [],
      `SQL Studio backend files must be split by responsibility:\n${violations.join("\n")}`
    );
  });
});
