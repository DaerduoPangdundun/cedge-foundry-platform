import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import {
  planDataConnectionStreamArchiveRetention,
  platformBlobRefBelongsToCollection,
  retireDataConnectionStreamArchive
} from "./stream_archive_retention.js";

const scope = { organizationId: "org-one", spaceId: "space-one", namespace: "runtime-one" };
const candidate = {
  archiveId: "archive-one",
  blobRef: "s3://platform-blobs/blob-space/scoped-collection/abc",
  sha256: "a".repeat(64),
  sizeBytes: 42,
  lastReceivedAt: "2025-01-01T00:00:00.000Z"
};

describe("Data Connection Stream archive retention", () => {
  it("plans only old manifests with no remaining record reference", async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const rows = await planDataConnectionStreamArchiveRetention({
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: [{
          archive_id: candidate.archiveId,
          blob_ref: candidate.blobRef,
          sha256: candidate.sha256,
          size_bytes: "42",
          last_received_at: candidate.lastReceivedAt
        }], rowCount: 1 } as never;
      }
    }, scope, "2025-08-01T00:00:00.000Z", 10);

    assert.deepEqual(rows, [candidate]);
    assert.match(calls[0]!.sql, /not exists[\s\S]+platform_data_connection_stream_records/);
    assert.deepEqual(calls[0]!.params, ["org-one", "space-one", "runtime-one", "2025-08-01T00:00:00.000Z", 10]);
  });

  it("holds the manifest lock across Blob deletion and exact manifest retirement", async () => {
    const calls: string[] = [];
    const client = {
      query: async (sql: string) => {
        calls.push(sql);
        if (calls.length === 3) return { rows: [candidate], rowCount: 1 } as never;
        if (calls.length === 4) return { rows: [], rowCount: 0 } as never;
        if (calls.length === 5) return { rows: [], rowCount: 1 } as never;
        return { rows: [], rowCount: null } as never;
      }
    };
    const deleted: string[] = [];
    const result = await retireDataConnectionStreamArchive(
      client,
      blobStore(async (blobRef) => { deleted.push(blobRef); return true; }),
      scope,
      candidate,
      "blob-space",
      "scoped-collection"
    );

    assert.equal(result.state, "retired");
    assert.deepEqual(deleted, [candidate.blobRef]);
    assert.equal(calls[0], "begin");
    assert.match(calls[2]!, /for update/);
    assert.match(calls.at(-2)!, /delete from platform_data_connection_stream_archives/);
    assert.equal(calls.at(-1), "commit");
  });

  it("preserves legacy or cross-scope collections without deleting their Blob", async () => {
    let blobDeletes = 0;
    const client = {
      query: async (sql: string) => {
        if (/select archive\.archive_id/.test(sql)) return { rows: [candidate], rowCount: 1 } as never;
        return { rows: [], rowCount: null } as never;
      }
    };
    const result = await retireDataConnectionStreamArchive(
      client,
      blobStore(async () => { blobDeletes += 1; return true; }),
      scope,
      candidate,
      "blob-space",
      "another-collection"
    );
    assert.equal(result.state, "legacy_collection_preserved");
    assert.equal(blobDeletes, 0);
  });

  it("matches only an exact namespace and collection", () => {
    assert.equal(platformBlobRefBelongsToCollection(candidate.blobRef, "blob-space", "scoped-collection"), true);
    assert.equal(platformBlobRefBelongsToCollection(candidate.blobRef, "blob", "space/scoped-collection"), false);
    assert.equal(platformBlobRefBelongsToCollection(candidate.blobRef, "blob-space", "scoped"), false);
  });
});

function blobStore(deleteBlob: PlatformBlobStore["delete"]): PlatformBlobStore {
  return {
    delete: deleteBlob,
    list: async () => [],
    read: async () => Buffer.alloc(0),
    stream: async function* () {},
    write: async () => { throw new Error("not used"); }
  };
}
