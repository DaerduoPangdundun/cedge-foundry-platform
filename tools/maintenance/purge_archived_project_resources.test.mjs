import assert from "node:assert/strict";
import test from "node:test";

import {
  archivedProjectResourcePurgeCandidateSql,
  archivedProjectResourcePurgeCountSql,
  archivedProjectResourcePurgeCutoff,
  canonicalProjectResourceDeleteSql,
  defaultArchivedProjectResourcePurgeOptions,
  datasetKernelDependentDeleteSql,
  directDependentDeleteSql,
  mirrorGenerationDependentDeleteSql,
  mirrorGenerationHeadDependentDeleteSql,
  parseArchivedProjectResourcePurgeArgs,
  projectResourceDirectDependentTables,
  purgeArchivedProjectResources
} from "./purge_archived_project_resources.mjs";

test("parseArchivedProjectResourcePurgeArgs keeps destructive purge dry-run by default", () => {
  const options = parseArchivedProjectResourcePurgeArgs([]);

  assert.equal(options.execute, false);
  assert.equal(options.retentionDays, 20);
  assert.equal(options.batchSize, defaultArchivedProjectResourcePurgeOptions.batchSize);
  assert.equal(options.organizationId, "platform");
  assert.equal(options.spaceId, "platform-default");
  assert.equal(options.namespace, "foundry");
});

test("parseArchivedProjectResourcePurgeArgs accepts explicit retention scope", () => {
  const options = parseArchivedProjectResourcePurgeArgs([
    "--yes",
    "--retention-days",
    "30",
    "--batch-size",
    "25",
    "--organization-id",
    "org-a",
    "--space-id",
    "space-a",
    "--namespace",
    "foundry-prod"
  ]);

  assert.equal(options.execute, true);
  assert.equal(options.retentionDays, 30);
  assert.equal(options.batchSize, 25);
  assert.equal(options.organizationId, "org-a");
  assert.equal(options.spaceId, "space-a");
  assert.equal(options.namespace, "foundry-prod");
});

test("archivedProjectResourcePurgeCutoff computes archive retention cutoff", () => {
  assert.equal(
    archivedProjectResourcePurgeCutoff("2026-06-27T00:00:00.000Z", 20).toISOString(),
    "2026-06-07T00:00:00.000Z"
  );
});

test("purge SQL targets only archived resources inside the selected tenant namespace", () => {
  const countSql = archivedProjectResourcePurgeCountSql();
  const candidateSql = archivedProjectResourcePurgeCandidateSql({ lock: true });

  assert.match(countSql, /from platform_project_resource_search_projection/);
  assert.match(countSql, /organization_id = \$1/);
  assert.match(countSql, /space_id = \$2/);
  assert.match(countSql, /namespace = \$3/);
  assert.match(countSql, /status = 'archived'/);
  assert.match(countSql, /updated_at < \$4::timestamptz/);
  assert.match(candidateSql, /join platform_resources resources/);
  assert.match(candidateSql, /for update of resources skip locked/);
});

test("dependent delete SQL includes project resource files and Data Connection content tables", () => {
  assert.equal(projectResourceDirectDependentTables.includes("platform_project_resources"), false);
  assert.ok(projectResourceDirectDependentTables.includes("platform_project_resource_file_manifests"));
  assert.equal(projectResourceDirectDependentTables.some((table) => table.includes("mirrored_dataset_row")), false);
  assert.ok(projectResourceDirectDependentTables.includes("platform_data_connection_sync_schedules"));
  assert.ok(projectResourceDirectDependentTables.includes("platform_executions"));

  const datasetKernelSql = datasetKernelDependentDeleteSql();
  assert.match(datasetKernelSql, /delete from platform_dataset_kernel_primitives target/);
  assert.match(datasetKernelSql, /platform_storage_kernel\.primitive\.dataset_transaction/);
  assert.match(datasetKernelSql, /payload_source_provider = 'data_connection_mirror'/);
  assert.match(datasetKernelSql, /payload->'source'->>'sourceId' = eligible\.resource_id/);
  assert.match(datasetKernelSql, /target\.payload_dataset_id = affected_datasets\.payload_dataset_id/);

  const directSql = directDependentDeleteSql("platform_data_connection_source_mirrors");
  assert.match(directSql, /jsonb_to_recordset\(\$1::jsonb\)/);
  assert.match(directSql, /delete from platform_data_connection_source_mirrors target/);
  assert.match(directSql, /target\.project_id = eligible\.project_id/);
  assert.match(directSql, /target\.resource_id = eligible\.resource_id/);

  const generationHeadSql = mirrorGenerationHeadDependentDeleteSql();
  assert.match(generationHeadSql, /platform_data_connection_mirror_generation_events events/);
  assert.match(generationHeadSql, /delete from platform_data_connection_mirror_heads heads/);
  assert.match(generationHeadSql, /heads\.active_generation_id = affected_generations\.generation_id/);

  const generationSql = mirrorGenerationDependentDeleteSql();
  assert.match(generationSql, /delete from platform_data_connection_mirror_generations generations/);
  assert.match(generationSql, /generations\.generation_id = affected_generations\.generation_id/);

  const canonicalSql = canonicalProjectResourceDeleteSql();
  assert.match(canonicalSql, /delete from platform_resources target/);
  assert.match(canonicalSql, /project-resource\/.*project_id.*resource_id/);
  assert.match(canonicalSql, /target\.kind_id = 'platform\.project-resource'/);
});

