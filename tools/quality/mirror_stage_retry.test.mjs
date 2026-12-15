import { projectionRetirementTransaction } from "../../apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_dataset_kernel.ts";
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
  const fence = index("from platform_dataset_kernel_projection_heads h");
  assert.ok(lock >= 0 && lock < fence && fence < index("delete from platform_project_resource_file_manifests"));
  assert.deepEqual(statements[fence].params, ["org", "space", "ns", "project", "res", "dataset-kernel", "write-projections"]);
  for (const fragment of [
    "for update of h", "h.organization_id = $1 and h.space_id = $2 and h.namespace = $3",
    "h.dataset ->> 'projectId' = $4 and h.dataset ->> 'resourceId' = $5",
    "h.provider = 'project_resource_files' and h.projection_status = 'ready'"
  ]) assert.ok(statements[fence].sql.includes(fragment));
});

test("retirement advances the ledger without changing the original dataset proof", () => {
  const dataset = { datasetId: "files", projectId: "project", resourceId: "res" };
  const source = {
    provider: "project_resource_files", transaction_seq: "145", dataset,
    dataset_transaction_id: "file-tx", row_event_count: "7",
    payload: {
      kind: "platform_dataset_kernel_write_projection_ledger_entry", provider: "project_resource_files",
      dataset, projectionStatus: "ready", blockers: [], transaction: { transactionId: "file-tx" },
      activeView: { viewId: "original" }, lineage: {}, rowEventCount: 7, writeProjection: {}
    }
  };
  const scope = { organizationId: "org", spaceId: "space", namespace: "ns" };
  const time = "2026-12-01T10:20:00.000Z";
  const retire = (row) => projectionRetirementTransaction(scope, row, "project_resource_permanently_deleted", time);
  const event = retire(source);
  assert.equal(event.transactionId, "dataset-kernel:retire:145");
  assert.equal(event.stream, "write-projections");
  assert.equal(event.payload.projectionStatus, "blocked");
  assert.deepEqual(event.payload.blockers, ["project_resource_permanently_deleted"]);
  assert.equal(event.payload.rowEventCount, 7);
  assert.deepEqual(event.payload.transaction, source.payload.transaction);
  assert.equal(event.payload.writeProjection, undefined);
  assert.equal(source.payload.projectionStatus, "ready");
  assert.throws(() => retire({ ...source, payload: null }), /matching ledger/);
  assert.throws(() => retire({ ...source, dataset: { ...dataset, projectId: "other" } }), /matching ledger/);
  assert.throws(() => retire({ ...source, provider: "data_connection_mirror" }), /matching ledger/);
  assert.throws(() => retire({ ...source, row_event_count: 8 }), /matching ledger/);
  const archive = { reason: "project_directory_archived", eventId: "612", projectId: "project" };
  const original = source;
  const archived = projectionRetirementTransaction(scope, original, archive, time);
  assert.equal(archived.payload.projectArchiveEventId, "612");
  assert.deepEqual(archived.payload.blockers, ["project_directory_archived"]);
  assert.throws(() => projectionRetirementTransaction(scope, original, { ...archive, projectId: "wrong" }, time), /archive evidence/);
  assert.throws(() => projectionRetirementTransaction(scope, original, { ...archive, eventId: "0" }, time), /archive evidence/);
  assert.throws(() => projectionRetirementTransaction(scope, { ...original, provider: "object_index" }, archive, time), /archive evidence/);
});

test("isolates evidence and review state for publications of the same schema", async () => {
  const { platformDatasetKernelPrimitiveRecordId } = await import("../../packages/shared/src/platform_dataset_kernel_core.ts");
  const schema = {
    schemaDigest: "shared", schemaVersion: "v1", fieldFingerprint: "id",
    reviewState: "approved", changeStatus: "unchanged", evidence: ["transaction:a"]
  };
  const id = (value) => platformDatasetKernelPrimitiveRecordId("schema_governance", value);
  assert.match(id(schema), /^platform_storage_kernel\.primitive\.schema_governance:schema-v2:fnv1a128:[a-f0-9]{32}$/u);
  assert.equal(id(schema), id({ ...schema, recordId: "old", tableId: "old" }));
  assert.notEqual(id(schema), id({ ...schema, evidence: ["transaction:b"] }));
  assert.notEqual(id(schema), id({ ...schema, reviewState: "pending" }));
  assert.notEqual(id(schema), id({ ...schema, fieldFingerprint: "id,type" }));
  assert.notEqual(id({ ...schema, evidence: ["a", "b"] }), id({ ...schema, evidence: ["a|b"] }));
});
