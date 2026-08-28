import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio Iceberg metadata tables", () => {
  it("queries truthful snapshot metadata using the official table.snapshots relation", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-snapshots-metadata-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE TABLE snapshot_metadata_target (id LONG, status STRING)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "INSERT INTO snapshot_metadata_target VALUES (1, 'ready'), (2, 'review')"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "UPDATE snapshot_metadata_target SET status = 'cleared' WHERE id = 2"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "DELETE FROM snapshot_metadata_target WHERE id = 1"
    }, { projectId: "project-one" });
    const workspace = await service.workspace({ projectId: "project-one" });
    const path = workspace.folders
      .flatMap((folder) => folder.tables)
      .find((table) => table.id === "snapshot_metadata_target")!.path;

    const response = await service.execute({
      sql: `SELECT * FROM \`${path}\`.snapshots ORDER BY snapshot_id`
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map(({ id, type, nullable }) => ({
      id,
      type,
      nullable
    })), [
      { id: "committed_at", type: "timestamp", nullable: false },
      { id: "snapshot_id", type: "long", nullable: false },
      { id: "parent_id", type: "long", nullable: true },
      { id: "operation", type: "string", nullable: false },
      { id: "manifest_list", type: "string", nullable: true },
      { id: "summary", type: "map", nullable: false }
    ]);
    assert.deepEqual(response.execution.result.rows.map((row) => ({
      snapshot_id: row.snapshot_id,
      parent_id: row.parent_id,
      operation: row.operation,
      manifest_list: row.manifest_list,
      summary: row.summary
    })), [
      {
        snapshot_id: 1,
        parent_id: null,
        operation: "append",
        manifest_list: null,
        summary: { "total-records": "0", "sql-studio.operation": "create" }
      },
      {
        snapshot_id: 2,
        parent_id: 1,
        operation: "append",
        manifest_list: null,
        summary: { "total-records": "2", "sql-studio.operation": "insert" }
      },
      {
        snapshot_id: 3,
        parent_id: 2,
        operation: "overwrite",
        manifest_list: null,
        summary: { "total-records": "2", "sql-studio.operation": "update" }
      },
      {
        snapshot_id: 4,
        parent_id: 3,
        operation: "delete",
        manifest_list: null,
        summary: { "total-records": "1", "sql-studio.operation": "delete" }
      }
    ]);
  });

  it("queries official history and refs metadata from committed snapshots and references", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-history-refs-metadata-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE TABLE history_refs_target (id LONG)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "INSERT INTO history_refs_target VALUES (1)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE history_refs_target CREATE TAG release AS OF VERSION 1 RETAIN 14 DAYS"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE history_refs_target CREATE BRANCH audit AS OF VERSION 2 RETAIN 30 DAYS WITH SNAPSHOT RETENTION 5 SNAPSHOTS 10 DAYS"
    }, { projectId: "project-one" });
    const workspace = await service.workspace({ projectId: "project-one" });
    const path = workspace.folders
      .flatMap((folder) => folder.tables)
      .find((table) => table.id === "history_refs_target")!.path;

    const history = await service.execute({
      sql: `SELECT * FROM \`${path}\`.history ORDER BY snapshot_id`
    }, { projectId: "project-one" });
    assert.deepEqual(history.execution.result.columns.map(({ id, type, nullable }) => ({
      id,
      type,
      nullable
    })), [
      { id: "made_current_at", type: "timestamp", nullable: false },
      { id: "snapshot_id", type: "long", nullable: false },
      { id: "parent_id", type: "long", nullable: true },
      { id: "is_current_ancestor", type: "boolean", nullable: false }
    ]);
    assert.deepEqual(history.execution.result.rows.map((row) => ({
      snapshot_id: row.snapshot_id,
      parent_id: row.parent_id,
      is_current_ancestor: row.is_current_ancestor
    })), [
      { snapshot_id: 1, parent_id: null, is_current_ancestor: true },
      { snapshot_id: 2, parent_id: 1, is_current_ancestor: true }
    ]);

    const joinedHistory = await service.execute({
      sql: [
        "SELECT h.snapshot_id, s.operation, h.is_current_ancestor",
        `FROM \`${path}\`.history h`,
        `JOIN \`${path}\`.snapshots s ON h.snapshot_id = s.snapshot_id`,
        "ORDER BY h.snapshot_id"
      ].join(" ")
    }, { projectId: "project-one" });
    assert.deepEqual(joinedHistory.execution.result.rows, [
      { snapshot_id: 1, operation: "append", is_current_ancestor: true },
      { snapshot_id: 2, operation: "append", is_current_ancestor: true }
    ]);

    const refs = await service.execute({
      sql: `SELECT * FROM \`${path}\`.refs ORDER BY name`
    }, { projectId: "project-one" });
    assert.deepEqual(refs.execution.result.columns.map(({ id, type, nullable }) => ({
      id,
      type,
      nullable
    })), [
      { id: "name", type: "string", nullable: false },
      { id: "type", type: "string", nullable: false },
      { id: "snapshot_id", type: "long", nullable: false },
      { id: "max_reference_age_in_ms", type: "long", nullable: true },
      { id: "min_snapshots_to_keep", type: "long", nullable: true },
      { id: "max_snapshot_age_in_ms", type: "long", nullable: true }
    ]);
    assert.deepEqual(refs.execution.result.rows, [
      {
        name: "audit",
        type: "BRANCH",
        snapshot_id: 2,
        max_reference_age_in_ms: 2_592_000_000,
        min_snapshots_to_keep: 5,
        max_snapshot_age_in_ms: 864_000_000
      },
      {
        name: "main",
        type: "BRANCH",
        snapshot_id: 2,
        max_reference_age_in_ms: null,
        min_snapshots_to_keep: null,
        max_snapshot_age_in_ms: null
      },
      {
        name: "release",
        type: "TAG",
        snapshot_id: 1,
        max_reference_age_in_ms: 1_209_600_000,
        min_snapshots_to_keep: null,
        max_snapshot_age_in_ms: null
      }
    ]);
  });

  it("fails closed for unknown and non-Iceberg metadata relations", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-invalid-metadata-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE TABLE parquet_metadata_target (id LONG) USING parquet"
    }, { projectId: "project-one" });
    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM `missing_table`.snapshots"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { details?: Record<string, unknown> };
        assert.equal(
          queryError.details?.code,
          SQL_STUDIO_QUERY_ERROR_CODES.invalidVersionReference
        );
        return true;
      }
    );
    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM `parquet_metadata_target`.history"
      }, { projectId: "project-one" }),
      /only available for Iceberg/u
    );
  });
});
