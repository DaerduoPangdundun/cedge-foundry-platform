import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { pipelineSchedulableOutputNodes } from "./pipelineScheduleOutputModel";

const outputs = [
  { id: "output:parts", kind: "output" },
  { id: "output:documents", kind: "output" }
] as PipelineNode[];

describe("pipelineSchedulableOutputNodes", () => {
  it("offers only outputs materialized by the successful deployment", () => {
    expect(pipelineSchedulableOutputNodes(outputs, "succeeded", {
      mode: "selectedOutputs",
      outputCount: 1,
      outputIds: ["output:parts"],
      syncCount: 1,
      syncIds: ["sync:parts"]
    }).map((node) => node.id)).toEqual(["output:parts"]);
  });

  it("offers no schedule target before a successful deployment", () => {
    expect(pipelineSchedulableOutputNodes(outputs, "dirty", {
      mode: "allOutputs",
      outputCount: 2,
      outputIds: outputs.map((node) => node.id),
      syncCount: 1,
      syncIds: ["sync:parts"]
    })).toEqual([]);
  });
});
