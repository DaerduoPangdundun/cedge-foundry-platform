import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "./data_connection.js";
import {
  pipelineVirtualTableEligibleSources,
  pipelineVirtualTableSourceCapabilities
} from "./pipeline_virtual_table.js";

describe("Pipeline Virtual Table source capability", () => {
  it("accepts only a ready direct source with exports and an executable writer contract", () => {
    const result = pipelineVirtualTableEligibleSources(registry({ eligible: true }));
    expect(result.map((source) => source.sourceId)).toEqual(["source-snowflake"]);
  });

  it("rejects catalog-only and Agent-backed claims with explicit blockers", () => {
    const catalogOnly = pipelineVirtualTableSourceCapabilities(registry({ eligible: false }))[0]!;
    expect(catalogOnly.enabled).toBe(false);
    expect(catalogOnly.blockers).toContain("runtime_not_executable");
    expect(catalogOnly.blockers).toContain("virtual_table_writer_unavailable");

    const agent = pipelineVirtualTableSourceCapabilities(registry({ eligible: true, agent: true }))[0]!;
    expect(agent.blockers).toContain("agent_connection_unsupported");
  });
});

function registry(options: { eligible: boolean; agent?: boolean }): Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes"> {
  return {
    sources: [{
      id: "source-snowflake",
      name: "Snowflake export",
      kind: "snowflake",
      status: "ready",
      health: { configured: true, diagnostics: [] },
      codeImport: {
        apiName: "snowflakeExport",
        allowImport: true,
        allowPipelineImport: true,
        enableExports: true,
        certificateChainConfigured: true
      },
      agentIds: options.agent ? ["agent-1"] : []
    }],
    sourceTypes: [{
      id: "snowflake",
      runtimeAvailability: options.eligible ? "executable" : "configuration_only",
      egressSupport: ["direct_egress"],
      capabilityContracts: options.eligible ? [{
        kind: "virtual_table",
        availability: "available",
        operations: [],
        workerTypes: options.agent ? ["agent_worker"] : ["foundry_worker"],
        targetKinds: ["virtual_table"]
      }] : []
    }]
  } as unknown as Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">;
}
