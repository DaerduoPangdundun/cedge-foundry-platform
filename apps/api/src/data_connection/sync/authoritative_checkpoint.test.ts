import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import { dataConnectionSyncRequestWithAuthoritativeCheckpoint } from "./authoritative_checkpoint.js";

describe("authoritative Data Connection checkpoints", () => {
  it("replaces an untrusted caller cursor with the persisted target checkpoint", async () => {
    const request = await dataConnectionSyncRequestWithAuthoritativeCheckpoint({
      syncIds: ["sync-orders"],
      transactionType: "append",
      objectRefs: ["table:public.orders"],
      projectId: "project-one",
      sourceCursor: "0/FFFFFFFF",
      checkpointBefore: "0/FFFFFFFF"
    }, registry(), store([
      checkpoint({ checkpoint: "0/16B6A80" })
    ]));

    assert.equal(request.sourceCursor, "0/16B6A80");
    assert.equal(request.checkpointBefore, "0/16B6A80");
  });

  it("drops caller cursors when no unambiguous committed checkpoint exists", async () => {
    const missing = await dataConnectionSyncRequestWithAuthoritativeCheckpoint({
      syncIds: ["sync-orders"],
      transactionType: "append",
      objectRefs: ["table:public.orders"],
      sourceCursor: "0/FFFFFFFF"
    }, registry(), store([]));
    const ambiguous = await dataConnectionSyncRequestWithAuthoritativeCheckpoint({
      syncIds: ["sync-orders"],
      transactionType: "append",
      sourceCursor: "0/FFFFFFFF"
    }, registry(), store([
      checkpoint({ checkpointId: "checkpoint-orders", checkpoint: "0/16B6A80", targetObjectTypeId: "table:public.orders" }),
      checkpoint({ checkpointId: "checkpoint-items", checkpoint: "0/16B6B00", targetObjectTypeId: "table:public.items" })
    ]));

    assert.equal(missing.sourceCursor, undefined);
    assert.equal(missing.checkpointBefore, undefined);
    assert.equal(ambiguous.sourceCursor, undefined);
    assert.equal(ambiguous.checkpointBefore, undefined);
  });

  it("uses replayFromCheckpoint after a failed attempt and removes cursors from snapshots", async () => {
    const replay = await dataConnectionSyncRequestWithAuthoritativeCheckpoint({
      syncIds: ["sync-orders"],
      transactionType: "append",
      objectRefs: ["table:public.orders"]
    }, registry(), store([
      checkpoint({
        status: "replay_required",
        checkpoint: "0/16B6B00",
        replayFromCheckpoint: "0/16B6A80"
      })
    ]));
    const snapshot = await dataConnectionSyncRequestWithAuthoritativeCheckpoint({
      syncIds: ["sync-orders"],
      transactionType: "snapshot",
      sourceCursor: "0/FFFFFFFF",
      checkpointBefore: "0/FFFFFFFF"
    }, registry(), store([
      checkpoint({ checkpoint: "0/16B6A80" })
    ]));

    assert.equal(replay.checkpointBefore, "0/16B6A80");
    assert.equal(snapshot.sourceCursor, undefined);
    assert.equal(snapshot.checkpointBefore, undefined);
  });
});

function registry(): Pick<DataConnectionRegistryResponse, "syncs"> {
  return {
    syncs: [{
      id: "sync-orders",
      sourceId: "source-postgres",
      name: "Orders CDC",
      mode: "incremental",
      status: "ready",
      target: "Orders",
      description: "Orders CDC",
      schedule: "manual",
      tools: [],
      blockers: []
    }]
  };
}

function checkpoint(overrides: Partial<DataConnectionSourceMirrorCheckpointRecord> = {}): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId: "checkpoint-orders",
    mirrorId: "mirror-orders",
    projectId: "project-one",
    sourceId: "source-postgres",
    sourceName: "PostgreSQL",
    mode: "cdc",
    status: "ready",
    targetObjectTypeId: "table:public.orders",
    checkpoint: "0/16B6A80",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:01:00.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror_checkpoint", sourceSystem: "PostgreSQL" },
    ...overrides
  };
}

function store(checkpoints: DataConnectionSourceMirrorCheckpointRecord[]) {
  return {
    resolveCheckpointCursor: async (options: { sourceId?: string; targetObjectTypeIds?: string[] }) => {
      const targetObjectTypeIds = new Set(options.targetObjectTypeIds ?? []);
      const cursors = new Set(checkpoints
        .filter((checkpoint) => !options.sourceId || checkpoint.sourceId === options.sourceId)
        .filter((checkpoint) => !targetObjectTypeIds.size
          || Boolean(checkpoint.targetObjectTypeId && targetObjectTypeIds.has(checkpoint.targetObjectTypeId)))
        .filter((checkpoint) => checkpoint.mode !== "snapshot")
        .filter((checkpoint) => checkpoint.status === "ready"
          || checkpoint.status === "running"
          || checkpoint.status === "replay_required")
        .map((checkpoint) => (checkpoint.replayFromCheckpoint ?? checkpoint.checkpoint)?.trim())
        .filter((cursor): cursor is string => Boolean(cursor)));
      const values = [...cursors];
      return {
        ...(values.length === 1 ? { cursor: values[0] } : {}),
        ambiguous: values.length > 1,
        matchedDistinctCursors: Math.min(values.length, 2)
      };
    }
  };
}
