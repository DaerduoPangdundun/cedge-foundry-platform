import assert from "node:assert/strict";
import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { GovernedExternalTaskService } from "../platform/governed-tasks/governed_external_task_service.js";
import { governedExternalTaskRequestDigest } from "../platform/governed-tasks/governed_external_task_service.js";
import type { PlatformControlPanelService } from "../core/runtime/platform_runtime_services.js";
import type { ControlPanelApprovalConsumeRequest } from "#shared/control-panel";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_GOVERNED_TASK_WORKER,
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../platform/identity/platform_auth.js";
import { handleGovernedTaskRoutes } from "./governed_tasks.js";

type JsonObject = Record<string, unknown>;

describe("governed task routes", () => {
  it("keeps PostgreSQL backup inventory behind platform administration", async () => {
    const tasks = taskService({});
    await withApi(tasks, authService(user("worker-user"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]), async (request) => {
      assert.equal((await request("/api/runtime/backups/postgres")).status, 403);
    });
    await withApi(tasks, authService(user("admin-user"), [PLATFORM_PERMISSION_PLATFORM_ADMIN]), async (request) => {
      const response = await request("/api/runtime/backups/postgres");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "platform_postgres_backup_inventory");
    });
  });

  it("keeps governed task alerts behind platform administration", async () => {
    const tasks = taskService({});
    await withApi(tasks, authService(user("worker-user"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]), async (request) => {
      assert.equal((await request("/api/runtime/governed-tasks/alerts?limit=20")).status, 403);
    });
    await withApi(tasks, authService(user("admin-user"), [PLATFORM_PERMISSION_PLATFORM_ADMIN]), async (request) => {
      const response = await request("/api/runtime/governed-tasks/alerts?limit=20");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "governed_external_task_alerts");
    });
  });

  it("keeps worker lifecycle audit history behind platform administration", async () => {
    const tasks = taskService({});
    await withApi(tasks, authService(user("worker-user"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]), async (request) => {
      assert.equal((await request("/api/runtime/governed-tasks/workers/lifecycle-events?limit=20")).status, 403);
    });
    await withApi(tasks, authService(user("admin-user"), [PLATFORM_PERMISSION_PLATFORM_ADMIN]), async (request) => {
      const response = await request("/api/runtime/governed-tasks/workers/lifecycle-events?limit=20");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "governed_external_task_worker_lifecycle_audit");
    });
  });

  it("keeps worker lifecycle changes behind platform administration", async () => {
    const lifecycleCalls: Array<{ workerId: string; desiredState: string; actor: string }> = [];
    const tasks = taskService({ lifecycleCalls });

    await withApi(tasks, authService(undefined), async (request) => {
      assert.equal((await request("/api/runtime/governed-tasks/workers/worker-one/lifecycle", {
        method: "POST",
        body: { desiredState: "draining", reason: "maintenance" }
      })).status, 401);
    });
    await withApi(tasks, authService(user("worker-user"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]), async (request) => {
      assert.equal((await request("/api/runtime/governed-tasks/workers/worker-one/lifecycle", {
        method: "POST",
        body: { desiredState: "draining", reason: "maintenance" }
      })).status, 403);
    });
    await withApi(tasks, authService(user("admin-user"), [PLATFORM_PERMISSION_PLATFORM_ADMIN]), async (request) => {
      const response = await request("/api/runtime/governed-tasks/workers/worker-one/lifecycle", {
        method: "POST",
        body: { desiredState: "draining", reason: "maintenance" }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
    });

    assert.deepEqual(lifecycleCalls, [{ workerId: "worker-one", desiredState: "draining", actor: "admin-user" }]);
  });

  it("binds claim authorization to the authenticated worker principal and active state", async () => {
    const authorizations: Array<{ workerId: string; principalId: string; requireActive?: boolean }> = [];
    await withApi(
      taskService({ authorizations }),
      authService(user("service-worker", "svcuser-one"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]),
      async (request) => {
        const response = await request("/api/runtime/governed-tasks/claim", {
          method: "POST",
          body: { workerId: "worker-one", supportedTaskIds: ["task-one"] }
        });
        assert.equal(response.status, 200, JSON.stringify(response.body));
      }
    );
    assert.deepEqual(authorizations, [{ workerId: "worker-one", principalId: "svcuser-one", requireActive: true }]);
  });

  it("exposes self status only through the worker permission and authenticated principal", async () => {
    const selfReads: Array<{ workerId: string; principalId: string }> = [];
    await withApi(
      taskService({ selfReads }),
      authService(user("service-worker", "svcuser-one"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]),
      async (request) => {
        const response = await request("/api/runtime/governed-tasks/workers/self?workerId=worker-one");
        assert.equal(response.status, 200, JSON.stringify(response.body));
      }
    );
    assert.deepEqual(selfReads, [{ workerId: "worker-one", principalId: "svcuser-one" }]);
  });

  it("keeps cancellation and retry controls behind platform administration", async () => {
    const runActions: Array<{ action: "cancel" | "retry"; runId: string; reason: string; actor: string }> = [];
    const tasks = taskService({ runActions });
    await withApi(tasks, authService(user("worker-user"), [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]), async (request) => {
      assert.equal((await request("/api/runtime/governed-tasks/run-one/cancel", {
        method: "POST",
        body: { reason: "stop" }
      })).status, 403);
      assert.equal((await request("/api/runtime/governed-tasks/run-one/retry", {
        method: "POST",
        body: { reason: "retry" }
      })).status, 403);
    });
    await withApi(tasks, authService(user("admin-user"), [PLATFORM_PERMISSION_PLATFORM_ADMIN]), async (request) => {
      assert.equal((await request("/api/runtime/governed-tasks/run-one/cancel", {
        method: "POST",
        body: { reason: "operator stop" }
      })).status, 200);
      assert.equal((await request("/api/runtime/governed-tasks/run-one/retry", {
        method: "POST",
        body: { reason: "operator retry" }
      })).status, 200);
    });
    assert.deepEqual(runActions, [
      { action: "cancel", runId: "run-one", reason: "operator stop", actor: "admin-user" },
      { action: "retry", runId: "run-one", reason: "operator retry", actor: "admin-user" }
    ]);
  });

  it("consumes an immutable approval binding before enqueueing with the stable principal id", async () => {
    const enqueueCalls: Array<{ actor: string; approvalConsumption?: string; requestDigest?: string }> = [];
    const consumeCalls: Array<{ consumer: string; idempotencyKey: string; actor?: string; expectedUpdatedAt?: string }> = [];
    const requestBody = {
      taskId: "task-one",
      idempotencyKey: "intent-one",
      approvalId: "approval-one",
      parameters: { expected: 2, desired: 3 }
    };
    const digest = governedExternalTaskRequestDigest(requestBody);
    const approval = {
      approvalId: "approval-one",
      kind: "control_panel_approval" as const,
      moduleId: "actions",
      title: "Capacity intent",
      status: "approved" as const,
      createdAt: "2026-07-23T00:00:00.000Z",
      updatedAt: "2026-07-23T00:01:00.000Z",
      requestedAt: "2026-07-23T00:00:00.000Z",
      requestedByPrincipalId: "requester-principal",
      reviewedAt: "2026-07-23T00:01:00.000Z",
      reviewedByPrincipalId: "reviewer-principal",
      payload: {
        kind: "governed_external_task_request",
        governedTaskId: requestBody.taskId,
        idempotencyKey: requestBody.idempotencyKey,
        requestDigest: digest
      }
    };
    let controlPanel: PlatformControlPanelService;
    controlPanel = {
      forTenant: () => controlPanel,
      getApproval: async () => approval,
      consumeApproval: async (_approvalId: string, request: ControlPanelApprovalConsumeRequest) => {
        consumeCalls.push(request);
        return {
          ok: true as const,
          kind: "control_panel_approval" as const,
          generatedAt: "2026-07-23T00:01:01.000Z",
          approval: {
            ...approval,
            consumption: {
              consumer: request.consumer,
              idempotencyKey: request.idempotencyKey,
              consumedAt: "2026-07-23T00:01:01.000Z",
              consumedBy: request.actor ?? "unknown"
            }
          }
        };
      }
    } as unknown as PlatformControlPanelService;
    await withApi(
      taskService({ enqueueCalls }),
      authService(user("requester", "requester-principal"), [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      async (request) => {
        const response = await request("/api/runtime/governed-tasks", { method: "POST", body: requestBody });
        assert.equal(response.status, 200, JSON.stringify(response.body));
      },
      controlPanel
    );
    assert.deepEqual(consumeCalls, [{
      consumer: "governed-external-task",
      idempotencyKey: digest,
      actor: "requester-principal",
      expectedUpdatedAt: approval.updatedAt,
      evidence: { governedTaskId: "task-one", requestDigest: digest }
    }]);
    assert.deepEqual(enqueueCalls, [{
      actor: "requester-principal",
      approvalConsumption: "governed-external-task",
      requestDigest: digest
    }]);
  });
});

function taskService(captures: {
  lifecycleCalls?: Array<{ workerId: string; desiredState: string; actor: string }>;
  authorizations?: Array<{ workerId: string; principalId: string; requireActive?: boolean }>;
  selfReads?: Array<{ workerId: string; principalId: string }>;
  runActions?: Array<{ action: "cancel" | "retry"; runId: string; reason: string; actor: string }>;
  enqueueCalls?: Array<{ actor: string; approvalConsumption?: string; requestDigest?: string }>;
}): GovernedExternalTaskService {
  return {
    list: async () => ({
      ok: true,
      kind: "governed_external_task_runs",
      generatedAt: new Date().toISOString(),
      runs: [],
      summary: { queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 },
      workers: [],
      workerSummary: { online: 0, offline: 0 },
      workerLifecycleSummary: { active: 0, draining: 0, disabled: 0 },
      fleetCapacity: { registeredWorkers: 0, onlineWorkers: 0, activeWorkers: 0, totalSlots: 0, usedSlots: 0, availableSlots: 0 },
      schedulingPolicies: []
    }),
    listAlerts: async () => ({
      ok: true,
      kind: "governed_external_task_alerts",
      generatedAt: new Date().toISOString(),
      thresholds: { workerHeartbeatStaleAfterMs: 120_000, queueAgeWarningMs: 900_000 },
      activeAlerts: [],
      summary: { warning: 0, critical: 0 },
      events: []
    }),
    postgresBackupInventory: async () => ({
      ok: true,
      kind: "platform_postgres_backup_inventory",
      generatedAt: new Date().toISOString(),
      policy: {
        directory: "backups/postgres",
        retainCount: 7,
        maxAgeDays: 30,
        requireVerificationBeforeDelete: true,
        requireEncryptedBackups: true,
        minimumVerifiedCopies: 1,
        targetRpoHours: 24,
        targetRtoMinutes: 15
      },
      summary: {
        total: 1,
        verified: 1,
        unverified: 0,
        encrypted: 1,
        plaintext: 0,
        retentionEligible: 0,
        totalBytes: 100,
        latestBackupAt: new Date().toISOString(),
        backupAgeHours: 0,
        backupFutureSkewHours: 0,
        rpoCompliant: true,
        latestRestoreVerifiedAt: new Date().toISOString(),
        latestRestoreDurationSeconds: 60,
        restoreEvidenceFutureSkewHours: 0,
        clockSkewCompliant: true,
        rtoCompliant: true,
        minimumVerifiedCopiesMet: true,
        encryptionCompliant: true,
        latestContinuityStatus: "verified",
        continuityCompliant: true,
        protectionReady: true
      },
      backups: []
    }),
    prepareEnqueue: (request) => ({
      requestDigest: governedExternalTaskRequestDigest(request),
      consumptionKey: governedExternalTaskRequestDigest(request)
    }),
    enqueue: async (request, context) => {
      captures.enqueueCalls?.push({
        actor: context.actor,
        approvalConsumption: context.approval.consumption?.consumer,
        requestDigest: context.approval.payload?.requestDigest as string | undefined
      });
      return {
        ok: true,
        kind: "governed_external_task_enqueue",
        generatedAt: new Date().toISOString(),
        created: true,
        run: { ...runResponse("run-enqueued", "queued").run, taskId: request.taskId, idempotencyKey: request.idempotencyKey }
      };
    },
    enqueueFromWriteProposal: async () => { throw new Error("not used"); },
    claim: async () => ({ ok: true, kind: "governed_external_task_claim", generatedAt: new Date().toISOString(), claimed: false, run: null }),
    heartbeat: async () => { throw new Error("not used"); },
    complete: async () => { throw new Error("not used"); },
    cancel: async (runId, request, actor) => {
      captures.runActions?.push({ action: "cancel", runId, reason: request.reason, actor });
      return runResponse(runId, "cancelled");
    },
    retry: async (runId, request, actor) => {
      captures.runActions?.push({ action: "retry", runId, reason: request.reason, actor });
      return runResponse(runId, "queued");
    },
    heartbeatWorker: async () => { throw new Error("not used"); },
    setWorkerLifecycle: async (workerId, request, actor) => {
      captures.lifecycleCalls?.push({ workerId, desiredState: request.desiredState, actor });
      return {
        ok: true,
        kind: "governed_external_task_worker_lifecycle",
        generatedAt: new Date().toISOString(),
        worker: workerRecord(workerId, request.desiredState)
      };
    },
    listWorkerLifecycleAudit: async () => ({
      ok: true,
      kind: "governed_external_task_worker_lifecycle_audit",
      generatedAt: "2026-07-16T00:00:00.000Z",
      events: []
    }),
    getWorker: async (workerId, principalId) => {
      captures.selfReads?.push({ workerId, principalId });
      return {
        ok: true,
        kind: "governed_external_task_worker",
        generatedAt: new Date().toISOString(),
        worker: workerRecord(workerId, "active")
      };
    },
    authorizeWorker: async (workerId, principalId, options) => {
      captures.authorizations?.push({ workerId, principalId, requireActive: options?.requireActive });
    }
  };
}

function runResponse(runId: string, status: "queued" | "cancelled") {
  const now = new Date().toISOString();
  return {
    ok: true as const,
    kind: "governed_external_task_run" as const,
    generatedAt: now,
    run: {
      kind: "governed_external_task_run" as const,
      runId,
      taskId: "task-one",
      idempotencyKey: "idempotency-one",
      approvalId: "approval-one",
      status,
      requestedBy: "requester",
      approvedBy: "reviewer",
      parameters: {},
      attempt: 0,
      maxAttempts: 1,
      createdAt: now,
      updatedAt: now,
      queuedAt: now
    }
  };
}

function workerRecord(workerId: string, desiredState: "active" | "draining" | "disabled") {
  const now = new Date().toISOString();
  return {
    kind: "governed_external_task_worker" as const,
    workerId,
    principalId: "svcuser-one",
    status: "online" as const,
    desiredState,
    supportedTaskIds: ["task-one"],
    startedAt: now,
    lastHeartbeatAt: now,
    offlineAfterMs: 60_000,
    capacity: 1,
    activeRunCount: 0,
    availableCapacity: 1
  };
}

function user(username: string, userId = username): PlatformAuthUser {
  const now = new Date().toISOString();
  return {
    userId,
    username,
    displayName: username,
    status: "active",
    organizationId: "org-governed-task-routes-test",
    defaultSpaceId: "space-governed-task-routes-test",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: now,
    updatedAt: now
  };
}

function authService(authUser: PlatformAuthUser | undefined, permissions: string[] = []): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(authUser),
      ...(authUser ? {
        user: authUser,
        principal: {
          id: authUser.userId,
          displayName: authUser.displayName,
          roles: authUser.roles,
          groups: authUser.groups,
          permissions,
          source: "verified_session" as const
        },
        session: {
          sessionId: `session-${authUser.userId}`,
          userId: authUser.userId,
          organizationId: authUser.organizationId,
          spaceId: authUser.defaultSpaceId,
          issuedAt: "2026-06-05T00:00:00.000Z",
          expiresAt: "2026-06-05T01:00:00.000Z",
          lastSeenAt: "2026-06-05T00:00:00.000Z",
          credentialSource: "cookie",
          authenticationMethods: ["password", "totp"],
          assurance: "multi_factor"
        }
      } : {}),
      auth: {
        ok: true,
        kind: "platform_auth_status",
        generatedAt: new Date().toISOString(),
        enabled: true,
        requireLogin: true,
        bootstrapRequired: false,
        users: { total: authUser ? 1 : 0, active: authUser ? 1 : 0, disabled: 0 },
        sessions: { active: authUser ? 1 : 0 },
        persistence: { backend: "postgres" },
        cookie: { name: "platform_session", secure: false, sameSite: "Lax", httpOnly: true, maxAgeSeconds: 3600 }
      }
    })
  } as unknown as PlatformAuthService;
}

async function withApi(
  tasks: GovernedExternalTaskService,
  auth: PlatformAuthService,
  run: (request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }>) => Promise<void>,
  controlPanel?: PlatformControlPanelService
) {
  const server = createServer((request, response) => {
    void handleGovernedTaskRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), { tasks, auth, controlPanel });
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run((path, options = {}) => requestJson(port, path, options));
  } finally {
    await close(server);
  }
}

function requestJson(port: number, path: string, options: { method?: string; body?: unknown } = {}) {
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  return new Promise<{ status: number; body: JsonObject }>((resolve, reject) => {
    const request = httpRequest({
      hostname: "127.0.0.1",
      port,
      path,
      method: options.method ?? "GET",
      agent: false,
      headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : undefined
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({ status: response.statusCode ?? 0, body: raw ? JSON.parse(raw) as JsonObject : {} });
      });
    });
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
