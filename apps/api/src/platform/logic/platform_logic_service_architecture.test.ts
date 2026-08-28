import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const productionFiles = [
  "platform_logic.ts",
  "platform_logic_registry_management.ts",
  "platform_logic_project_resources.ts",
  "platform_logic_eval_suites.ts",
  path.join("..", "..", "routes", "logic.ts"),
  path.join("..", "..", "routes", "logic_query_gateway_routes.ts"),
  path.join("..", "..", "routes", "logic_function_management_routes.ts")
];

describe("Logic service architecture", () => {
  it("keeps each core production module within the 1000-line responsibility boundary", async () => {
    for (const relativePath of productionFiles) {
      const source = await readFile(path.resolve(currentDirectory, relativePath), "utf8");
      const lineCount = source.trimEnd().split(/\r?\n/).length;
      assert.ok(lineCount <= 1000, `${relativePath} has ${lineCount} lines`);
    }
  });

  it("keeps query gateway and Function management routing out of the main route dispatcher", async () => {
    const source = await readFile(path.resolve(currentDirectory, "..", "..", "routes", "logic.ts"), "utf8");
    assert.match(source, /handleLogicQueryGatewayRoutes/);
    assert.match(source, /handleLogicFunctionManagementRoutes/);
    assert.doesNotMatch(source, /event: \$\{event\}/);
  });
});
