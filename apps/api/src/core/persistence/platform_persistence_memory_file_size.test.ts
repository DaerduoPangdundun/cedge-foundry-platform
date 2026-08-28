import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const MAX_MEMORY_PERSISTENCE_SUPPORT_LINES = 1_000;
const directory = fileURLToPath(new URL(".", import.meta.url));

test("memory persistence test-support modules stay below the 1000-line boundary", () => {
  const oversized = readdirSync(directory)
    .filter((name) => name.startsWith("platform_persistence_memory"))
    .filter((name) => name.endsWith(".test_support.ts"))
    .map((name) => ({
      name,
      lines: readFileSync(new URL(name, import.meta.url), "utf8").split(/\r?\n/u).length
    }))
    .filter(({ lines }) => lines > MAX_MEMORY_PERSISTENCE_SUPPORT_LINES);

  assert.deepEqual(
    oversized,
    [],
    `Split oversized memory persistence test-support modules: ${oversized
      .map(({ name, lines }) => `${name} (${lines} lines)`)
      .join(", ")}`
  );
});
