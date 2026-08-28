import { describe, expect, it } from "vitest";
import {
  pipelinePreviewRequestWithSyncReadMode,
  pipelineSyncTransactionType,
  setPipelineSyncReadMode
} from "./pipelineSyncReadModeModel";

describe("pipelineSyncReadModeModel", () => {
  it("stores only non-default read modes", () => {
    expect(setPipelineSyncReadMode({}, "sync-1", "incremental")).toEqual({
      "sync-1": "incremental"
    });
    expect(setPipelineSyncReadMode({
      "sync-1": "incremental"
    }, "sync-1", "snapshot")).toEqual({});
  });

  it("returns the same object when the effective read mode does not change", () => {
    const readModes = { "sync-1": "incremental" as const };
    const defaultReadModes = {};
    expect(setPipelineSyncReadMode(readModes, "sync-1", "incremental")).toBe(readModes);
    expect(setPipelineSyncReadMode(defaultReadModes, "sync-1", "snapshot")).toBe(defaultReadModes);
  });

  it("maps read modes to backend sync transaction types", () => {
    expect(pipelineSyncTransactionType("incremental")).toBe("append");
    expect(pipelineSyncTransactionType("snapshot")).toBe("snapshot");
    expect(pipelineSyncTransactionType()).toBe("snapshot");
  });

  it("adds read mode to the pipeline preview request contract", () => {
    expect(pipelinePreviewRequestWithSyncReadMode({
      nodeKind: "sync",
      syncId: "sync-1",
      limit: 8
    }, "incremental")).toEqual({
      nodeKind: "sync",
      syncId: "sync-1",
      limit: 8,
      syncReadMode: "incremental"
    });
  });
});
