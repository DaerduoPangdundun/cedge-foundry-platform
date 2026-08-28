import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { pipelineSourceHandoffWorkspaceName } from "./pipelineSourceHandoffModel";

describe("pipelineSourceHandoffWorkspaceName", () => {
  it("names a created Pipeline resource after the routed Source", () => {
    const registry = {
      sources: [{
        id: "source-departures",
        name: "OCEANS-X Vessel Departures - governed"
      }]
    } as DataConnectionRegistryResponse;

    expect(pipelineSourceHandoffWorkspaceName(registry, "source-departures", "Order Pipeline"))
      .toBe("OCEANS-X Vessel Departures - governed Pipeline");
  });

  it("uses the existing label when the routed Source no longer exists", () => {
    const registry = { sources: [] } as unknown as DataConnectionRegistryResponse;
    expect(pipelineSourceHandoffWorkspaceName(registry, "missing", "Pipeline"))
      .toBe("Pipeline");
  });
});
