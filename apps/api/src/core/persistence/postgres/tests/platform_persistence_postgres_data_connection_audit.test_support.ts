import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import { OFFICIAL_DEMO_PROJECT_ID } from "#shared/projects";

export function sourceMirrorCheckpointRecord(
  overrides: Partial<DataConnectionSourceMirrorCheckpointRecord> = {}
): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId: "source-mirror-checkpoint:mirror-postgres-demo",
    mirrorId: "mirror-postgres-demo",
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "postgres-source",
    resourceType: "data-connection-source",
    sourceId: "source-postgresql",
    sourceName: "PostgreSQL",
    sourceInstanceId: "source-postgresql:demo",
    mode: "incremental",
    status: "ready",
    targetDatasetId: "dataset:postgres-source",
    targetObjectTypeId: "ontology:PostgresRecord",
    checkpoint: "lsn:16/B374D848",
    watermark: "2026-06-21T00:30:00.000Z",
    schemaVersion: "v1",
    schemaDigest: "schema-digest-one",
    lastRunId: "mirror-run-postgres-demo",
    lastSuccessfulRunId: "mirror-run-postgres-demo",
    lastSuccessfulRunAt: "2026-06-21T00:05:00.000Z",
    rowsMirrored: 10_000,
    bytesMirrored: 2_000_000,
    createdAt: "2026-06-21T00:00:00.000Z",
    updatedAt: "2026-06-21T00:05:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror_checkpoint",
      registryVersion: "registry-v1",
      sourceSystem: "postgresql"
    },
    ...overrides
  };
}

export function mirrorSchemaSnapshotRecord(
  overrides: Partial<DataConnectionMirrorSchemaSnapshotRecord> = {}
): DataConnectionMirrorSchemaSnapshotRecord {
  return {
    snapshotId: "mirror-schema-snapshot:mirror-run-postgres-demo",
    mirrorId: "mirror-postgres-demo",
    runId: "mirror-run-postgres-demo",
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "postgres-source",
    resourceType: "data-connection-source",
    sourceId: "source-postgresql",
    sourceName: "PostgreSQL",
    sourceInstanceId: "source-postgresql:demo",
    mode: "incremental",
    targetDatasetId: "dataset:postgres-source",
    targetObjectTypeId: "ontology:PostgresRecord",
    schemaVersion: "v2",
    schemaDigest: "schema-digest-two",
    previousSchemaDigest: "schema-digest-one",
    fieldFingerprint: "field-fingerprint-two",
    previousFieldFingerprint: "field-fingerprint-one",
    change: {
      status: "changed",
      changedAt: "2026-06-21T00:31:00.000Z",
      previousFieldFingerprint: "field-fingerprint-one",
      previousSchemaDigest: "schema-digest-one",
      addedFields: ["artifact:support_requests.priority"],
      removedFields: [],
      changedFields: []
    },
    artifacts: [{
      artifactId: "artifact:support_requests",
      name: "Support requests",
      fieldCount: 2,
      fields: [
        { name: "id", type: "TEXT" },
        { name: "priority", type: "TEXT" }
      ]
    }],
    artifactCount: 1,
    fieldCount: 2,
    recordedAt: "2026-06-21T00:31:00.000Z",
    evidence: ["Mirror mirror-postgres-demo"],
    provenance: {
      provider: "source_mirror_schema_snapshot",
      sourceSystem: "postgresql",
      registryVersion: "registry-v1"
    },
    ...overrides
  };
}

export function mirrorSchemaReviewRecord(
  overrides: Partial<DataConnectionMirrorSchemaReviewRecord> = {}
): DataConnectionMirrorSchemaReviewRecord {
  return {
    reviewId: "mirror-schema-review-postgres-demo",
    mirrorId: "mirror-postgres-demo",
    runId: "mirror-run-postgres-demo",
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "postgres-source",
    resourceType: "data-connection-source",
    sourceId: "source-postgresql",
    sourceName: "PostgreSQL",
    sourceInstanceId: "source-postgresql:demo",
    schemaDigest: "schema-digest-two",
    previousSchemaDigest: "schema-digest-one",
    fieldFingerprint: "field-fingerprint-two",
    previousFieldFingerprint: "field-fingerprint-one",
    change: {
      status: "changed",
      changedAt: "2026-06-21T00:31:00.000Z",
      previousFieldFingerprint: "field-fingerprint-one",
      previousSchemaDigest: "schema-digest-one",
      addedFields: ["artifact:support_requests.priority"],
      removedFields: [],
      changedFields: []
    },
    status: "pending",
    requestedAt: "2026-06-21T00:31:00.000Z",
    evidence: ["Mirror mirror-postgres-demo"],
    provenance: {
      provider: "source_mirror_schema_review",
      sourceSystem: "postgresql",
      registryVersion: "registry-v1"
    },
    ...overrides
  };
}
