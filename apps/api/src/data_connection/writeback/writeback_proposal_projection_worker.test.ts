import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionWriteBackProposalDrainRequest } from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import {
  createDataConnectionWriteBackProposalProjectionWorker,
  runDataConnectionWriteBackProposalProjectionBatch
} from "./writeback_proposal_projection_worker.js";
import { createPlatformProjectionWorkerService } from "../../core/persistence/platform_projection_workers.js";

describe("Data Connection writeback proposal projection worker", () => {
  it("drains runnable proposals through the Data Connection service", async () => {
    const requests: DataConnectionWriteBackProposalDrainRequest[] = [];
    const scopes: Array<DataConnectionProjectScope | undefined> = [];
    const tenantScope = {
      organizationId: "org-writeback-worker",
      spaceId: "space-writeback-worker"
    };
    const worker = createDataConnectionWriteBackProposalProjectionWorker({
      workerId: "runtime:data-connection-writeback-proposals",
      persistence: projectionLeasePersistence(),
      storage: { namespace: "runtime" },
      dataConnection: {
        drainWriteBackProposals: async (request, scope) => {
          requests.push(request);
          scopes.push(scope);
          return drainResponse({ completed: 2, executed: 2 });
        }
      },
      limit: 7,
      scope: tenantScope,
      leaseTokenFactory: () => "lease-writeback-one",
      clock: fixedClock("2026-06-14T00:00:00.000Z", "2026-06-14T00:00:01.000Z")
    });

    assert.equal(worker.namespace, "runtime");
    assert.equal(worker.area, "data-connection");
    assert.equal(worker.stream, "writeback-proposals");
    assert.equal(worker.projectionId, "data-connection.writeback-proposals");

    const result = await worker.runBatch();

    assert.equal(result.status, "completed");
    assert.equal(result.claimedAt, "2026-06-14T00:00:00.000Z");
    assert.equal(result.leaseUntil, "2026-06-14T00:00:30.000Z");
    assert.equal(result.leaseToken, "lease-writeback-one");
    assert.equal(result.transactionCount, 2);
    assert.deepEqual(result.transactions, []);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0], {
      actor: "platform.data-connection.writeback-worker",
      reason: "Scheduled Data Connection writeback proposal outbox drain.",
      limit: 7
    });
    assert.deepEqual(scopes, [tenantScope]);
  });

  it("stops the projection drain loop when proposals only block", async () => {
    let drains = 0;
    const service = createPlatformProjectionWorkerService([
      createDataConnectionWriteBackProposalProjectionWorker({
        workerId: "runtime:data-connection-writeback-proposals",
        persistence: projectionLeasePersistence(),
        dataConnection: {
          drainWriteBackProposals: async () => {
            drains += 1;
            return drainResponse({ completed: 0, blocked: 1, executed: 1 });
          }
        },
        clock: fixedClock("2026-06-14T00:00:00.000Z", "2026-06-14T00:00:01.000Z")
      })
    ]);

    const drain = await service.drain({ maxBatchesPerWorker: 5 });

    assert.equal(drains, 1);
    assert.equal(drain.workers.length, 1);
    assert.equal(drain.workers[0]?.status, "empty");
    assert.equal(drain.workers[0]?.transactionCount, 1);
    assert.equal(drain.summary.empty, 1);
    assert.equal(drain.summary.transactions, 1);
  });

  it("bounds worker batch limits before calling the service", async () => {
    const requests: DataConnectionWriteBackProposalDrainRequest[] = [];
    const result = await runDataConnectionWriteBackProposalProjectionBatch({
      workerId: "runtime:data-connection-writeback-proposals",
      persistence: projectionLeasePersistence(),
      limit: 500,
      dataConnection: {
        drainWriteBackProposals: async (request) => {
          requests.push(request);
          return drainResponse({ completed: 0, executed: 0 });
        }
      },
      clock: fixedClock("2026-06-14T00:00:00.000Z", "2026-06-14T00:00:00.000Z")
    });

    assert.equal(result.status, "empty");
    assert.equal(requests[0]?.limit, 50);
  });

  it("does not drain when another runtime owns the projection lease", async () => {
    let drains = 0;
    const result = await runDataConnectionWriteBackProposalProjectionBatch({
      workerId: "runtime:data-connection-writeback-proposals",
      persistence: projectionLeasePersistence(false),
      dataConnection: {
        drainWriteBackProposals: async () => {
          drains += 1;
          return drainResponse({ completed: 1, executed: 1 });
        }
      },
      leaseTokenFactory: () => "contended-token",
      clock: fixedClock("2026-06-14T00:00:00.000Z")
    });

    assert.equal(result.status, "not_acquired");
    assert.equal(result.leaseToken, "contended-token");
    assert.equal(drains, 0);
  });
});

