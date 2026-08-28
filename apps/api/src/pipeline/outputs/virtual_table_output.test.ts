import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PipelineLocalOutputRecord } from "#shared/pipeline";
import { requirePipelineVirtualTableOutputRuntime } from "./virtual_table_output.js";

describe("Pipeline Virtual Table output guard", () => {
  it("reports project-source capability blockers before any external mutation", () => {
    expect(() => requirePipelineVirtualTableOutputRuntime(output(), registry(false)))
      .toThrow(/runtime_not_executable.*virtual_table_writer_unavailable/);
  });

  it("accepts the installed S3 Parquet writer contract", () => {
    expect(requirePipelineVirtualTableOutputRuntime(output(), registry(true)).source.kind)
      .toBe("amazon-s3");
  });
});

function output(): PipelineLocalOutputRecord {
  return {
    id: "local-output:table",
    sourceNodeId: "table",
    targetName: "External orders",
    createdAt: "2026-08-01T00:00:00.000Z",
    preview: { kind: "tabular", datasetName: "External orders", fileName: "orders.csv", sizeBytes: 0, columns: [], rows: [], rowCount: 0 },
    virtualTableOutput: {
      virtualTableId: "external-orders",
      title: "External orders",
      sourceId: "source-s3",
      locator: { kind: "object_storage", path: "virtual/orders", format: "parquet" }
    }
  };
}

function registry(eligible: boolean): Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes"> {
  return {
    sources: [{
      id: "source-s3",
      name: "S3 export",
      kind: "amazon-s3",
      status: "ready",
      health: { configured: true, diagnostics: [] },
      codeImport: {
        apiName: "snowflakeExport",
        allowImport: true,
        allowPipelineImport: true,
        enableExports: true,
        certificateChainConfigured: true
      },
      agentIds: []
    }],
    sourceTypes: [{
      id: "amazon-s3",
      runtimeAvailability: eligible ? "executable" : "configuration_only",
      egressSupport: ["direct_egress"],
      capabilityContracts: eligible ? [{
        kind: "virtual_table",
        availability: "available",
        operations: [],
        workerTypes: ["foundry_worker"],
        targetKinds: ["virtual_table"]
      }] : []
    }]
  } as unknown as Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">;
}
