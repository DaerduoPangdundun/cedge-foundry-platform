import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio Iceberg ALTER TABLE", () => {
  it("adds, renames, changes, and drops columns while migrating stored rows", async () => {
    const service = alterService();
    await service.execute({
      sql: "CREATE TABLE alter_columns (id LONG, status STRING)"
    }, scope);
    await service.execute({
      sql: "INSERT INTO alter_columns VALUES (1, 'ready')"
    }, scope);

    const added = await service.execute({
      sql: "ALTER TABLE alter_columns ADD COLUMN note STRING COMMENT 'operator note'"
    }, scope);
    assert.deepEqual(added.execution.savedTable?.rows, [
      { id: 1, status: "ready", note: null }
    ]);
    assert.deepEqual(
      added.execution.savedTable?.columns.find((column) => column.id === "note"),
      { id: "note", label: "note", type: "string", nullable: true, comment: "operator note" }
    );

    const renamed = await service.execute({
      sql: "ALTER TABLE alter_columns RENAME COLUMN status TO readiness"
    }, scope);
    assert.deepEqual(renamed.execution.savedTable?.rows, [
      { id: 1, readiness: "ready", note: null }
    ]);

    const widened = await service.execute({
      sql: "ALTER TABLE alter_columns ALTER COLUMN id TYPE DOUBLE"
    }, scope);
    assert.equal(widened.execution.savedTable?.columns[0]?.type, "double");

    const dropped = await service.execute({
      sql: "ALTER TABLE alter_columns DROP COLUMN note"
    }, scope);
    assert.deepEqual(dropped.execution.savedTable?.columns.map((column) => column.id), [
      "id",
      "readiness"
    ]);
    assert.deepEqual(dropped.execution.savedTable?.rows, [
      { id: 1, readiness: "ready" }
    ]);
  });

  it("manages partition fields with aliases and table properties", async () => {
    const service = alterService();
    await service.execute({
      sql: "CREATE TABLE alter_metadata (id LONG, occurred_at TIMESTAMP, status STRING)"
    }, scope);

    await service.execute({
      sql: "ALTER TABLE alter_metadata ADD PARTITION FIELD days(occurred_at) AS event_day"
    }, scope);
    const replaced = await service.execute({
      sql: "ALTER TABLE alter_metadata REPLACE PARTITION FIELD days(occurred_at) WITH bucket(16, id) AS id_bucket"
    }, scope);
    assert.deepEqual(replaced.execution.savedTable?.partitionFields, [
      { expression: "bucket(16, id)", alias: "id_bucket" }
    ]);

    const configured = await service.execute({
      sql: "ALTER TABLE alter_metadata SET TBLPROPERTIES ('format-version'='2', 'owner'='operations')"
    }, scope);
    assert.deepEqual(configured.execution.savedTable?.tableProperties, {
      "format-version": "2",
      owner: "operations"
    });

    await service.execute({
      sql: "ALTER TABLE alter_metadata UNSET TBLPROPERTIES ('owner')"
    }, scope);
    const unpartitioned = await service.execute({
      sql: "ALTER TABLE alter_metadata DROP PARTITION FIELD bucket(16, id)"
    }, scope);
    assert.deepEqual(unpartitioned.execution.savedTable?.partitionFields, []);
    assert.deepEqual(unpartitioned.execution.savedTable?.tableProperties, {
      "format-version": "2"
    });
  });

  it("enforces nullability and safe type evolution", async () => {
    const service = alterService();
    await service.execute({
      sql: "CREATE TABLE alter_constraints (id LONG, note STRING)"
    }, scope);
    await service.execute({
      sql: "INSERT INTO alter_constraints (id) VALUES (1)"
    }, scope);

    await assertCode(
      service,
      "ALTER TABLE alter_constraints ALTER COLUMN note SET NOT NULL",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
    const required = await service.execute({
      sql: "ALTER TABLE alter_constraints ALTER COLUMN id SET NOT NULL"
    }, scope);
    assert.equal(required.execution.savedTable?.columns[0]?.nullable, false);
    const nullable = await service.execute({
      sql: "ALTER TABLE alter_constraints ALTER COLUMN id DROP NOT NULL"
    }, scope);
    assert.equal(nullable.execution.savedTable?.columns[0]?.nullable, true);

    await assertCode(
      service,
      "ALTER TABLE alter_constraints ALTER COLUMN note TYPE LONG",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
  });

  it("stores official global, local, partitioned, and unordered write layouts", async () => {
    const service = alterService();
    await service.execute({
      sql: "CREATE TABLE alter_ordering (id LONG, occurred_at TIMESTAMP) PARTITIONED BY (days(occurred_at))"
    }, scope);

    const ordered = await service.execute({
      sql: "ALTER TABLE alter_ordering WRITE ORDERED BY occurred_at DESC, id"
    }, scope);
    assert.deepEqual(ordered.execution.savedTable?.writeOrder, {
      mode: "ordered",
      fields: [
        { columnId: "occurred_at", direction: "desc" },
        { columnId: "id", direction: "asc" }
      ]
    });

    const local = await service.execute({
      sql: "ALTER TABLE alter_ordering WRITE LOCALLY ORDERED BY id DESC"
    }, scope);
    assert.deepEqual(local.execution.savedTable?.writeOrder, {
      mode: "locallyOrdered",
      fields: [{ columnId: "id", direction: "desc" }]
    });

    const distributed = await service.execute({
      sql: "ALTER TABLE alter_ordering WRITE DISTRIBUTED BY PARTITION LOCALLY ORDERED BY occurred_at"
    }, scope);
    assert.deepEqual(distributed.execution.savedTable?.writeOrder, {
      mode: "distributedByPartition",
      fields: [{ columnId: "occurred_at", direction: "asc" }]
    });

    const renamed = await service.execute({
      sql: "ALTER TABLE alter_ordering RENAME COLUMN occurred_at TO event_time"
    }, scope);
    assert.deepEqual(renamed.execution.savedTable?.writeOrder?.fields, [
      { columnId: "event_time", direction: "asc" }
    ]);

    const unordered = await service.execute({
      sql: "ALTER TABLE alter_ordering WRITE UNORDERED"
    }, scope);
    assert.deepEqual(unordered.execution.savedTable?.writeOrder, {
      mode: "unordered",
      fields: []
    });
  });

  it("governs Iceberg identifier fields and keeps schema references consistent", async () => {
    const service = alterService();
    await service.execute({
      sql: "CREATE TABLE alter_identifiers (id LONG, code STRING, score DOUBLE)"
    }, scope);
    await service.execute({
      sql: "ALTER TABLE alter_identifiers ALTER COLUMN id SET NOT NULL"
    }, scope);
    await service.execute({
      sql: "ALTER TABLE alter_identifiers ALTER COLUMN code SET NOT NULL"
    }, scope);

    const identified = await service.execute({
      sql: "ALTER TABLE alter_identifiers SET IDENTIFIER FIELDS id, code"
    }, scope);
    assert.deepEqual(identified.execution.savedTable?.identifierFields, ["id", "code"]);
    await assertCode(
      service,
      "INSERT INTO alter_identifiers (score) VALUES (1.5)",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
    await service.execute({
      sql: "INSERT INTO alter_identifiers VALUES (1, 'external-1', 1.5)"
    }, scope);
    await assertCode(
      service,
      "UPDATE alter_identifiers SET id = NULL WHERE id = 1",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );

    const renamed = await service.execute({
      sql: "ALTER TABLE alter_identifiers RENAME COLUMN code TO external_code"
    }, scope);
    assert.deepEqual(renamed.execution.savedTable?.identifierFields, [
      "id",
      "external_code"
    ]);

    await assertCode(
      service,
      "ALTER TABLE alter_identifiers DROP COLUMN id",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
    await assertCode(
      service,
      "ALTER TABLE alter_identifiers ALTER COLUMN id DROP NOT NULL",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );

    const dropped = await service.execute({
      sql: "ALTER TABLE alter_identifiers DROP IDENTIFIER FIELDS external_code"
    }, scope);
    assert.deepEqual(dropped.execution.savedTable?.identifierFields, ["id"]);
    await assertCode(
      service,
      "ALTER TABLE alter_identifiers SET IDENTIFIER FIELDS score",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
  });

  it("fails closed for non-Iceberg targets and unsafe schema changes", async () => {
    const service = alterService();
    await service.execute({
      sql: "CREATE TABLE parquet_alter USING parquet AS SELECT business_id FROM service_visits LIMIT 1"
    }, scope);
    await assertCode(
      service,
      "ALTER TABLE parquet_alter ADD COLUMN status STRING",
      SQL_STUDIO_QUERY_ERROR_CODES.alterFormatReadOnly
    );
    await assertCode(
      service,
      "ALTER TABLE service_visits ADD COLUMN status STRING",
      SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
    );

    await service.execute({
      sql: "CREATE TABLE guarded_alter (id LONG) PARTITIONED BY (id)"
    }, scope);
    await assertCode(
      service,
      "ALTER TABLE guarded_alter DROP COLUMN id",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
    await assertCode(
      service,
      "ALTER TABLE guarded_alter ADD COLUMN id STRING",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
    await assertCode(
      service,
      "ALTER TABLE guarded_alter WRITE ORDERED BY missing",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );

    const unpartitioned = await service.execute({
      sql: "CREATE TABLE unpartitioned_order (id LONG)"
    }, scope);
    assert.equal(unpartitioned.execution.savedTable?.partitionFields?.length, 0);
    await assertCode(
      service,
      "ALTER TABLE unpartitioned_order WRITE DISTRIBUTED BY PARTITION",
      SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
    );
  });

  it("persists altered metadata and history through a service reload", async () => {
    const persistence = fakePersistence();
    const options = {
      storage: { namespace: "sql-studio-alter-persistence-test" },
      persistence
    };
    const service = createSqlStudioService(options);
    await service.execute({
      sql: "CREATE TABLE persistent_alter (id LONG)"
    }, scope);
    await service.execute({
      sql: "ALTER TABLE persistent_alter ADD COLUMN status STRING"
    }, scope);

    const workspace = await createSqlStudioService(options).workspace(scope);
    const table = workspace.folders
      .flatMap((folder) => folder.tables)
      .find((candidate) => candidate.id === "persistent_alter");
    assert.deepEqual(table?.columns.map((column) => column.id), ["id", "status"]);
    assert.equal(workspace.history.some((item) => item.label === "Table altered"), true);
  });
});

const scope = { projectId: "project-one" };

function alterService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-alter-test" },
    persistence: fakePersistence()
  });
}

async function assertCode(
  service: ReturnType<typeof alterService>,
  sql: string,
  code: string
): Promise<void> {
  await assert.rejects(
    () => service.execute({ sql }, scope),
    (error: unknown) => {
      const queryError = error as { details?: Record<string, unknown> };
      assert.equal(queryError.details?.code, code);
      return true;
    }
  );
}
