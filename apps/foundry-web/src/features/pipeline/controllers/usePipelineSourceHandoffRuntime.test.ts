import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import {
  pipelineSourceHandoffState,
  pipelineSourceIdFromLocationHref,
  pipelineSyncIdFromLocationHref
} from "./usePipelineSourceHandoffRuntime";

function registry(): DataConnectionRegistryResponse {
  return {
    sources: [
      { id: "source-a", name: "A" },
      { id: "source-b", name: "B" }
    ],
    syncs: [
      { id: "sync-a-1", sourceId: "source-a", mode: "incremental", transactionType: "append" },
      { id: "sync-b-1", sourceId: "source-b", mode: "batch", transactionType: "snapshot" },
      { id: "sync-a-2", sourceId: "source-a", mode: "batch", transactionType: "snapshot" }
    ]
  } as DataConnectionRegistryResponse;
}

describe("usePipelineSourceHandoffRuntime helpers", () => {
  it("reads sourceId from valid URLs only", () => {
    expect(pipelineSourceIdFromLocationHref("http://127.0.0.1/?sourceId=source-a")).toBe("source-a");
    expect(pipelineSourceIdFromLocationHref("http://127.0.0.1/?sourceId=%20")).toBeNull();
    expect(pipelineSourceIdFromLocationHref("not a url")).toBeNull();
    expect(pipelineSourceIdFromLocationHref(null)).toBeNull();
  });

  it("reads syncId from valid URLs only", () => {
    expect(pipelineSyncIdFromLocationHref("http://127.0.0.1/?sourceId=source-a&syncId=sync-a-1")).toBe("sync-a-1");
    expect(pipelineSyncIdFromLocationHref("http://127.0.0.1/?syncId=%20")).toBeNull();
    expect(pipelineSyncIdFromLocationHref("not a url")).toBeNull();
    expect(pipelineSyncIdFromLocationHref(null)).toBeNull();
  });

  it("builds handoff state for a routed source and its sync contracts", () => {
    expect(pipelineSourceHandoffState(registry(), "source-a")).toEqual({
      initialSyncReadModes: {
        "sync-a-1": "incremental"
      },
      sourceName: "A",
      sourceNodeId: "source:source-a",
      syncIds: ["sync-a-1", "sync-a-2"]
    });
    expect(pipelineSourceHandoffState(registry(), "missing")).toBeNull();
    expect(pipelineSourceHandoffState(null, "source-a")).toBeNull();
  });

  it("uses declared source sync ids instead of mixing same-source materializations", () => {
    const scopedRegistry = registry();
    scopedRegistry.sources[0] = {
      ...scopedRegistry.sources[0],
      syncIds: ["sync-a-1"]
    };

    expect(pipelineSourceHandoffState(scopedRegistry, "source-a")).toEqual({
      initialSyncReadModes: {
        "sync-a-1": "incremental"
      },
      sourceName: "A",
      sourceNodeId: "source:source-a",
      syncIds: ["sync-a-1"]
    });
  });

  it("narrows handoff state to a routed sync and preserves its incremental read mode", () => {
    expect(pipelineSourceHandoffState(registry(), "source-a", "sync-a-1")).toEqual({
      initialSyncReadModes: {
        "sync-a-1": "incremental"
      },
      sourceName: "A",
      sourceNodeId: "source:source-a",
      syncIds: ["sync-a-1"]
    });
    expect(pipelineSourceHandoffState(registry(), "source-a", "sync-b-1")).toEqual({
      initialSyncReadModes: {
        "sync-a-1": "incremental"
      },
      sourceName: "A",
      sourceNodeId: "source:source-a",
      syncIds: ["sync-a-1", "sync-a-2"]
    });
  });

  it("keeps a routed Windchill APPEND mirror sync incremental for Pipeline handoff", () => {
    const windchillRegistry = {
      sources: [
        { id: "source-windchill-wrs-core", name: "Windchill WRS/OData" }
      ],
      syncs: [
        {
          id: "sync-windchill-data-admin-metadata",
          sourceId: "source-windchill-wrs-core",
          mode: "incremental",
          transactionType: "append"
        },
        {
          id: "sync-windchill-coverage",
          sourceId: "source-windchill-wrs-core",
          mode: "batch",
          transactionType: "snapshot"
        }
      ]
    } as DataConnectionRegistryResponse;

    expect(pipelineSourceHandoffState(
      windchillRegistry,
      "source-windchill-wrs-core",
      "sync-windchill-data-admin-metadata"
    )).toEqual({
      initialSyncReadModes: {
        "sync-windchill-data-admin-metadata": "incremental"
      },
      sourceName: "Windchill WRS/OData",
      sourceNodeId: "source:source-windchill-wrs-core",
      syncIds: ["sync-windchill-data-admin-metadata"]
    });
  });
});
