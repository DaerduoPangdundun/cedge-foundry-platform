import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const AGENT_LITE_MAX_LINES = 1000;
const agentLiteRoot = fileURLToPath(new URL(".", import.meta.url));

function productionTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return productionTypeScriptFiles(path);
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.(test|spec)\.(ts|tsx)$/.test(entry.name)) return [];
    return [path];
  });
}

describe("Agent Lite architecture", () => {
  it("keeps every production TypeScript responsibility below the agreed boundary", () => {
    const oversized = productionTypeScriptFiles(agentLiteRoot)
      .map((file) => ({
        file: file.slice(agentLiteRoot.length + 1).replaceAll("\\", "/"),
        lines: readFileSync(file, "utf8").trimEnd().split(/\r?\n/).length
      }))
      .filter(({ lines }) => lines > AGENT_LITE_MAX_LINES);

    expect(oversized).toEqual([]);
  });

  it("keeps run evidence presentation outside the session lifecycle page", () => {
    const page = readFileSync(new URL("./AgentLiteSessionPage.tsx", import.meta.url), "utf8");

    expect(page).toContain('from "./AgentLiteRunProcess"');
    expect(page).not.toContain("function traceEventTaskPlan(");
    expect(page).not.toContain("function automaticRetrievalSummary(");
  });
});
