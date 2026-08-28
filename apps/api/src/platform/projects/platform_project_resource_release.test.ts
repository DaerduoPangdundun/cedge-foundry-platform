import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse
} from "#shared/control-panel";
import type { PlatformProjectResourceRecord, PlatformProjectResourceResponse } from "#shared/projects";
import type { PlatformProjectService } from "./platform_project_contract.js";
import {
  PlatformPersistenceAdvisoryLockOverloadError,
  PlatformPersistenceAdvisoryLockTimeoutError
} from "../../core/persistence/platform_persistence_advisory_lock.js";
import {
  PROJECT_RESOURCE_RELEASE_STATUS_READ_CONCURRENCY,
  PlatformProjectResourceReleaseError,
  executeProjectResourceReleaseRollback,
  listProjectResourceReleases,
  publishProjectResourceRelease,
  requestProjectResourceRelease,
  requestProjectResourceReleaseRollback,
  validateProjectResourceRelease
} from "./platform_project_resource_release.js";

const PROJECT_ID = "project-release-test";
const ACCESS = { actor: "release-owner", unrestricted: true } as const;

describe("project resource release governance", () => {
  it("fails validation when an external dependency is still draft", async () => {
    const fixture = releaseFixture([
      resource("app", "draft", { dependencyResourceIds: ["ontology"] }),
      resource("ontology", "draft")
    ]);

    const validation = await validateProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["app"] }, ACCESS);

    assert.equal(validation.valid, false);
    assert.deepEqual(validation.issues.map((issue) => issue.code), ["dependency_not_active"]);
    assert.equal(validation.issues[0]?.dependencyResourceId, "ontology");
  });

  it("persists a versioned release snapshot in the standard approval system", async () => {
    const fixture = releaseFixture([
      resource("ontology", "draft"),
      resource("app", "draft", { dependencies: [{ resourceId: "ontology" }] })
    ]);

    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, {
      resourceIds: ["ontology", "app"],
      title: "Governed release"
    }, ACCESS);

    assert.equal(release.status, "pending");
    assert.equal(release.snapshots.length, 2);
    assert.equal(fixture.approvalRecords.length, 1);
    assert.equal(fixture.approvalRecords[0]?.moduleId, "resource-management");
    assert.equal(fixture.approvalRecords[0]?.payload?.kind, "platform_project_resource_release");
    assert.deepEqual(
      (fixture.approvalRecords[0]?.payload?.snapshots as Array<{ resourceId: string }>).map((snapshot) => snapshot.resourceId),
      ["ontology", "app"]
    );
  });

  it("publishes only after approval and rejects resource drift before any write", async () => {
    const fixture = releaseFixture([resource("ontology", "draft"), resource("app", "draft")]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);

    await assert.rejects(
      () => publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS),
      (error: unknown) => error instanceof PlatformProjectResourceReleaseError && error.status === 409
    );

    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved", updatedAt: "2026-07-15T10:01:00.000Z" };
    fixture.resources.set("app", { ...fixture.resources.get("app")!, updatedAt: "2026-07-15T10:02:00.000Z" });
    await assert.rejects(
      () => publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS),
      (error: unknown) => {
        assert.ok(error instanceof PlatformProjectResourceReleaseError);
        assert.equal(error.status, 409);
        assert.deepEqual((error.details?.issues as Array<{ code: string }>).map((issue) => issue.code), ["resource_changed"]);
        return true;
      }
    );
    assert.equal(fixture.updateCount, 0);
    assert.equal(fixture.approvalRecords[0]?.consumption, undefined);
  });

  it("activates an approved bundle and makes a repeated publish idempotent", async () => {
    const fixture = releaseFixture([
      resource("ontology", "draft"),
      resource("app", "draft", { dependencyResourceIds: ["ontology"] })
    ]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved", updatedAt: "2026-07-15T10:01:00.000Z" };

    const published = await publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS);
    const repeated = await publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS);
    const listed = await listProjectResourceReleases(fixture, PROJECT_ID, ACCESS);

    assert.equal(published.status, "published");
    assert.equal(published.transaction?.mode, "atomic");
    assert.equal(published.transaction?.resourceCount, 2);
    assert.equal(published.transaction?.operationCount, 6);
    assert.match(published.transaction?.transactionId ?? "", /^release_tx_/);
    assert.deepEqual(published.resources?.map((item) => item.status), ["active", "active"]);
    assert.equal(fixture.updateCount, 2);
    assert.deepEqual(fixture.approvalRecords[0]?.consumption && {
      consumer: fixture.approvalRecords[0].consumption.consumer,
      idempotencyKey: fixture.approvalRecords[0].consumption.idempotencyKey
    }, {
      consumer: "project-resource-release.publish",
      idempotencyKey: `${PROJECT_ID}:${release.releaseId}`
    });
    assert.equal(repeated.status, "published");
    assert.equal(repeated.transaction?.transactionId, published.transaction?.transactionId);
    assert.equal(listed.releases[0]?.status, "published");
    assert.equal(listed.releases[0]?.executions?.length, 1);
    assert.equal(listed.releases[0]?.transaction?.transactionId, published.transaction?.transactionId);
    assert.deepEqual(listed.executionSummary, {
      total: 1,
      committed: 1,
      conflict: 0,
      failed: 0,
      requiresReview: 0,
      lastCompletedAt: "2026-07-15T10:30:00.000Z"
    });
    assert.equal(fixture.executionRecords.length, 1);
    assert.equal(fixture.updateCount, 2);
    assert.equal(fixture.resources.get("app")?.metadata?.platformRelease &&
      (fixture.resources.get("app")?.metadata?.platformRelease as { releaseId?: string }).releaseId, release.releaseId);
  });

  it("bounds approved release status reads without changing the published result", async () => {
    const resourceIds = Array.from(
      { length: PROJECT_RESOURCE_RELEASE_STATUS_READ_CONCURRENCY * 3 },
      (_, index) => `resource-${index}`
    );
    const fixture = releaseFixture(resourceIds.map((resourceId) => resource(resourceId, "draft")));
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS);

    const getResource = fixture.projects.getResource!.bind(fixture.projects);
    let active = 0;
    let peak = 0;
    let reads = 0;
    fixture.projects.getResource = async (projectId, resourceId, options) => {
      active += 1;
      reads += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      try {
        return await getResource(projectId, resourceId, options);
      } finally {
        active -= 1;
      }
    };

    const listed = await listProjectResourceReleases(fixture, PROJECT_ID, ACCESS);

    assert.equal(peak, PROJECT_RESOURCE_RELEASE_STATUS_READ_CONCURRENCY);
    assert.equal(reads, resourceIds.length);
    assert.equal(listed.releases[0]?.status, "published");
    assert.deepEqual(listed.releases[0]?.snapshots.map((snapshot) => snapshot.resourceId), resourceIds);
  });

  it("serializes concurrent publish requests and returns the original committed receipt", async () => {
    const fixture = releaseFixture([
      resource("ontology", "draft"),
      resource("app", "draft", { dependencyResourceIds: ["ontology"] })
    ]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };

    const [first, second] = await Promise.all([
      publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS),
      publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS)
    ]);

    assert.equal(first.status, "published");
    assert.equal(second.status, "published");
    assert.equal(second.transaction?.transactionId, first.transaction?.transactionId);
    assert.equal(fixture.updateCount, 2);
    assert.equal(fixture.executionRecords.length, 1);
  });

  it("returns a retryable platform error when release lock contention exceeds its budget", async () => {
    const fixture = releaseFixture([resource("ontology", "draft")]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    fixture.projects.withResourceReleaseLock = async () => {
      throw new PlatformPersistenceAdvisoryLockTimeoutError(3_000, 3_002);
    };

    await assert.rejects(
      () => publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS),
      (error: unknown) => {
        assert.ok(error instanceof PlatformProjectResourceReleaseError);
        assert.equal(error.status, 503);
        assert.equal(error.details?.retryable, true);
        assert.equal(error.details?.retryAfterMs, 1_000);
        assert.deepEqual(
          (error.details?.issues as Array<{ code: string }>).map((issue) => issue.code),
          ["execution_lock_timeout"]
        );
        return true;
      }
    );
    assert.equal(fixture.updateCount, 0);
    assert.equal(fixture.executionRecords.length, 0);
  });

  it("fails closed with a retryable platform error when the release queue is full", async () => {
    const fixture = releaseFixture([resource("ontology", "draft")]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    fixture.projects.withResourceReleaseLock = async () => {
      throw new PlatformPersistenceAdvisoryLockOverloadError(64, 64);
    };

    await assert.rejects(
      () => publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS),
      (error: unknown) => {
        assert.ok(error instanceof PlatformProjectResourceReleaseError);
        assert.equal(error.status, 503);
        assert.equal(error.details?.retryable, true);
        assert.equal(error.details?.queueCapacity, 64);
        assert.deepEqual(
          (error.details?.issues as Array<{ code: string }>).map((issue) => issue.code),
          ["execution_lock_overloaded"]
        );
        return true;
      }
    );
    assert.equal(fixture.updateCount, 0);
  });

  it("blocks rollback when an active resource outside the release depends on it", async () => {
    const fixture = releaseFixture([
      resource("ontology", "draft"),
      resource("consumer", "active", { dependencyResourceIds: ["ontology"] })
    ]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS);

    await assert.rejects(
      () => requestProjectResourceReleaseRollback(fixture, PROJECT_ID, release.releaseId, { reason: "bad release" }, ACCESS),
      (error: unknown) => {
        assert.ok(error instanceof PlatformProjectResourceReleaseError);
        assert.deepEqual((error.details?.issues as Array<{ code: string }>).map((issue) => issue.code), ["active_dependent"]);
        return true;
      }
    );
  });

  it("requires rollback approval, restores snapshot status, and remains idempotent", async () => {
    const fixture = releaseFixture([resource("ontology", "draft"), resource("app", "draft")]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS);

    const requested = await requestProjectResourceReleaseRollback(
      fixture,
      PROJECT_ID,
      release.releaseId,
      { reason: "restore governed bundle" },
      ACCESS
    );
    assert.equal(requested.rollback?.status, "pending");
    await assert.rejects(
      () => executeProjectResourceReleaseRollback(fixture, PROJECT_ID, release.releaseId, ACCESS),
      (error: unknown) => error instanceof PlatformProjectResourceReleaseError && error.status === 409
    );

    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    const rolledBack = await executeProjectResourceReleaseRollback(fixture, PROJECT_ID, release.releaseId, ACCESS);
    const repeated = await executeProjectResourceReleaseRollback(fixture, PROJECT_ID, release.releaseId, ACCESS);
    const listed = await listProjectResourceReleases(fixture, PROJECT_ID, ACCESS);

    assert.equal(rolledBack.status, "rolled_back");
    assert.equal(rolledBack.transaction?.mode, "atomic");
    assert.deepEqual(rolledBack.resources?.map((item) => item.status), ["draft", "draft"]);
    assert.equal(repeated.status, "rolled_back");
    assert.equal(repeated.transaction?.transactionId, rolledBack.transaction?.transactionId);
    assert.equal(fixture.updateCount, 4);
    assert.equal(listed.releases[0]?.status, "rolled_back");
    assert.equal(listed.releases[0]?.rollback?.status, "rolled_back");
    assert.deepEqual(listed.releases[0]?.executions?.map((execution) => execution.action), ["rollback", "publish"]);
    assert.equal(fixture.executionRecords.length, 2);
    assert.equal((fixture.resources.get("app")?.metadata?.platformReleaseHistory as unknown[])?.length, 1);
    assert.equal(fixture.approvalRecords[0]?.consumption?.consumer, "project-resource-release.rollback");
  });

  it("rejects post-approval rollback drift before restoring any resource", async () => {
    const fixture = releaseFixture([resource("ontology", "draft"), resource("app", "draft")]);
    const release = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await publishProjectResourceRelease(fixture, PROJECT_ID, release.releaseId, ACCESS);
    await requestProjectResourceReleaseRollback(fixture, PROJECT_ID, release.releaseId, {}, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    fixture.resources.set("app", { ...fixture.resources.get("app")!, updatedAt: "2026-07-15T10:20:00.000Z" });

    await assert.rejects(
      () => executeProjectResourceReleaseRollback(fixture, PROJECT_ID, release.releaseId, ACCESS),
      (error: unknown) => {
        assert.ok(error instanceof PlatformProjectResourceReleaseError);
        assert.deepEqual((error.details?.issues as Array<{ code: string }>).map((issue) => issue.code), ["resource_changed"]);
        return true;
      }
    );
    assert.equal(fixture.updateCount, 2);
    assert.deepEqual(Array.from(fixture.resources.values()).map((item) => item.status), ["active", "active"]);
    assert.equal(fixture.executionRecords[0]?.outcome, "conflict");
    assert.deepEqual(fixture.executionRecords[0]?.issues?.map((issue) => issue.code), ["resource_changed"]);
  });

  it("keeps older releases rolled back after the same resources complete a later release cycle", async () => {
    const fixture = releaseFixture([resource("ontology", "draft"), resource("app", "draft")]);
    const first = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await publishProjectResourceRelease(fixture, PROJECT_ID, first.releaseId, ACCESS);
    await requestProjectResourceReleaseRollback(fixture, PROJECT_ID, first.releaseId, {}, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await executeProjectResourceReleaseRollback(fixture, PROJECT_ID, first.releaseId, ACCESS);

    const second = await requestProjectResourceRelease(fixture, PROJECT_ID, { resourceIds: ["ontology", "app"] }, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await publishProjectResourceRelease(fixture, PROJECT_ID, second.releaseId, ACCESS);
    await requestProjectResourceReleaseRollback(fixture, PROJECT_ID, second.releaseId, {}, ACCESS);
    fixture.approvalRecords[0] = { ...fixture.approvalRecords[0], status: "approved" };
    await executeProjectResourceReleaseRollback(fixture, PROJECT_ID, second.releaseId, ACCESS);

    const listed = await listProjectResourceReleases(fixture, PROJECT_ID, ACCESS);
    assert.equal(listed.releases.length, 2);
    assert.ok(listed.releases.every((release) => release.status === "rolled_back"));
    assert.equal(listed.releases.find((release) => release.releaseId === first.releaseId)?.rollback?.status, "rolled_back");
    assert.equal(fixture.executionRecords.length, 4);
  });
});

function releaseFixture(initialResources: PlatformProjectResourceRecord[]) {
  const resources = new Map(initialResources.map((item) => [item.resourceId, item]));
  const approvalRecords: ControlPanelApprovalRecord[] = [];
  const executionRecords: import("#shared/projects").PlatformProjectResourceReleaseExecutionRecord[] = [];
  let releaseLock = Promise.resolve();
  const fixture = {
    resources,
    approvalRecords,
    executionRecords,
    updateCount: 0,
    projects: {
      listResources: async (): Promise<import("#shared/projects").PlatformProjectResourceListResponse> => ({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-15T10:00:00.000Z",
        total: resources.size,
        items: Array.from(resources.values()),
        page: { limit: 100, nextCursor: null }}),
      getResource: async (_projectId: string, resourceId: string): Promise<PlatformProjectResourceResponse> => {
        const found = resources.get(resourceId);
        if (!found) throw Object.assign(new Error("resource not found"), { status: 404 });
        return resourceResponse(found);
      },
      updateResource: async (_projectId: string, resourceId: string, request: { status?: string; metadata?: unknown; actor?: string }): Promise<PlatformProjectResourceResponse> => {
        const found = resources.get(resourceId);
        if (!found) throw Object.assign(new Error("resource not found"), { status: 404 });
        fixture.updateCount += 1;
        const updated: PlatformProjectResourceRecord = {
          ...found,
          status: request.status === "active" || request.status === "draft" || request.status === "archived"
            ? request.status
            : found.status,
          metadata: request.metadata as Record<string, unknown> | undefined,
          updatedAt: `2026-07-15T10:0${fixture.updateCount + 2}:00.000Z`,
          updatedBy: request.actor ?? found.updatedBy
        };
        resources.set(resourceId, updated);
        return resourceResponse(updated);
      },
      updateResourcesAtomically: async (
        _projectId: string,
        updates: Array<{ resourceId: string; request: { status?: string; metadata?: unknown } }>,
        options: import("./platform_project_contract.js").PlatformProjectResourceAtomicUpdateOptions = {}
      ) => {
        const staged = updates.map((update, index) => {
          const found = resources.get(update.resourceId);
          if (!found) throw Object.assign(new Error("resource not found"), { status: 404 });
          return {
            ...found,
            status: update.request.status === "active" || update.request.status === "draft" || update.request.status === "archived"
              ? update.request.status
              : found.status,
            metadata: update.request.metadata as Record<string, unknown> | undefined,
            updatedAt: `2026-07-15T10:${String(fixture.updateCount + index + 3).padStart(2, "0")}:00.000Z`,
            updatedBy: options.actor ?? found.updatedBy
          } satisfies PlatformProjectResourceRecord;
        });
        staged.forEach((resource) => resources.set(resource.resourceId, resource));
        for (const operation of options.additionalOperations ?? []) {
          if (operation.kind !== "control-panel-approval.upsert") continue;
          const index = approvalRecords.findIndex((approval) => approval.approvalId === operation.approval.approvalId);
          if (index >= 0) approvalRecords[index] = operation.approval;
        }
        fixture.updateCount += staged.length;
        const committedAt = "2026-07-15T10:30:00.000Z";
        const transaction = options.execution ? {
          ...options.execution,
          projectId: PROJECT_ID,
          outcome: "committed" as const,
          mode: "atomic" as const,
          actor: options.actor ?? "platform",
          resourceIds: updates.map((update) => update.resourceId),
          resourceCount: staged.length,
          operationCount: staged.length * 2 + 1 + (options.additionalOperations?.length ?? 0),
          completedAt: committedAt,
          committedAt
        } : undefined;
        if (transaction) executionRecords.unshift(transaction);
        return {
          resources: staged,
          operationCount: staged.length * 2 + (transaction ? 1 : 0) + (options.additionalOperations?.length ?? 0),
          committedAt,
          ...(transaction ? { transaction } : {})
        };
      },
      listResourceReleaseExecutions: async (_projectId: string, releaseId: string) =>
        executionRecords.filter((execution) => execution.releaseId === releaseId),
      appendResourceReleaseExecution: async (
        _projectId: string,
        execution: import("#shared/projects").PlatformProjectResourceReleaseExecutionRecord
      ) => {
        executionRecords.unshift(execution);
      },
      withResourceReleaseLock: async <T>(_projectId: string, _releaseId: string, task: () => Promise<T>) => {
        const previous = releaseLock;
        let release!: () => void;
        releaseLock = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await task();
        } finally {
          release();
        }
      }
    } as unknown as PlatformProjectService,
    approvals: {
      approvals: async (): Promise<ControlPanelApprovalsResponse> => ({
        ok: true,
        kind: "control_panel_approvals",
        generatedAt: "2026-07-15T10:00:00.000Z",
        items: approvalRecords,
        summary: {
          total: approvalRecords.length,
          byStatus: {
            pending: approvalRecords.filter((item) => item.status === "pending").length,
            approved: approvalRecords.filter((item) => item.status === "approved").length,
            rejected: approvalRecords.filter((item) => item.status === "rejected").length
          }
        },
        page: { limit: 100, nextCursor: null }
      }),
      createApproval: async (request: {
        moduleId: string;
        title: string;
        requestedBy?: string;
        summary?: string;
        notes?: string[];
        payload?: Record<string, unknown>;
      }): Promise<ControlPanelApprovalResponse> => {
        const approval: ControlPanelApprovalRecord = {
          approvalId: `approval_${approvalRecords.length + 1}`,
          kind: "control_panel_approval",
          moduleId: request.moduleId,
          title: request.title,
          status: "pending",
          createdAt: "2026-07-15T10:00:00.000Z",
          updatedAt: "2026-07-15T10:00:00.000Z",
          requestedAt: "2026-07-15T10:00:00.000Z",
          requestedBy: request.requestedBy,
          summary: request.summary,
          notes: request.notes,
          payload: request.payload
        };
        approvalRecords.unshift(approval);
        return {
          ok: true,
          kind: "control_panel_approval",
          generatedAt: "2026-07-15T10:00:00.000Z",
          approval
        };
      },
      planApprovalConsumption: async (approvalId: string, request: import("#shared/control-panel").ControlPanelApprovalConsumeRequest) => {
        const approval = approvalRecords.find((item) => item.approvalId === approvalId);
        if (!approval) throw new Error("approval not found");
        if (approval.consumption) {
          if (approval.consumption.consumer === request.consumer && approval.consumption.idempotencyKey === request.idempotencyKey) {
            return { approval, operations: [] };
          }
          throw new Error("approval already consumed");
        }
        const consumed: ControlPanelApprovalRecord = {
          ...approval,
          updatedAt: "2026-07-15T10:01:30.000Z",
          consumption: {
            consumer: request.consumer,
            idempotencyKey: request.idempotencyKey,
            consumedAt: "2026-07-15T10:01:30.000Z",
            consumedBy: request.actor ?? "platform",
            evidence: request.evidence
          }
        };
        return {
          approval: consumed,
          operations: [{
            kind: "control-panel-approval.upsert" as const,
            namespace: "control-panel",
            approval: consumed,
            expected: { updatedAt: approval.updatedAt, status: "approved" as const }
          }]
        };
      }
    }
  };
  return fixture;
}

function resource(resourceId: string, status: PlatformProjectResourceRecord["status"], metadata: Record<string, unknown> = {}): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId: PROJECT_ID,
    name: resourceId,
    kind: "workspace",
    resourceType: resourceId === "app" ? "runtime-workshop" : "ontology-object",
    status,
    icon: "document",
    createdAt: "2026-07-15T09:00:00.000Z",
    createdBy: "release-owner",
    updatedAt: `2026-07-15T09:0${resourceId.length}:00.000Z`,
    updatedBy: "release-owner",
    tags: [],
    metadata
  };
}

function resourceResponse(resource: PlatformProjectResourceRecord): PlatformProjectResourceResponse {
  return {
    ok: true,
    kind: "platform_project_resource",
    generatedAt: "2026-07-15T10:00:00.000Z",
    resource
  };
}
