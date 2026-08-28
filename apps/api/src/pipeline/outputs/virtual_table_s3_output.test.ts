import { describe, expect, it, vi } from "vitest";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { S3_SOURCE_ID } from "../../data_connection/connectors/s3/s3_connector_config.js";
import { publishPipelineVirtualTableOutputs } from "./virtual_table_s3_output.js";

describe("Pipeline S3 Virtual Table publication", () => {
  it("writes Parquet externally and registers a governed pointer resource", async () => {
    const createResource = vi.fn(async () => ({ resource: {} }));
    const projects = {
      getResource: vi.fn(async () => { throw Object.assign(new Error("missing"), { status: 404 }); }),
      createResource
    } as unknown as PlatformProjectService;
    const writeObject = vi.fn(async (write: { body: Buffer }) => {
      expect(write.body.subarray(0, 4).toString("ascii")).toBe("PAR1");
      return { etag: "etag-1" };
    });

    const publications = await publishPipelineVirtualTableOutputs({
      actor: "operator",
      artifacts: [artifact()],
      binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      branchName: "main",
      projects,
      storage: { bucket: "exports", prefix: "governed" },
      writeObject
    });

    expect(writeObject).toHaveBeenCalledTimes(1);
    expect(publications[0]).toMatchObject({
      virtualTableId: "external-orders",
      externalLocation: "s3://exports/governed/virtual/orders/part-00000.parquet",
      objectEtag: "etag-1",
      transactionType: "SNAPSHOT",
      status: "built"
    });
    expect(createResource).toHaveBeenCalledWith("project-1", expect.objectContaining({
      resourceId: "external-orders",
      resourceType: "virtual-table",
      kind: "link",
      metadata: expect.objectContaining({
        security: { policyId: "policy-1", markings: ["export-approved"] },
        transactionType: "SNAPSHOT"
      })
    }));
  });

  it("rejects branch publication before any external write", async () => {
    const writeObject = vi.fn();
    await expect(publishPipelineVirtualTableOutputs({
      actor: "operator",
      artifacts: [artifact()],
      binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      branchName: "feature",
      projects: {} as PlatformProjectService,
      storage: { bucket: "exports", prefix: "governed" },
      writeObject
    })).rejects.toThrow(/do not support Pipeline branches/);
    expect(writeObject).not.toHaveBeenCalled();
  });

  it("validates every Parquet contract before the first external write", async () => {
    const writeObject = vi.fn();
    const invalid = artifact({
      targetId: "local-output:invalid",
      virtualTableOutput: {
        virtualTableId: "external-invalid",
        title: "External invalid",
        sourceId: S3_SOURCE_ID,
        locator: { kind: "object_storage", path: "virtual/invalid", format: "parquet" }
      },
      columns: [{ key: "payload", label: "Payload", type: "struct" }],
      rows: [["{}"]]
    });

    await expect(publishPipelineVirtualTableOutputs({
      actor: "operator",
      artifacts: [artifact(), invalid],
      binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      branchName: "main",
      projects: {} as PlatformProjectService,
      storage: { bucket: "exports", prefix: "governed" },
      writeObject
    })).rejects.toThrow(/does not support column payload type struct/);

    expect(writeObject).not.toHaveBeenCalled();
  });

  it("appends a new external part when governed incremental evidence is complete", async () => {
    const updateResource = vi.fn(async () => ({ resource: {} }));
    const existing = {
      projectId: "project-1",
      resourceId: "external-orders",
      resourceType: "virtual-table",
      metadata: {
        pipelineVirtualTableOwner: "pipeline-1:local-output:orders",
        security: { policyId: "policy-1", markings: ["export-approved"] },
        externalPrefix: "s3://exports/governed/virtual/orders"
      },
      updatedAt: "2026-08-01T00:00:00.000Z"
    } as unknown as PlatformProjectResourceRecord;
    const projects = {
      getResource: vi.fn(async () => ({ resource: existing })),
      updateResource
    } as unknown as PlatformProjectService;
    const writeObject = vi.fn(async () => ({ etag: "etag-append" }));

    const publications = await publishPipelineVirtualTableOutputs({
      actor: "operator",
      artifacts: [artifact({
        defaultWriteModeEvidence: {
          incrementalSyncIds: ["sync-orders"],
          runs: [],
          appendEligible: true,
          deltaMaterialized: true,
          reasons: ["All incremental input transactions are complete APPEND transactions."]
        }
      })],
      binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      branchName: "main",
      projects,
      storage: { bucket: "exports", prefix: "governed" },
      writeObject
    });

    expect(publications[0]).toMatchObject({
      transactionType: "APPEND",
      externalPrefix: "s3://exports/governed/virtual/orders",
      externalLocation: expect.stringMatching(
        /^s3:\/\/exports\/governed\/virtual\/orders\/part-2026-08-01T00-00-00-000Z-[a-f0-9]{16}\.parquet$/
      )
    });
    expect(writeObject).toHaveBeenCalledWith(expect.objectContaining({
      key: expect.stringMatching(/\/part-2026-08-01T00-00-00-000Z-[a-f0-9]{16}\.parquet$/)
    }));
    expect(updateResource).toHaveBeenCalledWith("project-1", "external-orders", expect.objectContaining({
      metadata: expect.objectContaining({
        transactionType: "APPEND",
        updatedViaDisplay: "Pipeline Builder external append-only incremental build"
      })
    }));
  });
});

function artifact(overrides: Partial<PipelineDeploymentArtifact> = {}): PipelineDeploymentArtifact {
  return {
    targetId: "local-output:orders",
    nodeKind: "localOutput",
    datasetName: "External orders",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: 1,
    columns: [{ key: "order_id", label: "Order ID", type: "string" }],
    rows: [["O-1"]],
    virtualTableOutput: {
      virtualTableId: "external-orders",
      title: "External orders",
      sourceId: S3_SOURCE_ID,
      locator: { kind: "object_storage", path: "virtual/orders", format: "parquet" }
    },
    provenance: {
      provider: "test",
      sourceIds: [S3_SOURCE_ID],
      syncIds: [],
      security: { policyId: "policy-1", markings: ["export-approved"] },
      diagnostics: []
    },
    ...overrides
  };
}