function projectionLeasePersistence(acquired = true) {
  return {
    claimProjectionLease: async (claim: {
      namespace: string;
      area: string;
      stream: string;
      projectionId: string;
      workerId: string;
      leaseToken: string;
      claimedAt: string;
      leaseUntil: string;
      organizationId?: string;
      spaceId?: string;
    }) => acquired ? { ...claim, updatedAt: claim.claimedAt } : null,
    releaseProjectionLease: async () => true
  };
}

function drainResponse(summary: {
  completed: number;
  executed: number;
  blocked?: number;
}) {
  return {
    ok: true,
    kind: "data_connection_writeback_proposal_drain" as const,
    generatedAt: "2026-06-14T00:00:00.000Z",
    executions: Array.from({ length: summary.executed }, (_, index) => ({
      ok: true,
      kind: "data_connection_writeback_proposal_execution" as const,
      generatedAt: "2026-06-14T00:00:00.000Z",
      proposal: {
        proposalId: `proposal-${index}`,
        approvalRequired: true,
        executionMode: "live_write" as const,
        status: index < summary.completed ? "execution_recorded" as const : "execution_failed" as const,
        title: `Update Codebeamer item ${index}`,
        target: "tracker:4322",
        dryRun: false,
        nextActions: [],
        createdAt: "2026-06-14T00:00:00.000Z",
        projectId: "demo-manufacturing-ops",
        sourceTypeId: "codebeamer-rest",
        objectRef: "tracker:4322",
        operationId: `operation-${index}`,
        action: "update" as const,
        records: [{ recordId: String(index), fields: { Name: `Item ${index}` } }],
        recordCount: 1,
        blockedCount: index < summary.completed ? 0 : 1,
        completedCount: index < summary.completed ? 1 : 0
      },
      connector: {
        ok: index < summary.completed,
        kind: "data_connection_connector_response" as const,
        generatedAt: "2026-06-14T00:00:00.000Z",
        connectorId: "platform.codebeamer",
        sourceTypeId: "codebeamer-rest",
        operation: "writeBackRecords" as const,
        diagnostics: [],
        action: "update" as const,
        dryRun: false,
        writes: [{
          recordId: String(index),
          objectRef: "tracker:4322",
          status: index < summary.completed ? "completed" as const : "blocked" as const,
          dryRun: false,
          detail: index < summary.completed ? "Completed." : "Blocked.",
          blockers: index < summary.completed ? [] : ["Blocked."]
        }]
      },
      operation: {
        operationId: `operation-${index}`,
        operationType: "writeback_records" as const,
        targetKind: "connector_object" as const,
        targetId: "tracker:4322",
        targetName: "tracker:4322",
        status: index < summary.completed ? "completed" as const : "blocked" as const,
        detail: index < summary.completed ? "Completed." : "Blocked.",
        diagnostics: [],
        icon: "edit-3",
        createdAt: "2026-06-14T00:00:00.000Z",
        finishedAt: "2026-06-14T00:00:00.000Z",
        projectId: "demo-manufacturing-ops",
        provenance: {
          provider: "data_connection_operation" as const,
          registryVersion: "test",
          configurationMode: "configured_overlay" as const,
          requestedBy: "test"
        }
      },
      summary: {
        requested: 1,
        completed: index < summary.completed ? 1 : 0,
        blocked: index < summary.completed ? 0 : 1,
        dryRun: false
      }
    })),
    skipped: [],
    summary: {
      requested: summary.executed,
      executed: summary.executed,
      completed: summary.completed,
      blocked: summary.blocked ?? 0,
      reconciled: 0,
      skipped: 0
    }
  };
}

function fixedClock(...isoValues: string[]) {
  let index = 0;
  return {
    now: () => new Date(isoValues[Math.min(index++, isoValues.length - 1)] ?? isoValues[0] ?? "2026-06-14T00:00:00.000Z")
  };
}
