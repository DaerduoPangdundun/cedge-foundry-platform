import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionSourceMirrorGovernanceResponse
} from "../data_connection.js";
import {
  platformDatasetKernelReadModel
} from "../platform_dataset_kernel.js";
import {
  platformMirrorKernelGovernanceFromDataConnection
} from "../platform_mirror_kernel.js";

export function mirroredRowEvent(): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: "event-1",
    rowId: "row-1",
    mirrorId: "mirror-1",
    runId: "run-1",
    projectId: "demo",
    resourceId: "windchill",
    resourceType: "data-connection-source",
    sourceId: "source-windchill",
    sourceInstanceId: "prod",
    sourcePrimaryKey: "WTPart:123",
    operation: "upsert",
    targetDatasetId: "dataset-parts",
    targetObjectTypeId: "Part",
    schemaVersion: "v2",
    schemaDigest: "schema-two",
    contentDigest: "content-one",
    payload: { number: "P-100" },
    searchText: "P-100 bracket",
    committedAt: "2026-06-22T01:00:00.000Z",
    ingestedAt: "2026-06-22T01:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "registry-1",
      sourceSystem: "Windchill",
      schemaGovernance: {
        schemaDigest: "schema-two",
        fieldFingerprint: "fields-two",
        artifacts: [],
        publication: {
          mode: "auto_published_projection",
          reviewState: "schema_changed_review_recommended",
          reason: "Changed fields need review."
        },
        change: {
          status: "changed",
          changedAt: "2026-06-22T01:00:00.000Z",
          addedFields: ["state"],
          removedFields: [],
          changedFields: ["name"]
        },
        evidence: ["schema review recommended"]
      }
    }
  };
}

function mirroredRowRecordFromEvent(
  rowEvent: DataConnectionMirroredDatasetRowEventRecord
): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: rowEvent.rowId,
    mirrorId: rowEvent.mirrorId,
    ...(rowEvent.projectId ? { projectId: rowEvent.projectId } : {}),
    ...(rowEvent.resourceId ? { resourceId: rowEvent.resourceId } : {}),
    ...(rowEvent.resourceType ? { resourceType: rowEvent.resourceType } : {}),
    sourceId: rowEvent.sourceId,
    ...(rowEvent.sourceInstanceId ? { sourceInstanceId: rowEvent.sourceInstanceId } : {}),
    sourcePrimaryKey: rowEvent.sourcePrimaryKey,
    ...(rowEvent.targetDatasetId ? { targetDatasetId: rowEvent.targetDatasetId } : {}),
    ...(rowEvent.targetObjectTypeId ? { targetObjectTypeId: rowEvent.targetObjectTypeId } : {}),
    ...(rowEvent.schemaVersion ? { schemaVersion: rowEvent.schemaVersion } : {}),
    ...(rowEvent.schemaDigest ? { schemaDigest: rowEvent.schemaDigest } : {}),
    contentDigest: rowEvent.contentDigest,
    payload: rowEvent.payload,
    ...(rowEvent.searchText ? { searchText: rowEvent.searchText } : {}),
    latestEventId: rowEvent.eventId,
    lastRunId: rowEvent.runId,
    active: true,
    firstSeenAt: rowEvent.committedAt,
    updatedAt: rowEvent.committedAt,
    diagnostics: rowEvent.diagnostics,
    provenance: rowEvent.provenance
  };
}

export function sourceMirrorGovernance(): DataConnectionSourceMirrorGovernanceResponse {
  const response: Omit<DataConnectionSourceMirrorGovernanceResponse, "kernel"> = {
    ok: true,
    kind: "data_connection_source_mirror_governance",
    generatedAt: "2026-06-22T01:00:00.000Z",
    health: {
      status: "attention",
      staleAfterSeconds: 3600,
      reasons: ["stale_mirrors"]
    },
    summary: {
      mirrors: {
        totalMirrors: 5,
        healthyMirrors: 3,
        runningMirrors: 1,
        laggingMirrors: 1,
        failedMirrors: 0,
        pausedMirrors: 1,
        staleMirrors: 1,
        maxLagSeconds: 120,
        latestSuccessfulRunAt: "2026-06-22T00:55:00.000Z",
        checkpoints: {
          total: 4,
          ready: 1,
          running: 1,
          replayRequired: 2,
          blocked: 1,
          paused: 0,
          due: 3,
          retryDue: 1,
          retryWaiting: 1,
          circuitOpen: 1,
          activeLeases: 0,
          expiredLeases: 1,
          maxConsecutiveFailures: 4,
          latestSuccessfulRunAt: "2026-06-22T00:55:00.000Z"
        },
        schemaReviews: {
          pending: 3,
          changed: 5,
          latestPendingRequestedAt: "2026-06-22T00:50:00.000Z"
        }
      },
      schemaSnapshots: {
        total: 7,
        changed: 4,
        unchanged: 2,
        firstSeen: 1,
        artifactCount: 9,
        fieldCount: 42
      },
      schemaReviews: {
        total: 6,
        pending: 3,
        approved: 2,
        rejected: 1,
        superseded: 0,
        changed: 5
      }
    }
  };
  return {
    ...response,
    kernel: platformDatasetKernelReadModel({
      generatedAt: response.generatedAt,
      mirror: platformMirrorKernelGovernanceFromDataConnection(response)
    })
  };
}
