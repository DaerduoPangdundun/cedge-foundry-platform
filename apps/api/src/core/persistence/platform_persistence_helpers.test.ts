import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordQuery
} from "./platform_persistence_primitives.js";
import {
  PlatformConfiguredPersistenceError,
  PlatformPersistenceConflictError,
  comparePersistenceCursorTextDescending,
  decodePersistenceEventCursor,
  decodePersistenceRecordCursor,
  encodePersistenceEventCursor,
  listAllPersistenceRecords,
  persistenceRecordAfterCursor,
  persistenceEventAfterCursor,
  rethrowConfiguredPersistenceError
} from "./platform_persistence_helpers.js";

describe("platform persistence helpers", () => {
  it("uses the same binary text order for sorting and cursor continuation", () => {
    const ids = ["record-1000", "record-100", "record-999"]
      .sort(comparePersistenceCursorTextDescending);
    assert.deepEqual(ids, ["record-999", "record-1000", "record-100"]);
    assert.equal(
      persistenceRecordAfterCursor(
        { updatedAt: "2026-07-21T01:02:03.000Z", recordId: "record-1000" },
        { updatedAt: "2026-07-21T01:02:03.000Z", recordId: "record-999" }
      ),
      true
    );
  });

  it("round-trips immutable event cursors and applies descending keyset order", () => {
    const cursor = decodePersistenceEventCursor(encodePersistenceEventCursor({
      createdAt: "2026-07-21T01:02:03.000Z",
      eventId: "event-20"
    }));
    assert.deepEqual(cursor, { createdAt: "2026-07-21T01:02:03.000Z", eventId: "event-20" });
    assert.equal(persistenceEventAfterCursor({ createdAt: "2026-07-21T01:02:02.000Z", eventId: "event-99" }, cursor!), true);
    assert.equal(persistenceEventAfterCursor({ createdAt: "2026-07-21T01:02:03.000Z", eventId: "event-19" }, cursor!), true);
    assert.equal(persistenceEventAfterCursor({ createdAt: "2026-07-21T01:02:03.000Z", eventId: "event-21" }, cursor!), false);
    assert.throws(() => decodePersistenceEventCursor("not-json"), /invalid persistence event cursor/);
  });

  it("scans all records with cursor continuation after the first page", async () => {
    const records: Array<PlatformPersistenceRecord<{ value: number }>> = [
      record("record-3", "2026-06-13T00:00:03.000Z", 3),
      record("record-2", "2026-06-13T00:00:02.000Z", 2),
      record("record-1", "2026-06-13T00:00:01.000Z", 1)
    ];
    const queries: PlatformPersistenceRecordQuery[] = [];

    const result = await listAllPersistenceRecords<{ value: number }>({
      listRecords: async <T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]> => {
        queries.push(query);
        const cursor = decodePersistenceRecordCursor(query.cursor);
        const matched = records.filter((item) => !cursor || persistenceRecordAfterCursor(item, cursor));
        return matched.slice(0, query.limit ?? 500) as Array<PlatformPersistenceRecord<T>>;
      }
    }, {
      namespace: "foundry",
      area: "core",
      recordType: "example",
      offset: 100
    }, 2);

    assert.deepEqual(result.map((item) => item.recordId), ["record-3", "record-2", "record-1"]);
    assert.equal(queries.length, 2);
    assert.equal(queries[0]?.cursor, undefined);
    assert.equal(queries[0]?.offset, undefined);
    assert.equal(typeof queries[1]?.cursor, "string");
    assert.equal(queries[1]?.offset, undefined);
  });

  it("fails closed when a full-scan cursor does not advance", async () => {
    const repeated = [
      record("record-2", "2026-06-13T00:00:02.000Z", 2),
      record("record-1", "2026-06-13T00:00:01.000Z", 1)
    ];
    await assert.rejects(
      () => listAllPersistenceRecords({
        listRecords: async <T>() => repeated as Array<PlatformPersistenceRecord<T>>
      }, {
        namespace: "foundry",
        area: "core",
        recordType: "example"
      }, 2),
      /full-scan cursor did not advance/
    );
  });

  it("fails closed before a full scan exceeds its record budget", async () => {
    const records = [
      record("record-3", "2026-06-13T00:00:03.000Z", 3),
      record("record-2", "2026-06-13T00:00:02.000Z", 2),
      record("record-1", "2026-06-13T00:00:01.000Z", 1)
    ];
    await assert.rejects(
      () => listAllPersistenceRecords({
        listRecords: async <T>(query: PlatformPersistenceRecordQuery) => {
          const cursor = decodePersistenceRecordCursor(query.cursor);
          return records
            .filter((item) => !cursor || persistenceRecordAfterCursor(item, cursor))
            .slice(0, query.limit) as Array<PlatformPersistenceRecord<T>>;
        }
      }, {
        namespace: "foundry",
        area: "core",
        recordType: "example"
      }, 2, 2),
      /full scan exceeds 2 records/
    );
  });

  it("surfaces ready persistence write failures without reporting a false not-ready state", () => {
    assert.throws(
      () => rethrowConfiguredPersistenceError({
        status: () => ({
          backend: "postgres",
          state: "ready"
        })
      } as never, new Error("duplicate key value violates unique constraint"), "Persist platform project resource"),
      (error: unknown) => {
        assert.ok(error instanceof PlatformConfiguredPersistenceError);
        assert.equal(
          error.publicMessage,
          "Persist platform project resource failed while configured postgres persistence is ready: duplicate key value violates unique constraint"
        );
        return true;
      }
    );
  });

  it("preserves optimistic concurrency conflicts as HTTP 409 errors", () => {
    const conflict = new PlatformPersistenceConflictError("record changed before write");
    assert.throws(
      () => rethrowConfiguredPersistenceError({
        status: () => ({ backend: "postgres", state: "ready" })
      } as never, conflict, "Persist platform project resource"),
      (error: unknown) => error === conflict && conflict.status === 409
    );
  });

  it("redacts credentials in public ready persistence failure details", () => {
    assert.throws(
      () => rethrowConfiguredPersistenceError({
        status: () => ({
          backend: "postgres",
          state: "ready"
        })
      } as never, new Error("connect ECONNREFUSED postgres://app:secret@127.0.0.1:5432/db"), "Persist platform project resource"),
      (error: unknown) => {
        assert.ok(error instanceof PlatformConfiguredPersistenceError);
        assert.equal(
          error.publicMessage,
          "Persist platform project resource failed while configured postgres persistence is ready: connect ECONNREFUSED postgres://app:<redacted>@127.0.0.1:5432/db"
        );
        return true;
      }
    );
  });
});

function record(recordId: string, updatedAt: string, value: number): PlatformPersistenceRecord<{ value: number }> {
  return {
    namespace: "foundry",
    area: "core",
    recordType: "example",
    recordId,
    payload: { value },
    createdAt: updatedAt,
    updatedAt
  };
}
