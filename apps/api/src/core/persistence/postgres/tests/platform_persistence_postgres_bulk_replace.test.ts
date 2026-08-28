import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";
import { PostgresPlatformProjectResourceFilePersistence } from "../domains/platform_persistence_postgres_project_file_reads.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("PostgresPlatformPersistenceService bulk replace writes", () => {
  it("bulk upserts ontology definition projections through one recordset insert", async () => {
    const queries = await runWriteBatch([ontologyReplaceOperation()]);

    const insertQueries = queries.filter((query) => query.sql.includes("insert into platform_ontology_definitions"));
    assert.equal(insertQueries.length, 1);
    assert.match(insertQueries[0]?.sql ?? "", /jsonb_to_recordset\(\$11::jsonb\)/);
    assert.match(insertQueries[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, status, draft_id, published_version, definition_type, definition_id\)/);
    assert.equal(insertQueries[0]?.params?.[4], "draft-1");
    assert.equal(insertQueries[0]?.params?.[10], JSON.stringify([
      {
        definition_type: "object_type",
        definition_id: "Part",
        project_id: "project-1",
        resource_id: "resource-1",
        resource_type: "ontology",
        resource_name: "Manufacturing",
        payload: { id: "Part" }
      },
      {
        definition_type: "link",
        definition_id: "Part.uses.Part",
        project_id: null,
        resource_id: null,
        resource_type: null,
        resource_name: null,
        payload: { id: "Part.uses.Part" }
      }
    ]));

    const summaryDeletes = queries.filter((query) => query.sql.includes("delete from platform_ontology_definition_summary"));
    assert.equal(summaryDeletes.length, 1);
    assert.deepEqual(summaryDeletes[0]?.params, ["platform", "platform-default", "foundry", "published"]);

    const summaryUpserts = queries.filter((query) => query.sql.includes("insert into platform_ontology_definition_summary"));
    assert.equal(summaryUpserts.length, 1);
    assert.match(summaryUpserts[0]?.sql ?? "", /count\(\*\)::int as definitions/);
    assert.match(summaryUpserts[0]?.sql ?? "", /group by organization_id, space_id, namespace, status, definition_type/);
    assert.deepEqual(summaryUpserts[0]?.params, ["platform", "platform-default", "foundry", "published"]);
  });

  it("bulk inserts project resource files through one recordset insert", async () => {
    const queries = await runWriteBatch([projectResourceFilesReplaceOperation()]);

    const transactionQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_transactions"));
    assert.equal(transactionQueries.length, 1);
    assert.match(transactionQueries[0]?.sql ?? "", /platform_project_resource_file_transaction_refs/);
    assert.match(transactionQueries[0]?.sql ?? "", /transaction_type, status, committed_at/);
    assert.match(transactionQueries[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, project_id, resource_id, transaction_id, committed_at\)/);
    assert.equal(transactionQueries[0]?.params?.[5], "tx-snapshot-1");
    assert.equal(transactionQueries[0]?.params?.[6], "SNAPSHOT");
    assert.equal(transactionQueries[0]?.params?.[7], "2026-06-13T00:00:02.000Z");
    assert.equal(transactionQueries[0]?.params?.[8], "tester");
    assert.equal(transactionQueries[0]?.params?.[9], 2);

    const branchQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_branches"));
    assert.equal(branchQueries.length, 1);
    assert.match(branchQueries[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, project_id, resource_id, branch_name\)/);
    assert.equal(branchQueries[0]?.params?.[5], "master");
    assert.equal(branchQueries[0]?.params?.[6], "tx-snapshot-1");
    assert.equal(branchQueries[0]?.params?.[7], "2026-06-13T00:00:02.000Z");

    const manifestQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_manifests"));
    assert.equal(manifestQueries.length, 1);
    assert.match(manifestQueries[0]?.sql ?? "", /transaction_committed_at/);
    assert.match(manifestQueries[0]?.sql ?? "", /jsonb_to_recordset\(\$8::jsonb\)/);
    assert.match(manifestQueries[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at, file_id\)/);
    assert.equal(manifestQueries[0]?.params?.[5], "tx-snapshot-1");
    assert.equal(manifestQueries[0]?.params?.[6], "2026-06-13T00:00:02.000Z");
    assert.equal(manifestQueries[0]?.params?.[7], JSON.stringify([
      {
        file_id: "file-1",
        file_name: "part.csv",
        mime_type: "text/csv",
        size_bytes: 11,
        sha256: "sha-1",
        storage_kind: "postgres-bytea",
        blob_ref: null,
        blob_metadata: {},
        created_at: "2026-06-13T00:00:00.000Z",
        created_by: "tester"
      },
      {
        file_id: "file-2",
        file_name: "notes.txt",
        mime_type: null,
        size_bytes: 5,
        sha256: "sha-2",
        storage_kind: "blob-ref",
        blob_ref: "local://platform-blobs/foundry/project-resource-files/sha-2",
        blob_metadata: { backend: "local-fs", storageArea: "blobs" },
        created_at: "2026-06-13T00:00:01.000Z",
        created_by: "tester"
      }
    ]));

    const insertQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_files"));
    assert.equal(insertQueries.length, 1);
    assert.match(insertQueries[0]?.sql ?? "", /jsonb_to_recordset\(\$6::jsonb\)/);
    assert.match(insertQueries[0]?.sql ?? "", /storage_kind, blob_ref, blob_metadata, content/);
    assert.match(insertQueries[0]?.sql ?? "", /case when rows\.content_base64 is null then null else decode\(rows\.content_base64, 'base64'\) end/);
    assert.equal(insertQueries[0]?.params?.[5], JSON.stringify([
      {
        file_id: "file-1",
        file_name: "part.csv",
        mime_type: "text/csv",
        size_bytes: 11,
        sha256: "sha-1",
        storage_kind: "postgres-bytea",
        blob_ref: null,
        blob_metadata: {},
        content_base64: Buffer.from("id,name\n1,A").toString("base64"),
        created_at: "2026-06-13T00:00:00.000Z",
        created_by: "tester"
      },
      {
        file_id: "file-2",
        file_name: "notes.txt",
        mime_type: null,
        size_bytes: 5,
        sha256: "sha-2",
        storage_kind: "blob-ref",
        blob_ref: "local://platform-blobs/foundry/project-resource-files/sha-2",
        blob_metadata: { backend: "local-fs", storageArea: "blobs" },
        content_base64: null,
        created_at: "2026-06-13T00:00:01.000Z",
        created_by: "tester"
      }
    ]));

    const summaryDeletes = queries.filter((query) => query.sql.includes("delete from platform_project_resource_file_summary"));
    assert.equal(summaryDeletes.length, 1);
    assert.deepEqual(summaryDeletes[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);
    const summaryUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_summary"));
    assert.equal(summaryUpserts.length, 1);
    assert.match(summaryUpserts[0]?.sql ?? "", /count\(\*\)::int as files/);
    assert.match(summaryUpserts[0]?.sql ?? "", /coalesce\(sum\(size_bytes\), 0\)::bigint as bytes/);
    assert.match(summaryUpserts[0]?.sql ?? "", /group by organization_id, space_id, namespace, project_id, resource_id/);
    assert.deepEqual(summaryUpserts[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);
  });

  it("bounds large project resource file payloads by encoded bytes", async () => {
    const operation = projectResourceFilesReplaceOperation();
    assert.equal(operation.kind, "project-resource-files.replace");
    const content = Buffer.alloc(2 * 1024 * 1024, 120);
    operation.files = Array.from({ length: 3 }, (_, index) => ({
      projectId: "project-1",
      resourceId: "resource-1",
      fileId: `large-file-${index}`,
      fileName: `large-${index}.bin`,
      mimeType: "application/octet-stream",
      sizeBytes: content.byteLength,
      sha256: `large-sha-${index}`,
      content,
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester"
    }));

    const queries = await runWriteBatch([operation]);
    const activeWrites = queries.filter((query) => query.sql.includes("insert into platform_project_resource_files"));
    assert.deepEqual(activeWrites.map((query) => JSON.parse(String(query.params?.[5])).length), [2, 1]);
    assert.ok(activeWrites.every((query) => Buffer.byteLength(String(query.params?.[5]), "utf8") <= 8 * 1024 * 1024));
    const manifestWrites = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_manifests"));
    assert.equal(manifestWrites.reduce((total, query) => total + JSON.parse(String(query.params?.[7])).length, 0), 3);
  });

  it("stages candidate file transactions without mutating the active Postgres view", async () => {
    const queries = await runWriteBatch([projectResourceFilesStageOperation()]);
    const transaction = queries.find((query) =>
      query.sql.includes("insert into platform_project_resource_file_transactions")
    );
    assert.equal(transaction?.params?.[5], "tx-candidate-1");
    assert.equal(transaction?.params?.[10], JSON.stringify({
      source: "project-resource-files.stage"
    }));

    const branch = queries.find((query) =>
      query.sql.includes("insert into platform_project_resource_file_branches")
    );
    assert.equal(branch?.params?.[5], "candidate/candidate-1");
    assert.equal(branch?.params?.[6], "tx-candidate-1");
    assert.equal(
      queries.some((query) => query.sql.includes("delete from platform_project_resource_files")),
      false
    );
    assert.equal(
      queries.some((query) => query.sql.includes("insert into platform_project_resource_files")),
      false
    );
    assert.equal(
      queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_manifests")).length,
      1
    );
  });

  it("appends project resource files as a committed APPEND transaction without replacing the active view", async () => {
    const queries = await runWriteBatch([projectResourceFilesAppendOperation()]);

    const transactionQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_transactions"));
    assert.equal(transactionQueries.length, 1);
    assert.match(transactionQueries[0]?.sql ?? "", /platform_project_resource_file_transaction_refs/);
    assert.equal(transactionQueries[0]?.params?.[5], "tx-append-1");
    assert.equal(transactionQueries[0]?.params?.[6], "APPEND");
    assert.equal(transactionQueries[0]?.params?.[9], 1);

    const manifestQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_manifests"));
    assert.equal(manifestQueries.length, 1);
    assert.match(manifestQueries[0]?.sql ?? "", /transaction_committed_at/);
    assert.equal(manifestQueries[0]?.params?.[5], "tx-append-1");
    assert.equal(manifestQueries[0]?.params?.[6], "2026-06-13T00:00:03.000Z");
    assert.equal(manifestQueries[0]?.params?.[7], JSON.stringify([
      {
        file_id: "file-3",
        file_name: "append.csv",
        mime_type: "text/csv",
        size_bytes: 7,
        sha256: "sha-3",
        storage_kind: "blob-ref",
        blob_ref: "local://platform-blobs/foundry/project-resource-files/sha-3",
        blob_metadata: { backend: "local-fs", storageArea: "blobs" },
        created_at: "2026-06-13T00:00:03.000Z",
        created_by: "tester"
      }
    ]));

    const activeViewDeletes = queries.filter((query) => query.sql.includes("delete from platform_project_resource_files"));
    assert.equal(activeViewDeletes.length, 0);
    const activeViewUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_files"));
    assert.equal(activeViewUpserts.length, 1);
    assert.match(activeViewUpserts[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, project_id, resource_id, file_id\)/);

    const summaryDeletes = queries.filter((query) => query.sql.includes("delete from platform_project_resource_file_summary"));
    assert.equal(summaryDeletes.length, 1);
    assert.deepEqual(summaryDeletes[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);
    const summaryUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_summary"));
    assert.equal(summaryUpserts.length, 1);
    assert.match(summaryUpserts[0]?.sql ?? "", /from platform_project_resource_files/);
    assert.deepEqual(summaryUpserts[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);
  });

  it("deletes project resource files and refreshes the resource summary projection", async () => {
    const queries = await runWriteBatch([projectResourceFilesDeleteOperation()]);

    const transactionQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_transactions"));
    assert.equal(transactionQueries.length, 1);
    assert.equal(transactionQueries[0]?.params?.[5], "tx-delete-1");
    assert.equal(transactionQueries[0]?.params?.[6], "DELETE");
    assert.equal(transactionQueries[0]?.params?.[8], "deleter");
    assert.equal(transactionQueries[0]?.params?.[9], 0);

    const activeViewDeletes = queries.filter((query) => query.sql.includes("delete from platform_project_resource_files"));
    assert.equal(activeViewDeletes.length, 1);
    assert.deepEqual(activeViewDeletes[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);

    const summaryDeletes = queries.filter((query) => query.sql.includes("delete from platform_project_resource_file_summary"));
    assert.equal(summaryDeletes.length, 1);
    assert.deepEqual(summaryDeletes[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);
    const summaryUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_summary"));
    assert.equal(summaryUpserts.length, 1);
    assert.match(summaryUpserts[0]?.sql ?? "", /from platform_project_resource_files/);
    assert.deepEqual(summaryUpserts[0]?.params, ["platform", "platform-default", "foundry", "project-1", "resource-1"]);
  });

  it("compacts project resource file history into one metadata-only SNAPSHOT", async () => {
    const queries = await runWriteBatch([projectResourceFilesCompactOperation()], (sql) => {
      if (sql.includes("count(*)::integer as file_count")) return { rows: [{ file_count: 2 }], rowCount: 1 };
      if (sql.includes("insert into platform_project_resource_file_manifests") && sql.includes("active.file_id")) {
        return { rows: [], rowCount: 2 };
      }
      return undefined;
    });

    const resourceLocks = queries.filter((query) => query.sql.includes("project-resource-files')"));
    assert.equal(resourceLocks.length, 1);
    const activeViewMaterializations = queries.filter((query) => (
      query.sql.includes("select file_id, file_name") && query.sql.includes("from platform_project_resource_files")
    ));
    assert.equal(activeViewMaterializations.length, 0);

    const transactionQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_transactions"));
    assert.equal(transactionQueries.length, 1);
    assert.match(transactionQueries[0]?.sql ?? "", /platform_project_resource_file_transaction_refs/);
    assert.equal(transactionQueries[0]?.params?.[5], "tx-compact-1");
    assert.equal(transactionQueries[0]?.params?.[6], "SNAPSHOT");
    assert.equal(transactionQueries[0]?.params?.[8], "compactor");
    assert.equal(transactionQueries[0]?.params?.[9], 2);
    assert.equal(transactionQueries[0]?.params?.[10], JSON.stringify({
      source: "project-resource-files.compact",
      compacted: true
    }));

    const manifestQueries = queries.filter((query) => query.sql.includes("insert into platform_project_resource_file_manifests"));
    assert.equal(manifestQueries.length, 1);
    assert.match(manifestQueries[0]?.sql ?? "", /transaction_committed_at/);
    assert.match(manifestQueries[0]?.sql ?? "", /from platform_project_resource_files active/);
    assert.doesNotMatch(manifestQueries[0]?.sql ?? "", /jsonb_to_recordset/);
    assert.equal(manifestQueries[0]?.params?.[5], "tx-compact-1");
    assert.equal(manifestQueries[0]?.params?.[6], "2026-06-13T00:00:04.000Z");
    assert.equal(manifestQueries[0]?.params?.length, 7);

    const manifestPrunes = queries.filter((query) => (
      query.sql.includes("delete from platform_project_resource_file_manifests") &&
      query.sql.includes("transaction_id <> $6")
    ));
    assert.equal(manifestPrunes.length, 1);
    assert.match(manifestPrunes[0]?.sql ?? "", /protected_transactions/);
    const transactionPrunes = queries.filter((query) => (
      query.sql.includes("delete from platform_project_resource_file_transactions") &&
      query.sql.includes("transaction_id <> $6")
    ));
    assert.equal(transactionPrunes.length, 1);
    assert.match(transactionPrunes[0]?.sql ?? "", /protected_transactions/);
    const transactionRefPrunes = queries.filter((query) => (
      query.sql.includes("delete from platform_project_resource_file_transaction_refs") &&
      query.sql.includes("not exists")
    ));
    assert.equal(transactionRefPrunes.length, 1);

    const activeViewDeletes = queries.filter((query) => query.sql.includes("delete from platform_project_resource_files"));
    assert.equal(activeViewDeletes.length, 0);
    const activeViewUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_files"));
    assert.equal(activeViewUpserts.length, 0);
  });

  it("rolls back compaction when the SQL-side snapshot count changes unexpectedly", async () => {
    await assert.rejects(
      runWriteBatch([projectResourceFilesCompactOperation()], (sql) => {
        if (sql.includes("count(*)::integer as file_count")) return { rows: [{ file_count: 2 }], rowCount: 1 };
        if (sql.includes("insert into platform_project_resource_file_manifests") && sql.includes("active.file_id")) {
          return { rows: [], rowCount: 1 };
        }
        return undefined;
      }),
      /compaction copied 1 of 2 active manifests/
    );
  });

  it("creates branch pointers under the same resource-scoped transaction lock", async () => {
    const { persistence, queries } = projectFileReadPersistence((sql) => {
      if (sql.includes("select committed_at") && sql.includes("platform_project_resource_file_transactions")) {
        return { rows: [{ committed_at: "2026-06-13T00:00:02.000Z" }], rowCount: 1 };
      }
      if (sql.includes("insert into platform_project_resource_file_branches")) {
        return {
          rows: [{
            project_id: "project-1",
            resource_id: "resource-1",
            branch_name: "review",
            transaction_id: "tx-append-1",
            transaction_committed_at: "2026-06-13T00:00:02.000Z",
            parent_branch_name: null,
            created_at: "2026-06-13T00:00:03.000Z",
            created_by: "reviewer",
            updated_at: "2026-06-13T00:00:03.000Z",
            updated_by: "reviewer"
          }],
          rowCount: 1
        };
      }
      return undefined;
    });

    const branch = await persistence.createBranch?.("foundry", "project-1", "resource-1", {
      organizationId: "platform",
      spaceId: "platform-default",
      branchName: "review",
      transactionId: "tx-append-1",
      createdBy: "reviewer",
      createdAt: "2026-06-13T00:00:03.000Z"
    });

    assert.equal(branch?.transactionId, "tx-append-1");
    const lockIndex = queries.findIndex((query) => query.sql.includes("project-resource-files')"));
    const targetIndex = queries.findIndex((query) => query.sql.includes("select committed_at"));
    const insertIndex = queries.findIndex((query) => query.sql.includes("insert into platform_project_resource_file_branches"));
    assert.ok(queries.some((query) => query.sql === "begin"));
    assert.ok(lockIndex >= 0 && lockIndex < targetIndex && targetIndex < insertIndex);
    assert.ok(queries.some((query) => query.sql === "commit"));
  });

  it("reads project resource file transaction history through keyset pages", async () => {
    const { persistence, queries } = projectFileReadPersistence((sql) => {
      if (sql.includes("from platform_project_resource_file_transactions")) {
        return {
          rows: [
            {
              project_id: "project-1",
              resource_id: "resource-1",
              transaction_id: "tx-append-1",
              transaction_type: "APPEND",
              status: "committed",
              committed_at: "2026-06-13T00:00:03.000Z",
              created_at: "2026-06-13T00:00:03.000Z",
              created_by: "tester",
              file_count: 1
            },
            {
              project_id: "project-1",
              resource_id: "resource-1",
              transaction_id: "tx-snapshot-1",
              transaction_type: "SNAPSHOT",
              status: "committed",
              committed_at: "2026-06-13T00:00:02.000Z",
              created_at: "2026-06-13T00:00:02.000Z",
              created_by: "tester",
              file_count: 2
            }
          ],
          rowCount: 2
        };
      }
      return undefined;
    });

    const page = await persistence.listTransactions("foundry", "project-1", "resource-1", {
      ...TEST_TENANT,
      limit: 1
    });

    assert.equal(page.transactions.length, 1);
    assert.equal(page.transactions[0]?.transactionId, "tx-append-1");
    assert.equal(page.totalMode, "lower_bound");
    assert.ok(page.nextCursor);
    const readQuery = queries.find((query) => query.sql.includes("from platform_project_resource_file_transactions"));
    assert.ok(readQuery);
    assert.match(readQuery.sql, /order by committed_at desc, transaction_id desc/);
    assert.match(readQuery.sql, /limit \$6/);
    assert.doesNotMatch(readQuery.sql, /count\(\*\)/i);
  });

  it("resolves project resource file views at a transaction without exact counts", async () => {
    const { persistence, queries } = projectFileReadPersistence((sql) => {
      if (sql.includes("target_transaction") && sql.includes("resolved_files")) {
        return {
          rows: [
            {
              project_id: "project-1",
              resource_id: "resource-1",
              file_id: "file-1",
              file_name: "part.csv",
              mime_type: "text/csv",
              size_bytes: 11,
              sha256: "sha-1",
              created_at: "2026-06-13T00:00:00.000Z",
              created_by: "tester"
            },
            {
              project_id: "project-1",
              resource_id: "resource-1",
              file_id: "file-2",
              file_name: "notes.txt",
              mime_type: null,
              size_bytes: 5,
              sha256: "sha-2",
              created_at: "2026-06-13T00:00:01.000Z",
              created_by: "tester"
            }
          ],
          rowCount: 2
        };
      }
      return undefined;
    });

    const page = await persistence.listFiles("foundry", "project-1", "resource-1", {
      ...TEST_TENANT,
      endTransactionId: "tx-snapshot-1",
      limit: 1
    });

    assert.equal(page.files.length, 1);
    assert.equal(page.files[0]?.fileName, "part.csv");
    assert.equal(page.totalMode, "lower_bound");
    assert.ok(page.nextCursor);
    const readQuery = queries.find((query) => query.sql.includes("target_transaction") && query.sql.includes("resolved_files"));
    assert.ok(readQuery);
    assert.equal(readQuery.params?.[5], "tx-snapshot-1");
    assert.match(readQuery.sql, /reset_transaction/);
    assert.match(readQuery.sql, /transaction_type in \('SNAPSHOT', 'DELETE'\)/);
    assert.match(readQuery.sql, /select distinct on \(manifest\.file_id\)/);
    assert.match(readQuery.sql, /order by created_at asc, file_id asc/);
    assert.doesNotMatch(readQuery.sql, /count\(\*\)/i);
  });

  it("resolves project resource file views from a branch pointer without exact counts", async () => {
    const { persistence, queries } = projectFileReadPersistence((sql) => {
      if (sql.includes("branch_pointer") && sql.includes("resolved_files")) {
        return {
          rows: [
            {
              project_id: "project-1",
              resource_id: "resource-1",
              file_id: "file-1",
              file_name: "part.csv",
              mime_type: "text/csv",
              size_bytes: 11,
              sha256: "sha-1",
              created_at: "2026-06-13T00:00:00.000Z",
              created_by: "tester",
              resolved_branch_name: "feature/qa"
            }
          ],
          rowCount: 1
        };
      }
      return undefined;
    });

    const page = await persistence.listFiles("foundry", "project-1", "resource-1", {
      ...TEST_TENANT,
      branchName: "feature/missing",
      fallbackBranchNames: ["feature/qa", "master"],
      limit: 10
    });

    assert.equal(page.files.length, 1);
    assert.equal(page.files[0]?.fileName, "part.csv");
    assert.equal(page.branchName, "feature/missing");
    assert.deepEqual(page.fallbackBranchNames, ["feature/qa", "master"]);
    assert.equal(page.resolvedBranchName, "feature/qa");
    assert.equal(page.totalMode, "lower_bound");
    const readQuery = queries.find((query) => query.sql.includes("branch_pointer") && query.sql.includes("resolved_files"));
    assert.ok(readQuery);
    assert.deepEqual(readQuery.params?.[5], ["feature/missing", "feature/qa", "master"]);
    assert.match(readQuery.sql, /requested_branches/);
    assert.match(readQuery.sql, /unnest\(\$6::text\[\]\) with ordinality/);
    assert.match(readQuery.sql, /join platform_project_resource_file_branches branch/);
    assert.match(readQuery.sql, /join branch_pointer branch/);
    assert.match(readQuery.sql, /order by requested\.branch_rank asc/);
    assert.match(readQuery.sql, /select distinct on \(manifest\.file_id\)/);
    assert.doesNotMatch(readQuery.sql, /count\(\*\)/i);
  });
});

async function runWriteBatch(
  operations: PlatformPersistenceWriteOperation[],
  handleQuery?: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number } | undefined
): Promise<Array<{ sql: string; params?: unknown[] }>> {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return handleQuery?.(sql, params) ?? { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
  persistence.pool = { connect: async () => client };
  persistence.readyPromise = Promise.resolve();

  await persistence.writeBatch(operations.map((operation) => ({
    ...TEST_TENANT,
    ...operation
  })));
  return queries;
}

function projectFileReadPersistence(
  handleQuery: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number } | undefined
): {
  persistence: PostgresPlatformProjectResourceFilePersistence;
  queries: Array<{ sql: string; params?: unknown[] }>;
} {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("set_config")) return { rows: [], rowCount: 0 };
      return handleQuery(sql, params) ?? { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const pool = { connect: async () => client };
  return {
    persistence: new PostgresPlatformProjectResourceFilePersistence(pool as never, async () => undefined),
    queries
  };
}

function ontologyReplaceOperation(): PlatformPersistenceWriteOperation {
  return {
    kind: "ontology-definition.projections.replace",
    namespace: "foundry",
    status: "published",
    draftId: "draft-1",
    sourceKind: "ontology",
    title: "Manufacturing",
    publishedVersion: "v1",
    publishedAt: "2026-06-13T00:00:00.000Z",
    updatedAt: "2026-06-13T00:00:00.000Z",
    definitions: [
      {
        definitionType: "object_type",
        definitionId: "Part",
        projectId: "project-1",
        resourceId: "resource-1",
        resourceType: "ontology",
        resourceName: "Manufacturing",
        payload: { id: "Part" }
      },
      {
        definitionType: "link",
        definitionId: "Part.uses.Part",
        payload: { id: "Part.uses.Part" }
      }
    ]
  };
}

function projectResourceFilesReplaceOperation(): PlatformPersistenceWriteOperation {
  return {
    kind: "project-resource-files.replace",
    namespace: "foundry",
    projectId: "project-1",
    resourceId: "resource-1",
    transactionId: "tx-snapshot-1",
    committedAt: "2026-06-13T00:00:02.000Z",
    files: [
      {
        projectId: "project-1",
        resourceId: "resource-1",
        fileId: "file-1",
        fileName: "part.csv",
        mimeType: "text/csv",
        sizeBytes: 11,
        sha256: "sha-1",
        content: Buffer.from("id,name\n1,A"),
        createdAt: "2026-06-13T00:00:00.000Z",
        createdBy: "tester"
      },
      {
        projectId: "project-1",
        resourceId: "resource-1",
        fileId: "file-2",
        fileName: "notes.txt",
        sizeBytes: 5,
        sha256: "sha-2",
        content: Buffer.from("hello"),
        storage: {
          kind: "blob-ref",
          blobRef: "local://platform-blobs/foundry/project-resource-files/sha-2",
          metadata: { backend: "local-fs", storageArea: "blobs" }
        },
        createdAt: "2026-06-13T00:00:01.000Z",
        createdBy: "tester"
      }
    ]
  };
}

function projectResourceFilesStageOperation(): PlatformPersistenceWriteOperation {
  const replacement = projectResourceFilesReplaceOperation();
  assert.equal(replacement.kind, "project-resource-files.replace");
  return {
    ...replacement,
    kind: "project-resource-files.stage",
    transactionId: "tx-candidate-1",
    committedAt: "2026-06-13T00:00:02.000Z",
    branchName: "candidate/candidate-1"
  };
}

function projectResourceFilesAppendOperation(): PlatformPersistenceWriteOperation {
  return {
    kind: "project-resource-files.append",
    namespace: "foundry",
    projectId: "project-1",
    resourceId: "resource-1",
    transactionId: "tx-append-1",
    committedAt: "2026-06-13T00:00:03.000Z",
    files: [
      {
        projectId: "project-1",
        resourceId: "resource-1",
        fileId: "file-3",
        fileName: "append.csv",
        mimeType: "text/csv",
        sizeBytes: 7,
        sha256: "sha-3",
        content: Buffer.from("id\n1\n2\n"),
        storage: {
          kind: "blob-ref",
          blobRef: "local://platform-blobs/foundry/project-resource-files/sha-3",
          metadata: { backend: "local-fs", storageArea: "blobs" }
        },
        createdAt: "2026-06-13T00:00:03.000Z",
        createdBy: "tester"
      }
    ]
  };
}

function projectResourceFilesCompactOperation(): PlatformPersistenceWriteOperation {
  return {
    kind: "project-resource-files.compact",
    namespace: "foundry",
    projectId: "project-1",
    resourceId: "resource-1",
    transactionId: "tx-compact-1",
    committedAt: "2026-06-13T00:00:04.000Z",
    compactedBy: "compactor"
  };
}

function projectResourceFilesDeleteOperation(): PlatformPersistenceWriteOperation {
  return {
    kind: "project-resource-files.delete",
    namespace: "foundry",
    projectId: "project-1",
    resourceId: "resource-1",
    transactionId: "tx-delete-1",
    committedAt: "2026-06-13T00:00:05.000Z",
    deletedBy: "deleter"
  };
}
