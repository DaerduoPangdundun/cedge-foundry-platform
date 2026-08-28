import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord
} from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createDataConnectionMirrorDatasetStore,
  dataConnectionMirroredDatasetRowEventsResponse,
  dataConnectionMirroredDatasetRowsResponse
} from "./mirror_dataset_store.js";

describe("Data Connection immutable mirror dataset read store", () => {
  it("does not expose a direct row-write capability", () => {
    const store = createDataConnectionMirrorDatasetStore({
      storage: { namespace: "runtime-one" },
      persistence: createMemoryPlatformPersistence()
    });

    assert.equal("writeRows" in store, false);
    assert.deepEqual(
      Object.keys(store).sort(),
      ["activeView", "activeViewRead", "listRowEvents", "listRows", "listRowsPage"]
    );
  });

  it("keeps the bounded read response and event-history contracts", () => {
    const event = mirroredRowEvent();
    const row = mirroredRow(event);
    const rows = dataConnectionMirroredDatasetRowsResponse([row]);
    const events = dataConnectionMirroredDatasetRowEventsResponse([event]);

    assert.equal(rows.kind, "data_connection_mirrored_dataset_rows");
    assert.equal(rows.summary.total, 1);
    assert.equal(rows.summary.active, 1);
    assert.equal(rows.storage.readSurface.proofChainInternalsExposed, false);
    assert.equal(events.kind, "data_connection_mirrored_dataset_row_events");
    assert.equal(events.summary.upserted, 1);
    assert.equal(events.summary.deleted, 0);
  });
});

function mirroredRowEvent(): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: "event-demo",
    rowId: "row-sr-100",
    mirrorId: "source-mirror-demo",
    runId: "mirror-run-demo",
    projectId: "demo-project",
    resourceId: "source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceInstanceId: "source-postgres-demo:instance",
    sourcePrimaryKey: "support_requests/SR-100",
    operation: "upsert",
    targetDatasetId: "dataset:support-requests",
    targetObjectTypeId: "objectType:SupportRequest",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: "sha256:row",
    payload: { requestId: "SR-100" },
    searchText: "SR-100 Pump vibration",
    committedAt: "2026-06-21T00:00:00.000Z",
    ingestedAt: "2026-06-21T00:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    }
  };
}

function mirroredRow(event: DataConnectionMirroredDatasetRowEventRecord): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: event.rowId,
    mirrorId: event.mirrorId,
    projectId: event.projectId,
    resourceId: event.resourceId,
    resourceType: event.resourceType,
    sourceId: event.sourceId,
    sourceInstanceId: event.sourceInstanceId,
    sourcePrimaryKey: event.sourcePrimaryKey,
    targetDatasetId: event.targetDatasetId,
    targetObjectTypeId: event.targetObjectTypeId,
    schemaVersion: event.schemaVersion,
    schemaDigest: event.schemaDigest,
    contentDigest: event.contentDigest,
    payload: event.payload,
    searchText: event.searchText,
    latestEventId: event.eventId,
    lastRunId: event.runId,
    active: true,
    firstSeenAt: event.committedAt,
    updatedAt: event.committedAt,
    diagnostics: event.diagnostics,
    provenance: event.provenance
  };
}
