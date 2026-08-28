import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { pipelineOutputJobGroupSyncCount } from "./PipelineOutputJobGroupPanel";

describe("PipelineOutputJobGroupPanel helpers", () => {
  it("counts sync contracts assigned to an output job group", () => {
    expect(pipelineOutputJobGroupSyncCount({
      kind: "output",
      payload: {
        syncs: [{ id: "sync-1" }, { id: "sync-2" }]
      }
    } as PipelineNode)).toBe(2);
    expect(pipelineOutputJobGroupSyncCount({
      kind: "output",
      payload: {}
    } as PipelineNode)).toBe(0);
  });
});
