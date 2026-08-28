import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const AGENT_RUN_MODEL_MAX_LINES = 1000;
const agentRunModelFiles = [
  "AgentRunPanel.tsx",
  "AgentRunPanelModel.ts",
  "AgentRunPlatformCatalogModel.ts",
  "AgentRunToolCallList.tsx",
  "AgentRunToolResultModel.ts"
] as const;

describe("Agent run panel model architecture", () => {
  it("keeps each run model within the agreed file boundary", () => {
    const oversized = agentRunModelFiles
      .map((file) => ({
        file,
        lines: readFileSync(new URL(`./${file}`, import.meta.url), "utf8")
          .trimEnd()
          .split(/\r?\n/).length
      }))
      .filter(({ lines }) => lines > AGENT_RUN_MODEL_MAX_LINES);

    expect(oversized).toEqual([]);
  });

  it("keeps timeline orchestration separate from result presentation models", () => {
    const panel = readFileSync(
      new URL("./AgentRunPanel.tsx", import.meta.url),
      "utf8"
    );
    const timelineModel = readFileSync(
      new URL("./AgentRunPanelModel.ts", import.meta.url),
      "utf8"
    );

    expect(panel).toContain('from "./AgentRunToolCallList"');
    expect(panel).not.toContain("platformCatalogPreview(call");
    expect(timelineModel).toContain('from "./AgentRunToolResultModel"');
    expect(timelineModel).toContain(
      'export { platformCatalogPreview } from "./AgentRunPlatformCatalogModel"'
    );
    expect(timelineModel).not.toContain("function genericPlatformCatalogPreview(");
    expect(timelineModel).not.toContain("export function platformCatalogPreview(");
  });
});
