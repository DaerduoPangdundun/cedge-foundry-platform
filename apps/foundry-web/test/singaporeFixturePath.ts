import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const RETIRED_SINGAPORE_PROJECT_ID = "project-singapore-port-call-readiness-graph-fe84136c";
const CANONICAL_SINGAPORE_PROJECT_ID = "project-singapore-maritime-operations-english-86949451";

/**
 * Read the repository-owned Singapore demo fixture.
 *
 * The fixture predates the current canonical project and still carries the
 * retired project prefix. Normalize that prefix in memory so the import tests
 * exercise today's project-scoped contract without depending on an external
 * project archive.
 */
export function readSingaporeFixture(...segments: string[]): string {
  const candidates = [
    resolve(process.cwd(), "apps", "api", "src", "pipeline", "mapping-blueprint-kinds", "test-fixtures", segments.at(-1) ?? "")
  ];
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) {
    throw new Error(`Singapore fixture not found. Checked:\n${candidates.join("\n")}`);
  }
  return readFileSync(path, "utf8").replaceAll(
    RETIRED_SINGAPORE_PROJECT_ID,
    CANONICAL_SINGAPORE_PROJECT_ID
  );
}
