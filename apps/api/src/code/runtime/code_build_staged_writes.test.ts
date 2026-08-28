import assert from "node:assert/strict";
import { it } from "node:test";
import type { CodeFile } from "#shared/code";
import { extractCodeBuildStagedWrites } from "./code_build_staged_writes.js";

it("discovers an async TypeScript v2 WriteableClient Function", () => {
  const result = extractCodeBuildStagedWrites([file([
    'import { Edits } from "@osdk/functions";',
    'import { WriteableClient } from "@osdk/functions/experimental";',
    "type Changes = Edits.Object<Employee> | Edits.Link<Employee, Ticket>;",
    "export default async function assign(client: WriteableClient<Changes>, id: string) {",
    "  await client.update({ $apiName: 'Employee', $primaryKey: id }, { active: true });",
    "  return id;",
    "}"
  ].join("\n"))]);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.stagedWrites, [{
    entrypoint: "main.js",
    functionName: "assign",
    runtime: "typescript_v2",
    editedObjectTypes: ["Employee", "Ticket"]
  }]);
});

it("rejects staged writes without an async WriteableClient signature", () => {
  const result = extractCodeBuildStagedWrites([file([
    'import { WriteableClient } from "@osdk/functions/experimental";',
    "export default function invalid(client: object) { return 1; }"
  ].join("\n"))]);
  assert.equal(result.stagedWrites.length, 0);
  assert.match(result.diagnostics[0]?.message ?? "", /first parameter/);
});

function file(content: string): CodeFile {
  return {
    repoId: "staged",
    path: "main.ts",
    language: "typescript",
    content,
    size: Buffer.byteLength(content),
    modifiedAt: "2026-07-28T00:00:00.000Z"
  };
}
