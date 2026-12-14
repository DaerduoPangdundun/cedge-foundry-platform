import { deletePostgresProjectResource } from "../../apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts";
import { executePlatformDatasetKernelReadPlan, planPlatformDatasetKernelGovernedActiveViewRead } from "../../apps/api/src/core/persistence/platform_dataset_kernel_read_planner.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { canonicalMirrorGenerationDigest } from "../../apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_generation_support.ts";
import { PostgresDataConnectionMirrorGenerationPersistence } from "../../apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_generations.ts";

test("staging retries only a timed-out manifest lock and rechecks the generation in a fresh transaction", async () => {
  const timeout = Object.assign(new Error("lock timeout"), { code: "55P03" });
  const scope = {
    organizationId: "platform", spaceId: "platform-default", namespace: "test",
    generationId: "generation-one", mirrorId: "mirror-one"
  };
  const page = {
    ...scope,
    events: [{
      eventId: "event-one", rowId: "row-one", mirrorId: scope.mirrorId, runId: "run-one",
      sourceId: "source", sourcePrimaryKey: "one", operation: "upsert", targetDatasetId: "dataset",
      contentDigest: "content:one", payload: { id: "one" }, diagnostics: [],
      committedAt: "2026-12-15T00:00:00Z", ingestedAt: "2026-12-15T00:00:00Z",
      provenance: { provider: "source_mirror", registryVersion: "test", sourceSystem: "test" }
    }]
  };
  for (const mode of ["replay", "expired", "busy", "after-lock", "conflict"]) {
    const trace = [];
    let locks = 0;
    const client = {
      async query(sql, params) {
        if (/^begin\b/i.test(sql)) trace.push("begin");
        if (sql === "commit" || sql === "rollback") trace.push(sql);
        if (sql.includes("for update")) {
          locks++;
          if (mode === "busy" || (locks === 1 && (mode === "replay" || mode === "expired"))) throw timeout;
          if (mode === "expired") return { rows: [] };
          return { rows: [{ run_id: "run-one", target_dataset_id: "dataset", staged_row_count: "1" }] };
        }
        if (sql.includes("select row_id, row_digest")) {
          if (mode === "after-lock") throw timeout;
          assert.deepEqual(params?.[5], ["row-one"]);
          const digest = canonicalMirrorGenerationDigest(page.events[0]);
          return { rows: [{ row_id: "row-one", row_digest: mode === "conflict" ? "other" : digest }] };
        }
        assert.doesNotMatch(sql, /insert into platform_data_connection_mirror_generation_rows/i);
        return { rows: [] };
      },
      release() { trace.push("release"); }
    };
    const persistence = new PostgresDataConnectionMirrorGenerationPersistence(
      { connect: async () => client }, async () => undefined
    );
    if (mode === "replay") {
      assert.equal((await persistence.stageRows(page)).acceptedRows, 0);
      assert.deepEqual(trace, ["begin", "rollback", "release", "begin", "commit", "release"]);
    } else {
      await assert.rejects(persistence.stageRows(page), mode === "expired" ? /expired/
        : mode === "conflict" ? /conflicting row retry/ : /lock timeout/);
      assert.equal(locks, mode === "busy" ? 3 : mode === "expired" ? 2 : 1);
      assert.equal(trace.filter(entry => entry === "rollback").length, locks);
    }
  }
});

test("never falls back to older materializations for a blocked projection, in either proof mode", async () => {
  const head = {
    dataset: { datasetId: "mirror", projectId: "current" },
    datasetTransactionId: "blocked-tx", ledgerTransactionId: "ledger-id", transactionSeq: 1,
    provider: "data_connection_mirror", rowEventCount: 0,
    projectionStatus: "blocked", createdAt: "2026-12-15T00:00:00.000Z"
  };
  const persistence = {
    datasetKernelProjectionHeads: {
      listLatestPage: async () => ({ items: [head] }),
      getLatest: async () => head
    },
    listRecords: async () => { throw new Error("a blocked head must stop the read"); }
  };
  for (const proofMode of ["full", "projection_head"]) {
    const result = await executePlatformDatasetKernelReadPlan(persistence,
      planPlatformDatasetKernelGovernedActiveViewRead(head.dataset, { namespace: "foundry" }, { proofMode }));
    assert.equal(result.read.status, "projection_blocked");
    assert.equal(result.read.activeView, undefined);
    assert.equal(result.read.ledgerTransactionId, head.ledgerTransactionId);
    assert.equal(result.recommendedAction, "repair_projection");
  }
});

test("permanent resource deletion blocks only scoped file projections under the upload lock", async () => {
  const statements = [];
  const client = { async query(sql, params) {
    statements.push({ sql, params });
    return { rows: [], rowCount: 0 };
  } };
  await deletePostgresProjectResource(client, {
    kind: "project-resource.delete", organizationId: "org", spaceId: "space",
    namespace: "ns", projectId: "project", resourceId: "res"
  });
  const index = fragment => statements.findIndex(q => q.sql.includes(fragment));
  const lock = index(":project-resource-files");
  const fence = index("update platform_dataset_kernel_projection_heads");
  assert.ok(lock >= 0 && lock < fence && fence < index("delete from platform_project_resource_file_manifests"));
  assert.deepEqual(statements[fence].params, ["org", "space", "ns", "project", "res"]);
  for (const fragment of [
    "set projection_status = 'blocked'", "organization_id = $1 and space_id = $2 and namespace = $3",
    "dataset ->> 'projectId' = $4 and dataset ->> 'resourceId' = $5",
    "provider = 'project_resource_files' and projection_status = 'ready'"
  ]) assert.ok(statements[fence].sql.includes(fragment));
});
