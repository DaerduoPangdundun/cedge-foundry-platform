import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PostgresPlatformGlobalSearchPersistence } from "../domains/platform_persistence_postgres_global_search.js";

describe("PostgresPlatformGlobalSearchPersistence", () => {
  it("stores, queries, and compacts latest global search snapshots with bounded SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select snapshot_id, generated_at, document_count, diagnostics")) {
          return {
            rows: [{
              snapshot_id: "global-search:latest",
              generated_at: "2026-06-20T00:00:00.000Z",
              document_count: 2,
              diagnostics: ["ok"]
            }],
            rowCount: 1
          };
        }
        if (sql.includes("delete from platform_global_search_documents")) {
          return { rows: [], rowCount: 4 };
        }
        if (sql.includes("delete from platform_global_search_snapshots")) {
          return { rows: [], rowCount: 2 };
        }
        if (
          sql.includes("from platform_global_search_documents")
          || sql.includes("from platform_search_global_document_candidates_like")
        ) {
          return {
            rows: [{
              document_id: "project_resource:resource-one",
              result_id: "resource-one",
              kind: "project_resource",
              title: "Support Requests",
              context: "Manufacturing Demo",
              document_text: "Support Requests active analysis_path",
              search_text: "support requests active analysis_path",
              score_base: 1.2,
              project_id: "project-one",
              resource_id: "resource-one",
              resource_type: "analysis_path",
              raw: { projectId: "project-one" }
            }],
            rowCount: 1
          };
        }
        if (sql.includes("is_latest = true") && sql.includes("select snapshot_id")) {
          return { rows: [{ snapshot_id: "global-search:latest" }], rowCount: 1 };
        }
        if (sql.includes("skip locked")) {
          return { rows: [{ snapshot_id: "global-search:old-1" }, { snapshot_id: "global-search:old-2" }], rowCount: 2 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformGlobalSearchPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    await persistence.replaceSnapshot("foundry-platform", {
      snapshotId: "global-search:latest",
      generatedAt: "2026-06-20T00:00:00.000Z",
      documentCount: 2,
      diagnostics: ["ok"],
      documents: [{
        documentId: "project_resource:resource-one",
        id: "resource-one",
        kind: "project_resource",
        title: "Support Requests",
        context: "Manufacturing Demo",
        text: "Support Requests active analysis_path",
        scoreBase: 1.2,
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "analysis_path",
        raw: { projectId: "project-one" }
      }, {
        documentId: "data_connection_mirrored_row:row-sr-100",
        id: "row-sr-100",
        kind: "data_connection_mirrored_row",
        title: "Pump vibration",
        context: "Data Connection mirror / dataset:support-requests",
        text: "SR-100 Pump vibration",
        scoreBase: 1.28,
        projectId: "project-one",
        resourceId: "source-resource",
        resourceType: "data-connection-source",
        raw: { sourcePrimaryKey: "support_requests/SR-100" }
      }]
    }, {
      actor: "worker-one",
      documentBatchSize: 1,
      tenant: { organizationId: "org-a", spaceId: "space-a" }
    });
    const result = await persistence.queryLatestDocuments("foundry-platform", {
      organizationId: "org-a",
      spaceId: "space-a",
      query: "support requests",
      kind: "project_resource",
      projectId: "project-one",
      resourceType: "analysis_path",
      limit: 5000
    });
    const visibleProjectResult = await persistence.queryLatestDocuments("foundry-platform", {
      organizationId: "org-a",
      spaceId: "space-a",
      query: "support",
      kind: "project_resource",
      projectIds: ["project-two", "project-one", "project-one", " "],
      limit: 5
    });
    const compacted = await persistence.compactSnapshots("foundry-platform", {
      organizationId: "org-a",
      spaceId: "space-a",
      retainSnapshots: 3,
      limit: 5
    });

    const documentInserts = queries.filter((query) =>
      query.sql.includes("insert into platform_global_search_documents")
    );
    assert.equal(documentInserts.length, 2);
    const documentInsert = documentInserts[0];
    assert.ok(documentInsert);
    assert.match(documentInsert.sql, /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(documentInsert.sql, /document_text/);
    const rows = JSON.parse(String(documentInsert.params?.[0])) as Array<Record<string, unknown>>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.document_id, "project_resource:resource-one");
    assert.equal(rows[0]?.result_id, "resource-one");
    assert.equal(rows[0]?.document_text, "Support Requests active analysis_path");
    assert.equal(rows[0]?.search_text, "support requests manufacturing demo support requests active analysis_path");
    assert.equal(rows[0]?.created_by, "worker-one");
    const secondRows = JSON.parse(String(documentInserts[1]?.params?.[0])) as Array<Record<string, unknown>>;
    assert.equal(secondRows.length, 1);
    assert.equal(secondRows[0]?.document_id, "data_connection_mirrored_row:row-sr-100");
    assert.equal(secondRows[0]?.search_text, "pump vibration data connection mirror / dataset:support-requests sr-100 pump vibration");

    const documentQuery = queries.find((query) =>
      query.sql.includes("select document_id, result_id") &&
      query.sql.includes("from platform_search_global_document_candidates_like")
    );
    assert.ok(documentQuery);
    assert.match(documentQuery.sql, /kind = \$5/);
    assert.match(documentQuery.sql, /\(project_id is null or project_id = \$6\)/);
    assert.match(documentQuery.sql, /\(resource_type is null or resource_type = \$7\)/);
    assert.match(documentQuery.sql, /platform_search_global_document_candidates_like\(\$3, \$4, \$8\)/);
    assert.match(documentQuery.sql, /search_text like \$9 escape/);
    assert.equal(documentQuery.params?.[9], 1000);
    assert.equal(result.latestSnapshotId, "global-search:latest");
    assert.equal(result.documents[0]?.text, "Support Requests active analysis_path");

    const documentQueries = queries.filter((query) =>
      query.sql.includes("select document_id, result_id") &&
      query.sql.includes("from platform_search_global_document_candidates_like")
    );
    const visibleProjectDocumentQuery = documentQueries.at(-1);
    assert.ok(visibleProjectDocumentQuery);
    assert.match(visibleProjectDocumentQuery.sql, /kind = \$5/);
    assert.match(visibleProjectDocumentQuery.sql, /\(project_id is null or project_id = any\(\$6::text\[\]\)\)/);
    assert.match(visibleProjectDocumentQuery.sql, /platform_search_global_document_candidates_like\(\$3, \$4, \$7\)/);
    assert.deepEqual(visibleProjectDocumentQuery.params?.[5], ["project-two", "project-one"]);
    assert.equal(visibleProjectDocumentQuery.params?.[7], 5);
    assert.equal(visibleProjectResult.latestSnapshotId, "global-search:latest");

    const staleSelect = queryContaining(queries, "for update of snapshots skip locked");
    assert.match(staleSelect.sql, /row_number\(\) over/);
    assert.match(staleSelect.sql, /snapshot_rank > \$5/);
    assert.match(staleSelect.sql, /limit \$6/);
    assert.deepEqual(staleSelect.params, [
      "org-a",
      "space-a",
      "foundry-platform",
      "global-search:latest",
      3,
      5
    ]);
    const documentDelete = queries.find((query) =>
      query.sql.includes("delete from platform_global_search_documents") &&
      query.sql.includes("snapshot_id = any($4::text[])")
    );
    const snapshotDelete = queries.find((query) =>
      query.sql.includes("delete from platform_global_search_snapshots") &&
      query.sql.includes("snapshot_id = any($4::text[])")
    );
    assert.ok(documentDelete);
    assert.ok(snapshotDelete);
    assert.match(documentDelete.sql, /snapshot_id = any\(\$4::text\[\]\)/);
    assert.deepEqual(documentDelete.params?.[3], ["global-search:old-1", "global-search:old-2"]);
    assert.deepEqual(snapshotDelete.params?.[3], ["global-search:old-1", "global-search:old-2"]);
    assert.deepEqual(compacted, {
      latestSnapshotId: "global-search:latest",
      retainedSnapshots: 3,
      staleSnapshotIds: ["global-search:old-1", "global-search:old-2"],
      snapshotRowsDeleted: 2,
      documentRowsDeleted: 4
    });
  });

  it("bounds large global search document parameters by encoded bytes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformGlobalSearchPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );
    const largeText = "g".repeat(2 * 1024 * 1024);

    await persistence.replaceSnapshot("foundry-platform", {
      snapshotId: "global-search:large",
      generatedAt: "2026-06-20T00:00:00.000Z",
      documentCount: 3,
      diagnostics: [],
      documents: Array.from({ length: 3 }, (_, index) => ({
        documentId: `large-document-${index}`,
        id: `large-result-${index}`,
        kind: "project_resource" as const,
        title: `Large document ${index}`,
        context: "Load test",
        text: `${largeText}-${index}`,
        scoreBase: 1,
        raw: { index }
      }))
    }, {
      documentBatchSize: 5000,
      tenant: { organizationId: "org-a", spaceId: "space-a" }
    });

    const writes = queries.filter((query) => query.sql.includes("insert into platform_global_search_documents"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });
});

function queryContaining(
  queries: Array<{ sql: string; params?: unknown[] }>,
  text: string
): { sql: string; params?: unknown[] } {
  const query = queries.find((item) => item.sql.includes(text));
  assert.ok(query, `expected SQL containing ${text}`);
  return query;
}
