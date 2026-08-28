import { describe, expect, it } from "vitest";
import type { LogicBlockDefinition, LogicFunctionVersionRecord } from "../../../../shared/types";
import { compareLogicVersions } from "./LogicVersionComparisonModel";

describe("compareLogicVersions", () => {
  it("reports added, removed, and modified blocks by stable block id", () => {
    const baseline = version("1.0.0", [
      block("kept", "Stable"),
      block("removed", "Removed"),
      block("changed", "Before")
    ]);
    const target = version("1.1.0", [
      block("kept", "Stable"),
      block("changed", "After"),
      block("added", "Added")
    ]);

    const result = compareLogicVersions(baseline, target);

    expect(result).toMatchObject({ baselineVersion: "1.0.0", targetVersion: "1.1.0", added: 1, removed: 1, modified: 1 });
    expect(result.changes.map((change) => `${change.kind}:${change.blockId}`)).toEqual([
      "removed:removed",
      "modified:changed",
      "added:added"
    ]);
  });

  it("does not treat object-key ordering as a block edit", () => {
    const baselineBlock = { id: "ordered", kind: "use_llm", label: "Same", model: "registered-chat-model" } as LogicBlockDefinition;
    const targetBlock = { model: "registered-chat-model", label: "Same", kind: "use_llm", id: "ordered" } as LogicBlockDefinition;

    expect(compareLogicVersions(version("1.0.0", [baselineBlock]), version("1.1.0", [targetBlock])).changes).toEqual([]);
  });
});

function block(id: string, label: string): LogicBlockDefinition {
  return { id, kind: "use_llm", label, model: "registered-chat-model" };
}

function version(versionNumber: string, blocks: LogicBlockDefinition[]): LogicFunctionVersionRecord {
  return {
    functionId: "logic.version-comparison-test",
    familyId: "logic-version-comparison-family",
    version: versionNumber,
    definition: { blocks } as LogicFunctionVersionRecord["definition"],
    publishedAt: "2026-05-26T00:00:00.000Z",
    publishedBy: "test-user"
  };
}
