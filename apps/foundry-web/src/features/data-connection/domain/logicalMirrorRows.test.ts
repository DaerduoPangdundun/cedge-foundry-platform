import { describe, expect, it } from "vitest";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import {
  currentCheckpointMirroredRows,
  currentCheckpointSchemaReviews,
  currentReadyMirrorCheckpoints
} from "./logicalMirrorRows";

describe("currentCheckpointMirroredRows", () => {
  it("exposes only rows owned by the latest ready checkpoint generation", () => {
    const rows = [
      row("current", "run-current"),
      row("historical", "run-old"),
      row("other-mirror", "run-current", "mirror-old")
    ];
    const checkpoints = [
      checkpoint("checkpoint-current", "2026-07-12T06:00:00.000Z", "run-current"),
      checkpoint("checkpoint-old", "2026-07-12T05:00:00.000Z", "run-old")
    ];

    expect(currentCheckpointMirroredRows(rows, checkpoints).map((candidate) => candidate.rowId)).toEqual(["current"]);
    expect(currentReadyMirrorCheckpoints(checkpoints).map((candidate) => candidate.checkpointId)).toEqual(["checkpoint-current"]);
  });

  it("does not infer a current generation from a checkpoint without lastSuccessfulRunId", () => {
    const checkpointWithoutRun = checkpoint("checkpoint-current", "2026-07-12T06:00:00.000Z", "");
    delete checkpointWithoutRun.lastSuccessfulRunId;

    expect(currentCheckpointMirroredRows([row("unowned", "run-current")], [checkpointWithoutRun])).toEqual([]);
  });

  it("does not expose a pending review from an older run of the same publication", () => {
    const current = checkpoint("checkpoint-current", "2026-07-12T06:00:00.000Z", "run-current");
    const staleReview: DataConnectionMirrorSchemaReviewRecord = {
      reviewId: "review-old",
      mirrorId: current.mirrorId,
      runId: "run-old",
      projectId: current.projectId,
      resourceId: current.resourceId,
      resourceType: current.resourceType,
      sourceId: current.sourceId,
      sourceName: current.sourceName,
      targetDatasetId: current.targetDatasetId,
      targetObjectTypeId: current.targetObjectTypeId,
      fieldFingerprint: "fields-old",
      change: { status: "changed", changedAt: current.updatedAt, addedFields: [], removedFields: [], changedFields: [] },
      status: "pending",
      requestedAt: current.updatedAt,
      evidence: [],
      provenance: { provider: "source_mirror_schema_review", sourceSystem: "Windchill" }
    };

    expect(currentCheckpointSchemaReviews([staleReview], [current])).toEqual([]);
    expect(currentCheckpointSchemaReviews([{ ...staleReview, runId: "run-current" }], [current])).toHaveLength(1);
  });
});

function row(rowId: string, lastRunId: string, mirrorId = "mirror-current"): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId,
    mirrorId,
    resourceId: "resource-current",
    resourceType: "dataset",
    projectId: "project-one",
    sourceId: "source-one",
    sourcePrimaryKey: rowId,
    targetDatasetId: "dataset-one",
    targetObjectTypeId: "entityset:ProdMgmt/Parts",
    contentDigest: `digest-${rowId}`,
    payload: { id: rowId },
    latestEventId: `event-${rowId}`,
    lastRunId,
    active: true,
    firstSeenAt: "2026-07-12T00:00:00.000Z",
    updatedAt: "2026-07-12T06:00:00.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "Windchill" }
  };
}

function checkpoint(
  checkpointId: string,
  updatedAt: string,
  lastSuccessfulRunId: string
): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId,
    mirrorId: "mirror-current",
    resourceId: "resource-current",
    resourceType: "dataset",
    projectId: "project-one",
    sourceId: "source-one",
    sourceName: "Windchill",
    mode: "snapshot",
    status: "ready",
    targetDatasetId: "dataset-one",
    targetObjectTypeId: "entityset:ProdMgmt/Parts",
    lastSuccessfulRunId,
    rowsMirrored: 1,
    createdAt: updatedAt,
    updatedAt,
    diagnostics: [],
    provenance: { provider: "source_mirror_checkpoint", sourceSystem: "Windchill" }
  };
}
