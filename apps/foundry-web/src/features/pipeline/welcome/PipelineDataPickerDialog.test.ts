import { describe, expect, it } from "vitest";
import type { Source, Sync } from "../core/pipelineTypes";
import {
  mergePipelineDataConnectionBindings,
  sourceRowsForBindings
} from "./PipelineDataPickerDialog";

describe("sourceRowsForBindings", () => {
  it("groups selected governed syncs by their real source", () => {
    const sources = [
      { id: "source-a", name: "Source A" },
      { id: "source-b", name: "Source B" }
    ] as Source[];
    const syncs = [
      { id: "sync-a1", sourceId: "source-a", name: "A1", target: "dataset-a1" },
      { id: "sync-a2", sourceId: "source-a", name: "A2", target: "dataset-a2" },
      { id: "sync-b1", sourceId: "source-b", name: "B1", target: "dataset-b1" }
    ] as Sync[];

    expect(sourceRowsForBindings(
      sources,
      syncs,
      new Set(["sync-a2", "sync-b1", "missing-sync"])
    )).toEqual([
      { sourceId: "source-a", syncIds: ["sync-a2"] },
      { sourceId: "source-b", syncIds: ["sync-b1"] }
    ]);
  });

  it("adds newly created sync bindings without removing existing sources", () => {
    expect(mergePipelineDataConnectionBindings(
      [{ sourceId: "source-a", syncIds: ["sync-a"] }],
      [
        { sourceId: "source-b", syncIds: ["sync-b"] },
        { sourceId: "source-c", syncIds: ["sync-c"] }
      ]
    )).toEqual([
      { sourceId: "source-a", syncIds: ["sync-a"] },
      { sourceId: "source-b", syncIds: ["sync-b"] },
      { sourceId: "source-c", syncIds: ["sync-c"] }
    ]);
  });
});
