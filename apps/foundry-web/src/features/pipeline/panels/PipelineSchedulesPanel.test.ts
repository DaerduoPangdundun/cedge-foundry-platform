import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import type { PipelineNode } from "../core/pipelineTypes";
import {
  newPipelineScheduleDraft,
  pipelineScheduleParentOptions
} from "./PipelineSchedulesPanel";

describe("PipelineSchedulesPanel model", () => {
  it("only offers resources bound to the current pipeline", () => {
    const dataConnection = {
      sources: [
        { id: "source-current", name: "Current source" },
        { id: "source-other", name: "Other source" }
      ],
      syncs: [
        { id: "sync-current", name: "Current sync" },
        { id: "sync-other", name: "Other sync" }
      ]
    } as DataConnectionRegistryResponse;

    expect(pipelineScheduleParentOptions(dataConnection, [{
      sourceId: "source-current",
      syncIds: ["sync-current"]
    }])).toEqual([
      { id: "source-current", label: "Current source" },
      { id: "sync-current", label: "Current sync" }
    ]);
  });

  it("defaults the official preview flow to its selected output and time when no parent exists", () => {
    const outputs = [
      { id: "output-one" },
      { id: "output-two" }
    ] as PipelineNode[];

    const draft = newPipelineScheduleDraft(outputs, [], "output-two");

    expect(draft.targetOutputId).toBe("output-two");
    expect(draft.triggerKind).toBe("time");
    expect(draft.enabled).toBe(true);
  });
});
