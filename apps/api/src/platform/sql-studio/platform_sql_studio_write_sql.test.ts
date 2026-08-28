import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio managed table writes", () => {
  it("creates a typed table, inserts official VALUES rows, and queries the persisted result", async () => {
    const service = writeService();
    const created = await service.execute({
      sql: "CREATE TABLE readiness_status (id INT, status STRING, score DOUBLE, active BOOLEAN)"
    }, { projectId: "project-one" });

    assert.equal(created.execution.savedTable?.id, "readiness_status");
    assert.deepEqual(
      created.execution.result.columns.map((column) => [column.id, column.type]),
      [
        ["id", "long"],
        ["status", "string"],
        ["score", "double"],
        ["active", "boolean"]
      ]
    );
    assert.equal(created.execution.result.rowCount, 0);

    const inserted = await service.execute({
      sql: `
        INSERT INTO readiness_status
        VALUES
          (1, 'ready', 98.5, true),
          (2, 'review', 72, false)
      `
    }, { projectId: "project-one" });

    assert.equal(inserted.execution.rowLimit, 2);
    assert.deepEqual(inserted.execution.savedTable?.rows, [
      { id: 1, status: "ready", score: 98.5, active: true },
      { id: 2, status: "review", score: 72, active: false }
    ]);
    const queried = await service.execute({
      sql: "SELECT id, status FROM readiness_status ORDER BY id"
    }, { projectId: "project-one" });
    assert.deepEqual(queried.execution.result.rows, [
      { id: 1, status: "ready" },
      { id: 2, status: "review" }
    ]);
  });

  it("inserts a governed SELECT with explicit target columns and preserves source lineage", async () => {
    const service = writeService();
    await service.execute({
      sql: "CREATE TABLE visit_statuses (visit_id LONG, status STRING, note STRING)"
    }, { projectId: "project-one" });

    const inserted = await service.execute({
      sql: `
        INSERT INTO visit_statuses (visit_id, status)
        SELECT business_id, status
        FROM service_visits
        WHERE business_id <= 2
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(inserted.execution.result.rows, [
      { visit_id: 1, status: "completed", note: null },
      { visit_id: 2, status: "completed", note: null }
    ]);
    assert.deepEqual(inserted.execution.result.inputs, ["service_visits"]);
    const workspace = await service.workspace({ projectId: "project-one" });
    assert.equal(workspace.lineage.edges.some((edge) =>
      edge.from === "service_visits" && edge.to === "visit_statuses"
    ), true);
    assert.deepEqual(workspace.history.slice(0, 2).map((item) => item.label), [
      "Rows inserted",
      "Table created"
    ]);
  });

  it("keeps multiple managed tables and supports non-replacing CREATE TABLE AS SELECT", async () => {
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-write-multiple-test" },
      persistence
    });
    await service.execute({
      sql: "CREATE TABLE status_codes (id INT, label STRING)"
    }, { projectId: "project-one" });
    const createdFromQuery = await service.execute({
      sql: "CREATE TABLE visit_copy AS SELECT business_id, status FROM service_visits LIMIT 2"
    }, { projectId: "project-one" });

    assert.equal(createdFromQuery.execution.savedTable?.id, "visit_copy");
    const reloaded = await createSqlStudioService({
      storage: { namespace: "sql-studio-write-multiple-test" },
      persistence
    }).workspace({ projectId: "project-one" });
    const analyticsTables = reloaded.folders.find((folder) => folder.id === "analytics_tables")?.tables ?? [];
    assert.deepEqual(analyticsTables.map((table) => table.id), ["visit_copy", "status_codes"]);
  });

  it("fails closed for duplicate targets, mirror writes, and incompatible insert schemas", async () => {
    const service = writeService();
    await service.execute({
      sql: "CREATE TABLE guarded_target (id INT, status STRING)"
    }, { projectId: "project-one" });

    const cases: Array<[string, string]> = [
      [
        "CREATE TABLE guarded_target (id INT)",
        SQL_STUDIO_QUERY_ERROR_CODES.writeConflict
      ],
      [
        "INSERT INTO service_visits VALUES (1)",
        SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
      ],
      [
        "INSERT INTO guarded_target VALUES ('not-an-id', 'ready')",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "INSERT INTO guarded_target (missing) VALUES (1)",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ]
    ];
    for (const [sql, code] of cases) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.details?.code, code);
          return true;
        }
      );
    }
  });

  it("requires OR REPLACE when a CTAS target already exists", async () => {
    const service = writeService();
    await service.execute({
      sql: "CREATE TABLE visit_copy AS SELECT business_id FROM service_visits LIMIT 1"
    }, { projectId: "project-one" });
    await assert.rejects(
      () => service.execute({
        sql: "CREATE TABLE visit_copy AS SELECT business_id FROM service_visits LIMIT 2"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 409);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.writeConflict);
        return true;
      }
    );
    const replaced = await service.execute({
      sql: "CREATE OR REPLACE TABLE visit_copy AS SELECT business_id FROM service_visits LIMIT 2"
    }, { projectId: "project-one" });
    assert.equal(replaced.execution.result.rowCount, 2);
  });

  it("stores official Iceberg format, partition, and table property metadata", async () => {
    const service = writeService();
    const created = await service.execute({
      sql: `
        CREATE TABLE readiness_events (
          id LONG,
          occurred_at TIMESTAMP,
          status STRING
        )
        USING iceberg
        PARTITIONED BY (days(occurred_at), bucket(16, id))
        TBLPROPERTIES (
          'write.format.default'='parquet',
          'write.parquet.compression-codec'='zstd'
        )
      `
    }, { projectId: "project-one" });

    assert.equal(created.execution.savedTable?.tableFormat, "iceberg");
    assert.deepEqual(created.execution.savedTable?.partitionExpressions, [
      "days(occurred_at)",
      "bucket(16, id)"
    ]);
    assert.deepEqual(created.execution.savedTable?.tableProperties, {
      "write.format.default": "parquet",
      "write.parquet.compression-codec": "zstd"
    });
  });

  it("defaults created tables to Iceberg and supports explicit schema replacement", async () => {
    const service = writeService();
    const created = await service.execute({
      sql: "CREATE TABLE replaceable_table (id LONG)"
    }, { projectId: "project-one" });
    assert.equal(created.execution.savedTable?.tableFormat, "iceberg");

    await service.execute({
      sql: "INSERT INTO replaceable_table VALUES (1)"
    }, { projectId: "project-one" });
    const replaced = await service.execute({
      sql: "CREATE OR REPLACE TABLE replaceable_table (id LONG, status STRING)"
    }, { projectId: "project-one" });

    assert.deepEqual(replaced.execution.savedTable?.columns.map((column) => column.id), [
      "id",
      "status"
    ]);
    assert.deepEqual(replaced.execution.savedTable?.rows, []);
  });

  it("creates readable Parquet CTAS output but rejects every DML operation", async () => {
    const service = writeService();
    const created = await service.execute({
      sql: `
        CREATE TABLE parquet_visit_copy USING parquet AS
        SELECT business_id, status FROM service_visits LIMIT 2
      `
    }, { projectId: "project-one" });

    assert.equal(created.execution.savedTable?.tableFormat, "parquet");
    const queried = await service.execute({
      sql: "SELECT business_id, status FROM parquet_visit_copy ORDER BY business_id"
    }, { projectId: "project-one" });
    assert.equal(queried.execution.result.rowCount, 2);

    for (const sql of [
      "INSERT INTO parquet_visit_copy VALUES (3, 'ready')",
      "UPDATE parquet_visit_copy SET status = 'ready' WHERE business_id = 1",
      "DELETE FROM parquet_visit_copy WHERE business_id = 1"
    ]) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { details?: Record<string, unknown> };
          assert.equal(
            queryError.details?.code,
            SQL_STUDIO_QUERY_ERROR_CODES.writeFormatReadOnly
          );
          return true;
        }
      );
    }
  });

  it("fails closed for invalid formats, partition metadata, and mirror replacement", async () => {
    const service = writeService();
    const cases: Array<[string, string]> = [
      [
        "CREATE TABLE invalid_format (id LONG) USING csv",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "CREATE TABLE parquet_partition (id LONG) USING parquet PARTITIONED BY (id)",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "CREATE TABLE missing_partition_column (id LONG) PARTITIONED BY (days(missing))",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "CREATE TABLE duplicate_properties (id LONG) TBLPROPERTIES ('key'='a', 'key'='b')",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "CREATE OR REPLACE TABLE service_visits (id LONG)",
        SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
      ]
    ];

    for (const [sql, code] of cases) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { details?: Record<string, unknown> };
          assert.equal(queryError.details?.code, code);
          return true;
        }
      );
    }
  });

  it("commits official transaction blocks atomically as one history job", async () => {
    const service = writeService();
    const committed = await service.execute({
      sql: `
        BEGIN;
        CREATE TABLE transaction_readiness (id LONG, status STRING);
        ALTER TABLE transaction_readiness ALTER COLUMN id SET NOT NULL;
        INSERT INTO transaction_readiness VALUES (1, 'ready'), (2, 'review');
        UPDATE transaction_readiness SET status = 'cleared' WHERE id = 2;
        COMMIT;
      `
    }, { projectId: "project-one" });

    assert.deepEqual(committed.execution.transaction, {
      statementCount: 4,
      writeStatementCount: 4,
      resultTableIds: ["transaction_readiness"]
    });
    assert.deepEqual(committed.execution.savedTable?.rows, [
      { id: 1, status: "ready" },
      { id: 2, status: "cleared" }
    ]);
    assert.equal(committed.workspace.history[0]?.label, "Transaction committed");
    assert.equal(committed.workspace.history[0]?.sql?.includes("BEGIN;"), true);
    assert.equal(
      committed.workspace.history.filter((item) => item.sql?.includes("transaction_readiness")).length,
      1
    );
    assert.deepEqual(committed.execution.savedTable?.snapshotSummary, undefined);
    const committedTable = committed.workspace.folders
      .flatMap((folder) => folder.tables)
      .find((table) => table.id === "transaction_readiness");
    assert.equal(committedTable?.snapshotSummary?.currentVersion, 4);
    assert.equal(committedTable?.snapshotSummary?.snapshotCount, 4);
  });

  it("rolls back every staged table change when a transaction statement fails", async () => {
    const service = writeService();
    await assert.rejects(
      () => service.execute({
        sql: `
          BEGIN;
          CREATE TABLE rolled_back_table (id LONG);
          ALTER TABLE rolled_back_table ALTER COLUMN id SET NOT NULL;
          INSERT INTO rolled_back_table VALUES (NULL);
          COMMIT;
        `
      }, { projectId: "project-one" }),
      /cannot write NULL to required column id/
    );

    const workspace = await service.workspace({ projectId: "project-one" });
    assert.equal(
      workspace.folders.flatMap((folder) => folder.tables)
        .some((table) => table.id === "rolled_back_table"),
      false
    );
    assert.equal(workspace.history[0]?.label, "Query failed");
    assert.equal(workspace.history.length, 1);

    const recreated = await service.execute({
      sql: "CREATE TABLE rolled_back_table (id LONG)"
    }, { projectId: "project-one" });
    const recreatedTable = recreated.workspace.folders
      .flatMap((folder) => folder.tables)
      .find((table) => table.id === "rolled_back_table");
    assert.equal(recreatedTable?.snapshotSummary?.currentVersion, 1);
    assert.equal(recreatedTable?.snapshotSummary?.snapshotCount, 1);
  });

  it("fails closed for malformed, nested, and read-only transaction blocks", async () => {
    const service = writeService();
    for (const sql of [
      "BEGIN; CREATE TABLE incomplete_transaction (id LONG);",
      "COMMIT;",
      "BEGIN; BEGIN; CREATE TABLE nested_transaction (id LONG); COMMIT; COMMIT;",
      "BEGIN; SELECT * FROM service_visits; COMMIT;"
    ]) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { details?: Record<string, unknown> };
          assert.equal(
            queryError.details?.code,
            SQL_STUDIO_QUERY_ERROR_CODES.invalidTransaction
          );
          return true;
        }
      );
    }
  });
});

function writeService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-write-test" },
    persistence: fakePersistence()
  });
}