test("purgeArchivedProjectResources dry-run returns candidates without deleting", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("count(*)::bigint as eligible_rows")) {
        return {
          rows: [{
            eligible_rows: "2",
            oldest_archived_at: "2026-06-01T00:00:00.000Z",
            newest_archived_at: "2026-06-02T00:00:00.000Z"
          }]
        };
      }
      if (sql.includes("from platform_project_resource_search_projection search")) {
        return {
          rows: [{
            organization_id: "platform",
            space_id: "platform-default",
            namespace: "foundry",
            project_id: "project-a",
            resource_id: "resource-a",
            name: "Archived Source",
            resource_type: "data-connection-source",
            kind: "data",
            updated_at: "2026-06-01T00:00:00.000Z"
          }]
        };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const run = await purgeArchivedProjectResources(client, {
    now: "2026-06-27T00:00:00.000Z",
    dryRun: true
  });

  assert.equal(run.status, "ready");
  assert.equal(run.mode, "dry-run");
  assert.equal(run.cutoffAt, "2026-06-07T00:00:00.000Z");
  assert.equal(run.eligibleRows, 2);
  assert.equal(run.candidates.length, 1);
  assert.equal(run.deletedRows, 0);
  assert.equal(queries.some((query) => /delete from/i.test(query.sql)), false);
});

test("purgeArchivedProjectResources apply deletes dependent rows before resources and refreshes summaries", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("count(*)::bigint as eligible_rows")) {
        return { rows: [{ eligible_rows: "1" }] };
      }
      if (sql.includes("from platform_project_resource_search_projection search") && sql.includes("for update of resources skip locked")) {
        return {
          rows: [{
            organization_id: "platform",
            space_id: "platform-default",
            namespace: "foundry",
            project_id: "project-a",
            resource_id: "resource-a",
            name: "Archived Source",
            resource_type: "data-connection-source",
            kind: "data",
            updated_at: "2026-06-01T00:00:00.000Z"
          }]
        };
      }
      if (/delete from/i.test(sql)) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const run = await purgeArchivedProjectResources(client, {
    now: "2026-06-27T00:00:00.000Z",
    dryRun: false
  });

  const projectResourceDeleteIndex = queries.findIndex((query) =>
    query.sql.includes("delete from platform_resources target")
  );
  const mirrorGenerationDeleteIndex = queries.findIndex((query) =>
    query.sql.includes("delete from platform_data_connection_mirror_generations generations")
  );
  const datasetKernelDeleteIndex = queries.findIndex((query) =>
    query.sql.includes("delete from platform_dataset_kernel_primitives target")
  );
  const summaryDeleteIndex = queries.findIndex((query) =>
    query.sql.includes("delete from platform_project_resource_summary summary")
  );
  const summaryInsertIndex = queries.findIndex((query) =>
    query.sql.includes("insert into platform_project_resource_summary")
  );

  assert.equal(run.status, "applied");
  assert.equal(run.mode, "apply");
  assert.equal(run.purgedResources, 1);
  assert.ok(datasetKernelDeleteIndex >= 0);
  assert.ok(mirrorGenerationDeleteIndex >= 0);
  assert.ok(projectResourceDeleteIndex > mirrorGenerationDeleteIndex);
  assert.ok(summaryDeleteIndex > projectResourceDeleteIndex);
  assert.ok(summaryInsertIndex > summaryDeleteIndex);
  assert.ok(queries[0].sql === "begin");
  assert.ok(queries.some((query) => query.sql === "commit"));
  assert.equal(run.deletedRowsByTable.platform_resources, 1);
});
