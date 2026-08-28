import { describe, expect, it } from "vitest";
import {
  pipelineDeploymentScopeFromSelection,
  pipelineDeployOutputSelection,
  pipelineDeployOutputSelectionIds
} from "./pipelineDeploySelectionModel";
import type { PipelineNode } from "../core/pipelineTypes";

describe("pipelineDeploySelectionModel", () => {
  it("selects every output when no sync contract has been narrowed", () => {
    expect(pipelineDeployOutputSelection([
      outputNode("output-a", ["sync-a"]),
      outputNode("output-b", ["sync-b"])
    ], [])).toEqual({
      allOutputsSelected: true,
      selectedOutputCount: 2,
      selectedOutputIds: ["output-a", "output-b"],
      singleJobsSelected: false
    });
  });

  it("selects only outputs whose complete sync contract is selected", () => {
    expect(pipelineDeployOutputSelection([
      outputNode("output-a", ["sync-c"]),
      outputNode("output-b", ["sync-b", "sync-c"])
    ], ["sync-c"])).toEqual({
      allOutputsSelected: false,
      selectedOutputCount: 1,
      selectedOutputIds: ["output-a"],
      singleJobsSelected: true
    });
  });

  it("builds a deployment scope for the selected output package", () => {
    expect(pipelineDeploymentScopeFromSelection([
      outputNode("output-a", ["sync-a"]),
      outputNode("output-b", ["sync-b", "sync-c"])
    ], ["sync-b", "sync-c", "sync-c"], ["join-a", "join-a"])).toEqual({
      mode: "selectedOutputs",
      joinCount: 1,
      joinIds: ["join-a"],
      outputCount: 1,
      outputIds: ["output-b"],
      syncCount: 2,
      syncIds: ["sync-b", "sync-c"]
    });
  });

  it("builds an all-output deployment scope when no package is narrowed", () => {
    expect(pipelineDeploymentScopeFromSelection([
      outputNode("output-a", ["sync-a"]),
      outputNode("output-b", ["sync-b"])
    ], [])).toEqual({
      mode: "allOutputs",
      joinCount: 0,
      joinIds: [],
      outputCount: 2,
      outputIds: ["output-a", "output-b"],
      syncCount: 2,
      syncIds: ["sync-a", "sync-b"]
    });
  });

  it("carries union transforms into the governed deployment scope", () => {
    expect(pipelineDeploymentScopeFromSelection([
      outputNode("output-a", ["sync-a"])
    ], [], ["join-a"], ["union-a", "union-a"])).toEqual({
      mode: "allOutputs",
      joinCount: 1,
      joinIds: ["join-a"],
      unionCount: 1,
      unionIds: ["union-a"],
      outputCount: 1,
      outputIds: ["output-a"],
      syncCount: 1,
      syncIds: ["sync-a"]
    });
  });

  it("selects local uploaded outputs without inventing backend sync ids", () => {
    const localA = outputNode("local-output-a", []);
    const localB = outputNode("local-output-b", []);
    const selectionId = pipelineDeployOutputSelectionIds(localB);

    expect(pipelineDeployOutputSelection([localA, localB], selectionId)).toEqual({
      allOutputsSelected: false,
      selectedOutputCount: 1,
      selectedOutputIds: ["local-output-b"],
      singleJobsSelected: true
    });
    expect(pipelineDeploymentScopeFromSelection([localA, localB], selectionId)).toEqual({
      mode: "selectedOutputs",
      joinCount: 0,
      joinIds: [],
      outputCount: 1,
      outputIds: ["local-output-b"],
      syncCount: 0,
      syncIds: []
    });
  });
});

function outputNode(id: string, syncIds: string[]): PipelineNode {
  return {
    id,
    kind: "output",
    label: id,
    payload: {
      syncs: syncIds.map((syncId) => ({ id: syncId, sourceId: "source" }))
    }
  } as PipelineNode;
}
