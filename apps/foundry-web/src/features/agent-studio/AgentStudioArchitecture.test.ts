import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const AGENT_STUDIO_MAX_LINES = 1000;
const agentStudioRoot = fileURLToPath(new URL(".", import.meta.url));

function productionTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return productionTypeScriptFiles(path);
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.(test|spec)\.(ts|tsx)$/.test(entry.name)) return [];
    return [path];
  });
}

describe("Agent Studio architecture", () => {
  it("keeps every production TypeScript responsibility below the agreed boundary", () => {
    const oversized = productionTypeScriptFiles(agentStudioRoot)
      .map((file) => ({
        file: file.slice(agentStudioRoot.length + 1).replaceAll("\\", "/"),
        lines: readFileSync(file, "utf8").trimEnd().split(/\r?\n/).length
      }))
      .filter(({ lines }) => lines > AGENT_STUDIO_MAX_LINES);

    expect(oversized).toEqual([]);
  });

  it("keeps route and operator diagnostics outside the product shell", () => {
    const shell = readFileSync(new URL("./AgentStudio.tsx", import.meta.url), "utf8");

    expect(shell).toContain("useAgentRouteDiagnostics({");
    expect(shell).toContain("useAgentOperatorDiagnostics({");
    expect(shell).not.toContain("listAgentRuntimeDynamicNodeQueue(");
    expect(shell).not.toContain("getAgentJobProgress(");
  });

  it("keeps knowledge indexing lifecycle outside the configuration composition panel", () => {
    const panel = readFileSync(
      new URL("./editor/EditorConfigurationPanel.tsx", import.meta.url),
      "utf8"
    );

    expect(panel).toContain("useAgentKnowledgeContext({");
    expect(panel).not.toContain("startLongTurnMemoryProjectFilesJob(");
    expect(panel).not.toContain("deleteLongTurnMemoryDataset(");
  });
});
