import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendTransactionSql,
  claimProjectionBatchSql,
  boundedLimit,
  claimProjectionLeaseSql,
  iso,
  optionalBoolean,
  optionalNumber,
  optionalString,
  persistenceTransactionContentMatches,
  POSTGRES_PROJECTION_BATCH_DEFAULT_LIMIT,
  POSTGRES_PROJECTION_BATCH_MAX_LIMIT,
  POSTGRES_WRITE_BATCH_IDLE_TRANSACTION_TIMEOUT_MS,
  POSTGRES_WRITE_BATCH_LOCK_TIMEOUT_MS,
  projectionBatchLimit,
  payloadTextFilterExpression,
  redactConnectionString,
  relationshipFromWorkflowLineageEventPayload,
  releaseProjectionLeaseSql,
  setProjectionCheckpointSql,
  writeBatchTransactionGuardStatements,
  workflowLineageBranchState
} from "../platform_persistence_postgres_model.js";

describe("platform persistence postgres model", () => {
  it("normalizes primitive row values", () => {
    assert.equal(iso(new Date("2026-05-26T00:00:00.000Z")), "2026-05-26T00:00:00.000Z");
    assert.equal(optionalString("  value  "), "value");
    assert.equal(optionalString("  "), undefined);
    assert.equal(optionalNumber("42"), 42);
    assert.equal(optionalNumber("not-a-number"), undefined);
    assert.equal(optionalBoolean(false), false);
    assert.equal(optionalBoolean("false"), undefined);
  });

  it("bounds limits and builds safe payload text filter expressions", () => {
    assert.equal(boundedLimit(12.8, 100, 500), 12);
    assert.equal(boundedLimit(Number.NaN, 100, 500), 100);
    assert.equal(boundedLimit(0, 100, 500), 1);
    assert.equal(boundedLimit(600, 100, 500), 500);
    assert.equal(payloadTextFilterExpression(["projectId"]), "payload_project_id");
    assert.equal(payloadTextFilterExpression(["resourceId"]), "payload_resource_id");
    assert.equal(payloadTextFilterExpression(["resourceType"]), "payload_resource_type");
    assert.equal(payloadTextFilterExpression(["agentId"]), "payload_agent_id");
    assert.equal(payloadTextFilterExpression(["status"]), "payload_status");
    assert.equal(payloadTextFilterExpression(["dataset", "datasetId"]), "payload_dataset_id");
    assert.equal(payloadTextFilterExpression(["dataset", "projectId"]), "payload_dataset_project_id");
    assert.equal(payloadTextFilterExpression(["dataset", "resourceId"]), "payload_dataset_resource_id");
    assert.equal(payloadTextFilterExpression(["dataset", "resourceType"]), "payload_dataset_resource_type");
    assert.equal(payloadTextFilterExpression(["dataset", "objectTypeId"]), "payload_dataset_object_type_id");
    assert.equal(payloadTextFilterExpression(["transactionId"]), "payload_transaction_id");
    assert.equal(payloadTextFilterExpression(["source", "provider"]), "payload_source_provider");
    assert.equal(payloadTextFilterExpression(["recordId"]), "payload_record_id");
    assert.equal(payloadTextFilterExpression(["project", "status_id"]), "payload #>> '{project,status_id}'");
    assert.throws(() => payloadTextFilterExpression(["project.status"]), /invalid persistence payload filter path/);
    assert.throws(() => payloadTextFilterExpression([]), /invalid persistence payload filter path/);
  });

  it("redacts connection strings without leaking passwords", () => {
    assert.deepEqual(redactConnectionString("postgres://alice:secret@db.internal:5432/foundry"), {
      database: "foundry",
      host: "db.internal",
      user: "alice"
    });
    assert.deepEqual(redactConnectionString("not a url"), {});
  });

  it("builds transaction-local write guards for high-concurrency batches", () => {
    assert.equal(POSTGRES_WRITE_BATCH_LOCK_TIMEOUT_MS, 5000);
    assert.equal(POSTGRES_WRITE_BATCH_IDLE_TRANSACTION_TIMEOUT_MS, 15000);
    assert.deepEqual(writeBatchTransactionGuardStatements(), [
      "set local lock_timeout = '5000ms'",
      "set local idle_in_transaction_session_timeout = '15000ms'"
    ]);
  });

  it("bounds projection transaction batch reads", () => {
    assert.equal(POSTGRES_PROJECTION_BATCH_DEFAULT_LIMIT, 100);
    assert.equal(POSTGRES_PROJECTION_BATCH_MAX_LIMIT, 1000);
    assert.equal(projectionBatchLimit(undefined), 100);
    assert.equal(projectionBatchLimit(0), 1);
    assert.equal(projectionBatchLimit(12.8), 12);
    assert.equal(projectionBatchLimit(5000), 1000);
  });

  it("builds append-only transaction and monotonic checkpoint SQL", () => {
    const transactionSql = appendTransactionSql();
    assert.match(transactionSql, /on conflict .* do nothing/s);
    assert.match(transactionSql, /insert into platform_transaction_idempotency/s);
    assert.match(transactionSql, /pg_get_serial_sequence\('platform_transactions', 'transaction_seq'\)/);
    assert.match(transactionSql, /union all/s);
    assert.match(transactionSql, /from platform_transaction_receipts receipt/s);
    assert.doesNotMatch(transactionSql, /join platform_transactions existing/s);
    assert.match(transactionSql, /payload_digest/s);
    assert.match(transactionSql, /saved as materialized/s);
    assert.match(transactionSql, /insert into platform_dataset_kernel_projection_heads/s);
    assert.match(transactionSql, /where area = 'dataset-kernel' and stream = 'write-projections'/s);
    assert.match(transactionSql, /excluded\.transaction_seq > platform_dataset_kernel_projection_heads\.transaction_seq/s);

    const checkpointSql = setProjectionCheckpointSql();
    assert.match(checkpointSql, /on conflict .* do update set/s);
    assert.match(checkpointSql, /platform_projection_checkpoints\.checkpoint_seq < excluded\.checkpoint_seq/);
    assert.match(checkpointSql, /platform_projection_checkpoints\.updated_at <= excluded\.updated_at/);
  });

  it("builds token-guarded projection lease SQL", () => {
    const claimSql = claimProjectionLeaseSql();
    assert.match(claimSql, /insert into platform_projection_leases/s);
    assert.match(claimSql, /platform_projection_leases\.lease_until <= excluded\.claimed_at/);
    assert.match(claimSql, /platform_projection_leases\.worker_id = excluded\.worker_id/);
    assert.match(claimSql, /platform_projection_leases\.lease_token = excluded\.lease_token/);
    assert.match(claimSql, /returning organization_id, space_id, namespace, area, projection_id, stream/s);

    const releaseSql = releaseProjectionLeaseSql();
    assert.match(releaseSql, /delete from platform_projection_leases/s);
    assert.match(releaseSql, /worker_id = \$7 and lease_token = \$8/);
  });

  it("builds single-round-trip projection batch claim SQL", () => {
    const batchSql = claimProjectionBatchSql();
    assert.match(batchSql, /with lease as/s);
    assert.match(batchSql, /checkpoint as/s);
    assert.match(batchSql, /transaction_batch as/s);
    assert.match(batchSql, /and transaction_seq > coalesce\(\(select checkpoint_seq from checkpoint\), 0\)/);
    assert.match(batchSql, /and exists \(select 1 from lease\)/);
    assert.match(batchSql, /left join checkpoint on true/s);
    assert.match(batchSql, /left join transaction_batch on true/s);
    assert.match(batchSql, /limit \$11/);
  });

  it("detects conflicting transaction id reuse with stable payload ordering", () => {
    const transaction = {
      namespace: "foundry",
      area: "config",
      stream: "workspace",
      transactionId: "tx-1",
      transactionType: "APPEND" as const,
      subjectId: "draft-one",
      payload: { z: 1, nested: { b: true, a: "first" } },
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester"
    };

    assert.equal(persistenceTransactionContentMatches(transaction, {
      ...transaction,
      payload: { nested: { a: "first", b: true }, z: 1 }
    }), true);
    assert.equal(persistenceTransactionContentMatches(transaction, {
      ...transaction,
      payload: { nested: { a: "changed", b: true }, z: 1 }
    }), false);
  });

  it("maps workflow lineage relationships from event payloads", () => {
    assert.equal(workflowLineageBranchState("changed"), "changed");
    assert.equal(workflowLineageBranchState("unknown"), undefined);
    assert.deepEqual(relationshipFromWorkflowLineageEventPayload({
      relationship: {
        id: "rel-1",
        from: "dataset-a",
        to: "dataset-b",
        relationType: "feeds",
        label: "Feeds",
        branchState: "live"
      }
    }, "2026-05-26T00:00:00.000Z", "tester"), {
      id: "rel-1",
      from: "dataset-a",
      to: "dataset-b",
      label: "Feeds",
      relationType: "feeds",
      branchState: "live",
      updatedAt: "2026-05-26T00:00:00.000Z",
      updatedBy: "tester"
    });
    assert.equal(relationshipFromWorkflowLineageEventPayload({ relationship: { id: "rel-1" } }, "now"), undefined);
  });
});
