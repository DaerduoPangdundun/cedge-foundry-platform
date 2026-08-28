import { describe, expect, it } from "vitest";
import type {
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSync
} from "#shared/data-connection";
import { sourceLiveSyncCheckpointSummary } from "./sourceLiveSyncCheckpointModel";

describe("sourceLiveSyncCheckpointSummary", () => {
  it("matches syncs to mirror checkpoints through object refs", () => {
    const summary = sourceLiveSyncCheckpointSummary(sync({
      objectRefs: ["domain:DocMgmt", "entityset:DocMgmt/Documents"]
    }), [
      checkpoint({
        checkpoint: "2026-07-05T16:53:51.695Z",
        checkpointId: "checkpoint-documents",
        rowsMirrored: 25,
        targetObjectTypeId: "entityset:DocMgmt/Documents",
        updatedAt: "2026-07-05T16:53:51.695Z"
      }),
      checkpoint({
        checkpointId: "checkpoint-parts",
        targetObjectTypeId: "entityset:ProdMgmt/Parts",
        updatedAt: "2026-07-05T16:50:00.000Z"
      })
    ]);

    expect(summary?.checkpointCount).toBe(1);
    expect(summary?.cursor).toBe("2026-07-05T16:53:51.695Z");
    expect(summary?.mirrorIds).toEqual(["mirror"]);
    expect(summary?.rowsMirrored).toBe(25);
    expect(summary?.resources).toEqual([{
      resourceId: "mirror-output-documents",
      resourceType: "dataset"
    }]);
    expect(summary?.targetDatasets).toEqual(["ontology/windchill"]);
    expect(summary?.targetObjectTypeIds).toEqual(["entityset:DocMgmt/Documents"]);
  });

  it("uses the newest matching checkpoint as the displayed cursor", () => {
    const summary = sourceLiveSyncCheckpointSummary(sync({
      objectRefs: ["entityset:DocMgmt/Documents", "entityset:DocMgmt/DocumentContents"]
    }), [
      checkpoint({
        checkpoint: "old-cursor",
        checkpointId: "checkpoint-old",
        mode: "append",
        status: "replay_required",
        targetObjectTypeId: "entityset:DocMgmt/Documents",
        updatedAt: "2026-07-05T10:00:00.000Z"
      }),
      checkpoint({
        checkpoint: "new-cursor",
        checkpointId: "checkpoint-new",
        mode: "snapshot",
        status: "ready",
        nextRunAt: "2026-07-06T01:00:00.000Z",
        targetObjectTypeId: "entityset:DocMgmt/DocumentContents",
        updatedAt: "2026-07-05T11:00:00.000Z"
      })
    ]);

    expect(summary?.checkpointCount).toBe(2);
    expect(summary?.cursor).toBe("new-cursor");
    expect(summary?.nextRunAt).toBe("2026-07-06T01:00:00.000Z");
    expect(summary?.modes).toEqual(["snapshot"]);
    expect(summary?.statuses).toEqual(["ready"]);
  });

  it("does not cross-wire checkpoints from another source", () => {
    expect(sourceLiveSyncCheckpointSummary(sync(), [
      checkpoint({
        sourceId: "source-codebeamer-rest",
        targetObjectTypeId: "entityset:DocMgmt/Documents"
      })
    ])).toBeNull();
  });

  it("uses only the latest successful run generation for current mirror evidence", () => {
    const summary = sourceLiveSyncCheckpointSummary(sync(), [
      checkpoint({
        checkpointId: "checkpoint-old",
        lastSuccessfulRunId: "run-old",
        mirrorId: "mirror-old",
        resourceId: "resource-old",
        rowsMirrored: 6,
        updatedAt: "2026-07-11T10:00:00.000Z"
      }),
      checkpoint({
        checkpointId: "checkpoint-current",
        lastSuccessfulRunId: "run-current",
        mirrorId: "mirror-current",
        resourceId: "resource-current",
        rowsMirrored: 6,
        updatedAt: "2026-07-12T10:00:00.000Z"
      })
    ]);

    expect(summary?.checkpointCount).toBe(1);
    expect(summary?.mirrorIds).toEqual(["mirror-current"]);
    expect(summary?.rowsMirrored).toBe(6);
    expect(summary?.resources).toEqual([{
      resourceId: "resource-current",
      resourceType: "dataset"
    }]);
  });

  it("aggregates all artifacts from a multi-dataset run with distinct run ids", () => {
    const completedAt = "2026-07-12T10:00:00.000Z";
    const summary = sourceLiveSyncCheckpointSummary(sync({
      id: "sync-windchill-principal-directory",
      objectRefs: ["entityset:PrincipalMgmt/Users"]
    }), [
      checkpoint({
        checkpointId: "checkpoint-groups:sync-windchill-principal-directory",
        targetObjectTypeId: "entityset:PrincipalMgmt/Groups",
        lastSuccessfulRunId: "run-groups",
        lastSuccessfulRunAt: completedAt,
        rowsMirrored: 47,
        updatedAt: completedAt
      }),
      checkpoint({
        checkpointId: "checkpoint-license-groups:sync-windchill-principal-directory",
        targetObjectTypeId: "entityset:PrincipalMgmt/LicenseGroups",
        lastSuccessfulRunId: "run-license-groups",
        lastSuccessfulRunAt: completedAt,
        rowsMirrored: 27,
        updatedAt: completedAt
      }),
      checkpoint({
        checkpointId: "checkpoint-principals:sync-windchill-principal-directory",
        targetObjectTypeId: "entityset:PrincipalMgmt/Principals",
        lastSuccessfulRunId: "run-principals",
        lastSuccessfulRunAt: completedAt,
        rowsMirrored: 231,
        updatedAt: completedAt
      }),
      checkpoint({
        checkpointId: "checkpoint-users:sync-windchill-principal-directory",
        targetObjectTypeId: "entityset:PrincipalMgmt/Users",
        lastSuccessfulRunId: "run-users",
        lastSuccessfulRunAt: completedAt,
        rowsMirrored: 1,
        updatedAt: completedAt
      })
    ]);

    expect(summary?.checkpointCount).toBe(4);
    expect(summary?.rowsMirrored).toBe(306);
    expect(summary?.targetObjectTypeIds).toEqual([
      "entityset:PrincipalMgmt/Groups",
      "entityset:PrincipalMgmt/LicenseGroups",
      "entityset:PrincipalMgmt/Principals",
      "entityset:PrincipalMgmt/Users"
    ]);
  });

  it("does not match a source-level coverage checkpoint to an entity sync", () => {
    expect(sourceLiveSyncCheckpointSummary(sync({
      objectRefs: ["entityset:ProdMgmt/Parts"]
    }), [checkpoint({
      targetObjectTypeId: "source-windchill-wrs-core"
    })])).toBeNull();
  });

  it("matches a configured PostgreSQL root sync through the persisted checkpoint identity", () => {
    const sourceId = "data-connection-project-one-source-postgres-one";
    const syncId = `${sourceId}:sync-postgresql-tables`;
    const summary = sourceLiveSyncCheckpointSummary(sync({
      id: syncId,
      sourceId,
      connectorSourceId: sourceId,
      connectorSyncId: syncId,
      objectRefs: []
    }), [checkpoint({
      checkpointId: `source-mirror-checkpoint:mirror-one:${syncId}`,
      sourceId,
      targetDatasetId: "dataset:project-one:postgres-contact-requests",
      targetObjectTypeId: "table:public.platform_admin_contact_requests"
    })]);

    expect(summary?.targetObjectTypeIds).toEqual(["table:public.platform_admin_contact_requests"]);
    expect(summary?.targetDatasets).toEqual(["dataset:project-one:postgres-contact-requests"]);
  });
});

function sync(overrides: Partial<DataConnectionSync> = {}): DataConnectionSync {
  return {
    id: "sync-windchill-documents-content",
    sourceId: "source-windchill-wrs-core",
    name: "Windchill documents",
    mode: "incremental",
    transactionType: "append",
    status: "ready",
    target: "WTDocument metadata and primary-content readiness",
    description: "Documents",
    schedule: "on demand",
    tools: ["sync.run"],
    blockers: [],
    objectRefs: ["entityset:DocMgmt/Documents"],
    ...overrides
  };
}

function checkpoint(overrides: Partial<DataConnectionSourceMirrorCheckpointRecord> = {}): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId: "checkpoint",
    mirrorId: "mirror",
    resourceId: "mirror-output-documents",
    resourceType: "dataset",
    projectId: "official-demo-project",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    mode: "incremental",
    status: "ready",
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:DocMgmt/Documents",
    createdAt: "2026-07-05T09:00:00.000Z",
    updatedAt: "2026-07-05T10:00:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror_checkpoint",
      sourceSystem: "PTC Windchill"
    },
    ...overrides
  };
}
