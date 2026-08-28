import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import {
  PostgresPlatformWriteProposalPersistence,
  upsertPostgresGovernedWriteProposal
} from "../domains/platform_persistence_postgres_write_proposals.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("PostgresPlatformWriteProposalPersistence", () => {
  it("sets the proposal tenant context before a DatasetKernel batch upsert", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const proposal = proposalRecord({ proposalId: "proposal-kernel-batch" });
    const event = auditEvent("governed_write.proposal.created", proposal.proposalId);
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 1 };
      }
    };

    await upsertPostgresGovernedWriteProposal(client as never, {
      kind: "governed-write.proposal.upsert",
      namespace: "default",
      proposal,
      event
    });

    assert.match(queries[0]?.sql ?? "", /set_config\('foundry\.organization_id'/u);
    assert.deepEqual(queries[0]?.params, [proposal.organizationId, proposal.spaceId, ""]);
    assert.match(queries[1]?.sql ?? "", /insert into platform_governed_write_proposals/u);
  });

  it("stores governed write proposals and execution outbox in dedicated tables", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const proposal = proposalRecord({
      proposalId: "proposal-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents",
      approvalRoles: ["maritime_approver"],
      separationOfDuties: true,
      approvedBy: "independent-reviewer",
      createdAt: "2026-06-20T11:00:00.000Z"
    });
    const outbox = outboxRecord({
      outboxId: "outbox-visible",
      proposalId: proposal.proposalId,
      projectId: proposal.projectId,
      resourceId: proposal.resourceId,
      updatedAt: "2026-06-20T11:05:00.000Z",
      nextRetryAt: "2026-06-20T12:00:00.000Z"
    });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_governed_write_proposals")) {
        return { rows: [{ payload: proposal }], rowCount: 1 };
      }
      if (sql.includes("from platform_governed_write_execution_outbox")) {
        return { rows: [{ payload: outbox }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const persistence = new PostgresPlatformWriteProposalPersistence(pool as never, async () => undefined);

    await persistence.upsertWriteProposal("default", proposal, auditEvent("governed_write.proposal.created", proposal.proposalId));
    await persistence.upsertWriteExecutionOutbox("default", outbox, auditEvent("governed_write.execution_outbox.created", outbox.outboxId));
    const read = await persistence.getWriteProposal("default", proposal.proposalId, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents"
    });
    const listed = await persistence.listWriteProposals("default", 10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents"
    });
    await persistence.listWriteProposals("default", 10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      actionTypeIds: ["review_vessel"],
      objectFocus: {
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        objectReferenceParameterIdsByActionType: {
          review_vessel: ["vessel"]
        }
      }
    });
    const allProposals = await persistence.listAllWriteProposals("default", {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents"
    });
    const outboxRows = await persistence.listWriteExecutionOutbox("default", 10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents"
    });
    const allOutboxRows = await persistence.listAllWriteExecutionOutbox("default", {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents"
    });
    const exactOutbox = await persistence.getWriteExecutionOutbox("default", outbox.outboxId, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents"
    });
    const drainRows = await persistence.listWriteExecutionOutboxForDrain("default", 10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-documents",
      now: "2026-06-20T12:30:00.000Z"
    });

    const proposalUpsert = queries.find((query) => query.sql.includes("insert into platform_governed_write_proposals"));
    const outboxUpsert = queries.find((query) => query.sql.includes("insert into platform_governed_write_execution_outbox"));
    assert.ok(proposalUpsert);
    assert.ok(outboxUpsert);
    assert.equal(proposalUpsert.params?.[2], "default");
    assert.equal(proposalUpsert.params?.[3], "proposal-visible");
    assert.equal(proposalUpsert.params?.[4], "draft");
    assert.equal(proposalUpsert.params?.[5], "demo-manufacturing-ops");
    const storedProposal = JSON.parse(String(proposalUpsert.params?.[21]));
    assert.equal(storedProposal.operation, "update_document");
    assert.equal(storedProposal.approvedBy, "independent-reviewer");
    assert.deepEqual(storedProposal.approvalRoles, ["maritime_approver"]);
    assert.equal(storedProposal.separationOfDuties, true);
    assert.equal(outboxUpsert.params?.[3], "outbox-visible");
    assert.equal(outboxUpsert.params?.[4], "proposal-visible");
    assert.equal(outboxUpsert.params?.[5], "ready_for_retry");
    assert.equal(outboxUpsert.params?.[13], "2026-06-20T12:00:00.000Z");
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_events")), true);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(read?.proposalId, "proposal-visible");
    assert.deepEqual(listed.map((row) => row.proposalId), ["proposal-visible"]);
    assert.deepEqual(allProposals.map((row) => row.proposalId), ["proposal-visible"]);
    assert.deepEqual(outboxRows.map((row) => row.outboxId), ["outbox-visible"]);
    assert.deepEqual(allOutboxRows.map((row) => row.outboxId), ["outbox-visible"]);
    assert.equal(exactOutbox?.outboxId, "outbox-visible");
    assert.deepEqual(drainRows.map((row) => row.outboxId), ["outbox-visible"]);
    assert.equal(queries.some((query) => query.sql.includes("outbox_id = $4")), true);
    assert.equal(queries.some((query) => query.sql.includes("status in ('waiting_executor', 'ready_for_retry')")), true);
    assert.equal(queries.some((query) => query.sql.includes("next_retry_at is null or next_retry_at <=")), true);
    const focusedProposalQuery = queries.find((query) => (
      query.sql.includes("from platform_governed_write_proposals")
      && query.sql.includes("action_type_id = any")
    ));
    assert.ok(focusedProposalQuery);
    assert.match(focusedProposalQuery.sql, /jsonb_array_elements_text/);
    assert.match(focusedProposalQuery.sql, /executionTarget,objectPreview/);
    assert.equal(focusedProposalQuery.params?.some((parameter) => (
      Array.isArray(parameter) && parameter.includes("review_vessel")
    )), true);
    assert.equal(focusedProposalQuery.params?.includes("vessel-one"), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
    assert.equal(queries.some((query) =>
      query.sql.includes("from platform_governed_write_proposals") &&
      !query.sql.toLowerCase().includes("limit")
    ), true);
    assert.equal(queries.some((query) =>
      query.sql.includes("from platform_governed_write_execution_outbox") &&
      !query.sql.toLowerCase().includes("limit")
    ), true);
  });

  it("claims eligible outbox rows with skip-locked leases and fences completion", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const outbox = outboxRecord({ outboxId: "outbox-claimed" });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("with candidates as")) {
        return {
          rows: [{
            payload: outbox,
            worker_id: "worker-one",
            lease_token: "lease-seed/outbox-claimed",
            lease_until: "2026-06-20T12:35:00.000Z",
            fence: "7"
          }],
          rowCount: 1
        };
      }
      if (sql.includes("set lease_until = $9")) {
        return {
          rows: [{
            worker_id: "worker-one",
            lease_token: "lease-seed/outbox-claimed",
            lease_until: "2026-06-20T12:39:00.000Z",
            fence: "7"
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const persistence = new PostgresPlatformWriteProposalPersistence(pool as never, async () => undefined);

    const claims = await persistence.claimWriteExecutionOutbox("default", 5, {
      ...TEST_TENANT,
      projectId: outbox.projectId,
      now: "2026-06-20T12:30:00.000Z",
      workerId: "worker-one",
      leaseTokenSeed: "lease-seed",
      leaseUntil: "2026-06-20T12:35:00.000Z"
    });
    const renewed = await persistence.renewWriteExecutionOutboxClaim("default", {
      ...TEST_TENANT,
      outboxId: outbox.outboxId,
      workerId: claims[0]!.workerId,
      leaseToken: claims[0]!.leaseToken,
      leaseUntil: "2026-06-20T12:39:00.000Z",
      fence: claims[0]!.fence,
      now: "2026-06-20T12:34:00.000Z"
    });
    await persistence.upsertWriteExecutionOutbox(
      "default",
      { ...outbox, status: "executed" },
      auditEvent("governed_write.execution_outbox.drained", outbox.outboxId),
      renewed ?? claims[0]
    );

    assert.equal(claims.length, 1);
    assert.equal(claims[0]?.leaseToken, "lease-seed/outbox-claimed");
    assert.equal(claims[0]?.fence, 7);
    const claimSql = queries.find((query) => query.sql.includes("with candidates as"))?.sql ?? "";
    assert.match(claimSql, /for update skip locked/);
    assert.match(claimSql, /lease_until is null or outbox\.lease_until <=/);
    assert.match(claimSql, /fence = outbox\.fence \+ 1/);
    const renewal = queries.find((query) => query.sql.includes("set lease_until = $9"));
    assert.ok(renewal);
    assert.match(renewal.sql, /and worker_id = \$5/);
    assert.match(renewal.sql, /and lease_token = \$6/);
    assert.match(renewal.sql, /and fence = \$7/);
    assert.match(renewal.sql, /and lease_until > \$8::timestamptz/);
    assert.deepEqual(
      renewal.params?.slice(3),
      [
        "outbox-claimed",
        "worker-one",
        "lease-seed/outbox-claimed",
        7,
        "2026-06-20T12:34:00.000Z",
        "2026-06-20T12:39:00.000Z"
      ]
    );
    assert.equal(renewed?.leaseUntil, "2026-06-20T12:39:00.000Z");
    const completion = queries.find((query) => query.sql.includes("and lease_token = $20"));
    assert.ok(completion);
    assert.match(completion.sql, /and fence = \$21/);
    assert.match(completion.sql, /lease_token = null/);
    assert.deepEqual(completion.params?.slice(-2), ["lease-seed/outbox-claimed", 7]);
  });

  it("opens and resolves a durable outbox alert in the fenced outbox transaction", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const failed = outboxRecord({
      outboxId: "outbox-dead-letter",
      status: "failed",
      attempt: 3,
      maxAttempts: 3,
      blockedReason: "retry budget exhausted"
    });
    const pool = postgresPool((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_governed_write_outbox_alerts") && sql.includes("for update")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("from platform_governed_write_outbox_alerts") && sql.includes("active = true")) {
        return {
          rows: [{
            payload: {
              alertId: "governed-write-outbox:outbox-dead-letter",
              outboxId: failed.outboxId,
              proposalId: failed.proposalId,
              severity: "critical",
              active: true,
              message: "retry budget exhausted",
              attempt: 3,
              maxAttempts: 3,
              firstOpenedAt: failed.updatedAt,
              lastChangedAt: failed.updatedAt,
              ...TEST_TENANT
            }
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const persistence = new PostgresPlatformWriteProposalPersistence(pool as never, async () => undefined);

    await persistence.upsertWriteExecutionOutbox(
      "default",
      failed,
      auditEvent("governed_write.execution_outbox.failed", failed.outboxId)
    );
    const alerts = await persistence.listWriteExecutionOutboxAlerts("default", 10, TEST_TENANT);
    await persistence.upsertWriteExecutionOutbox(
      "default",
      { ...failed, status: "ready_for_retry", maxAttempts: 4 },
      auditEvent("governed_write.execution_outbox.manual_retry_requested", failed.outboxId)
    );

    assert.equal(alerts[0]?.outboxId, failed.outboxId);
    const opened = queries.find((query) => query.sql.includes("insert into platform_governed_write_outbox_alerts"));
    assert.ok(opened);
    assert.equal(opened.params?.[0], TEST_TENANT.organizationId);
    assert.equal(opened.params?.[4], failed.outboxId);
    assert.equal(opened.params?.[10], "retry budget exhausted");
    const resolved = queries.find((query) => query.sql.includes("update platform_governed_write_outbox_alerts"));
    assert.ok(resolved);
    assert.match(resolved.sql, /and active = true/);
    assert.equal(queries.some((query) => query.params?.includes("governed_write.execution_outbox.alert_opened")), true);
    assert.equal(queries.some((query) => query.params?.includes("governed_write.execution_outbox.alert_resolved")), true);
  });
});

function postgresPool(
  query: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => query(sql, params),
      release: () => undefined
    })
  };
}

function auditEvent(eventType: string, subjectId: string) {
  return {
    namespace: "default",
    eventType,
    subjectId,
    createdAt: "2026-06-20T11:10:00.000Z",
    payload: { subjectId }
  };
}

function proposalRecord(overrides: Partial<WriteProposalRecord> = {}): WriteProposalRecord {
  return {
    ...TEST_TENANT,
    proposalId: "proposal-one",
    projectId: "demo-manufacturing-ops",
    resourceId: "windchill-documents",
    resourceType: "governed-write",
    requestedBy: "platform-admin",
    createdAt: "2026-06-20T10:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "high",
    title: "Update Windchill document",
    question: "Approve updating this document?",
    operation: "update_document",
    actionTypeId: "windchill-update-document",
    actionTypeVersion: "1",
    target: "WTDocument:DOC-100",
    rationale: "Operator requested a governed update.",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: "",
    ...overrides
  };
}

function outboxRecord(overrides: Partial<WriteExecutionOutboxRecord> = {}): WriteExecutionOutboxRecord {
  return {
    ...TEST_TENANT,
    outboxId: "outbox-one",
    proposalId: "proposal-one",
    projectId: "demo-manufacturing-ops",
    resourceId: "windchill-documents",
    resourceType: "governed-write",
    operation: "update_document",
    actionTypeId: "windchill-update-document",
    status: "ready_for_retry",
    attempt: 1,
    maxAttempts: 3,
    createdAt: "2026-06-20T10:30:00.000Z",
    updatedAt: "2026-06-20T10:35:00.000Z",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true,
    ...overrides
  };
}
