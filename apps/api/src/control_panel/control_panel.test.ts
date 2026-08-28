import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ControlPanelApprovalRecord,
  ControlPanelDataConnectionRetentionRequest,
  ControlPanelDataConnectionRetentionRequestsResponse,
  ControlPanelMapSettings
} from "#shared/control-panel";
import type { RuntimePluginsResponse } from "#shared/runtime";
import type {
  PlatformAipControlService,
  PlatformControlPanelIdentityAccessProvider,
  PlatformSystemService
} from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformAuthServiceAccount, PlatformAuthUser } from "#shared/identity";
import {
  createControlPanelService as createControlPanelServiceImpl,
  defaultControlPanelMapSettings,
  type ControlPanelServiceOptions
} from "./control_panel.js";

const TEST_TENANT = {
  organizationId: "org-control-panel-test",
  spaceId: "space-control-panel-test"
};

const createControlPanelService = (options: ControlPanelServiceOptions) =>
  createControlPanelServiceImpl(options).forTenant(TEST_TENANT);

describe("control panel service", () => {
  it("keeps tenant-neutral discovery available but rejects unbound tenant operations", async () => {
    const persistence = createMapControlTestPersistence();
    const service = createControlPanelServiceImpl({ persistence });

    assert.equal((await service.modules()).ok, true);
    await assert.rejects(
      () => service.approvals(),
      /requires a tenant-bound service/
    );
    assert.throws(
      () => service.forTenant({ organizationId: "org-only" }),
      /requires explicit organizationId and spaceId/
    );
  });

  it("registers implemented Control Panel pages as ready modules", async () => {
    const service = createControlPanelService({ aipControl: {} as PlatformAipControlService });
    const response = await service.modules();
    const modules = new Map(response.modules.map((module) => [module.moduleId, module]));

    for (const moduleId of [
      "aip-settings",
      "authentication",
      "session-management",
      "organization-permissions",
      "service-accounts",
      "audit-log",
      "user-activity-metrics",
      "contact-information",
      "email-settings",
      "foundry-suite",
      "platform-experience",
      "map",
      "content-security-policy",
      "network-egress",
      "approvals",
      "data-connection-retention",
      "governance",
      "actions",
      "toolboxes",
      "code-workbook",
      "resource-management",
      "object-databases",
      "data-connection",
      "aip-logic",
      "modeling-objective"
    ]) {
      assert.equal(modules.get(moduleId)?.status, "ready", `${moduleId} should be a ready Control Panel module`);
    }

    assert.equal(modules.get("runtime-capabilities")?.status, "preview");
    assert.equal(modules.get("persistence")?.status, "preview");
    assert.equal(modules.get("plugin-registry")?.status, "preview");
    assert.equal(modules.get("authentication")?.managePermission, "auth.identity-sources.manage");
    assert.equal(modules.get("session-management")?.managePermission, "auth.sessions.manage");
    assert.equal(modules.get("organization-permissions")?.managePermission, "auth.users.manage");
    assert.equal(modules.get("service-accounts")?.managePermission, "auth.service-accounts.manage");
    assert.equal(modules.get("audit-log")?.readPermission, "auth.audit.read");
    assert.equal(modules.get("data-connection-retention")?.managePermission, "platform.admin");
    assert.equal(modules.get("data-connection-retention")?.status, "ready");
  });

  it("returns native page metadata for implemented non-AIP modules", async () => {
    const service = createControlPanelService({});
    const response = await service.readSettings("authentication");

    assert.equal(response.module.moduleId, "authentication");
    assert.deepEqual(response.settings, {
      status: "ready",
      surface: "native_control_panel_page",
      message: "This module is implemented as a native Control Panel page. Open the registered module from the Control Panel UI to manage it."
    });
  });

  it("persists validated Map settings inside the bound tenant", async () => {
    const persistence = createMapControlTestPersistence();
    const tenantA = createControlPanelServiceImpl({ persistence }).forTenant(TEST_TENANT);
    const tenantB = createControlPanelServiceImpl({ persistence }).forTenant({
      organizationId: "org-control-panel-other",
      spaceId: "space-control-panel-other"
    });
    const defaults = defaultControlPanelMapSettings();

    assert.equal(defaults.dataLoading.objectTileAutoThreshold, 1_500);
    assert.deepEqual((await tenantA.readSettings("map")).settings, defaults);
    const response = await tenantA.writeSettings("map", {
      actor: "admin",
      settings: {
        ...defaults,
        defaultViewport: { longitude: 103.8, latitude: 1.3, zoom: 9 },
        dataLoading: {
          ...defaults.dataLoading,
          minimumPollingIntervalSeconds: 10,
          defaultPollingIntervalSeconds: 30,
          maximumTimeSeriesPointCount: 2_000,
          defaultTimeSeriesPointCount: 500
        }
      }
    });

    const saved = response.settings as typeof defaults;
    assert.deepEqual(saved.defaultViewport, { longitude: 103.8, latitude: 1.3, zoom: 9 });
    assert.equal(saved.updatedBy, "admin");
    assert.deepEqual((await tenantA.readSettings("map")).settings, saved);
    assert.deepEqual((await tenantB.readSettings("map")).settings, defaults);
  });

  it("rejects unsafe Map setting relationships and unavailable persistence", async () => {
    const defaults = defaultControlPanelMapSettings();
    const service = createControlPanelService({ persistence: createMapControlTestPersistence() });
    await assert.rejects(
      () => service.writeSettings("map", {
        settings: {
          ...defaults,
          dataLoading: {
            ...defaults.dataLoading,
            minimumPollingIntervalSeconds: 60,
            defaultPollingIntervalSeconds: 20
          }
        }
      }),
      /defaultPollingIntervalSeconds must be between 60/
    );
    await assert.rejects(
      () => createControlPanelService({}).readSettings("map"),
      /persistence is required/
    );
  });

  it("promotes runtime and persistence modules when backing services are attached", async () => {
    const system = {
      health: () => ({ ok: true, kind: "health", generatedAt: "2026-06-10T00:00:00.000Z" }),
      summary: async () => ({
        ok: true,
        kind: "platform_system_summary",
        generatedAt: "2026-06-10T00:00:00.000Z",
        runtimeId: "test-runtime"
      })
    } as unknown as PlatformSystemService;
    const persistence = {
      status: () => ({ enabled: true, backend: "postgres" }),
      ping: async () => ({ ok: true, kind: "platform_persistence_health", generatedAt: "2026-06-10T00:00:00.000Z" }),
      summary: async () => ({
        ok: true,
        kind: "platform_persistence_summary",
        generatedAt: "2026-06-10T00:00:00.000Z",
        namespaceCount: 1
      })
    } as unknown as PlatformPersistenceService;
    const service = createControlPanelService({ persistence, system });
    const modules = new Map((await service.modules()).modules.map((module) => [module.moduleId, module]));

    assert.equal(modules.get("runtime-capabilities")?.status, "ready");
    assert.equal(modules.get("persistence")?.status, "ready");

    const runtimeSettings = await service.readSettings("runtime-capabilities");
    const runtimePayload = runtimeSettings.settings as { surface?: string; summary?: { runtimeId?: string } };
    assert.equal(runtimePayload.surface, "runtime_summary");
    assert.equal(runtimePayload.summary?.runtimeId, "test-runtime");

    const persistenceSettings = await service.readSettings("persistence");
    const persistencePayload = persistenceSettings.settings as { surface?: string; summary?: { namespaceCount?: number } };
    assert.equal(persistencePayload.surface, "persistence_summary");
    assert.equal(persistencePayload.summary?.namespaceCount, 1);
  });

  it("promotes plugin registry when a runtime plugin summary provider is attached", async () => {
    const pluginSummary: RuntimePluginsResponse = {
      ok: true,
      runtimeId: "test-runtime",
      registry: {
        ok: true,
        kind: "platform_plugin_registry",
        version: "test",
        source: "test",
        loadedAt: "2026-06-10T00:00:00.000Z",
        configuredPluginIds: ["source-plugin"],
        enabledPluginIds: ["source-plugin"],
        loadedPluginIds: ["source-plugin"],
        registeredRuntimePresetIds: ["test-runtime"],
        diagnostics: []
      },
      activePluginIds: ["source-plugin"],
      plugins: [],
      pluginStates: [{
        id: "source-plugin",
        active: true,
        capabilityIds: ["source.capability"],
        routeIds: ["source.route"],
        reason: "test"
      }]
    };
    const service = createControlPanelService({ pluginRegistry: () => pluginSummary });
    const modules = new Map((await service.modules()).modules.map((module) => [module.moduleId, module]));

    assert.equal(modules.get("plugin-registry")?.status, "ready");

    const settings = await service.readSettings("plugin-registry");
    const payload = settings.settings as { surface?: string; summary?: RuntimePluginsResponse };
    assert.equal(payload.surface, "plugin_registry_summary");
    assert.equal(payload.summary?.runtimeId, "test-runtime");
    assert.deepEqual(payload.summary?.activePluginIds, ["source-plugin"]);
  });

  it("returns permission-aligned summaries for authentication, sessions, permissions, service accounts, and audit log", async () => {
    const actor = authUser();
    const serviceAccount = authServiceAccount({
      apiKeys: [
        {
          apiKeyId: "key_active",
          serviceAccountId: "svc_ci",
          name: "CI token",
          tokenPrefix: "fpa_ci",
          status: "active",
          createdAt: "2026-06-10T00:00:00.000Z",
          updatedAt: "2026-06-10T00:00:00.000Z"
        },
        {
          apiKeyId: "key_revoked",
          serviceAccountId: "svc_ci",
          name: "Old token",
          tokenPrefix: "fpa_old",
          status: "revoked",
          createdAt: "2026-06-09T00:00:00.000Z",
          updatedAt: "2026-06-10T00:00:00.000Z",
          revokedAt: "2026-06-10T00:00:00.000Z"
        }
      ]
    });
    const identityAccess = identityAccessProvider(actor, serviceAccount);
    const service = createControlPanelService({ identityAccess });

    const authentication = await service.readSettings("authentication", { actor });
    const authenticationPayload = authentication.settings as {
      surface?: string;
      identitySources?: { items?: unknown[] };
    };
    assert.equal(authenticationPayload.surface, "authentication_summary");
    assert.equal(authenticationPayload.identitySources?.items?.length, 1);

    const sessionManagement = await service.readSettings("session-management", { actor });
    const sessionPayload = sessionManagement.settings as {
      surface?: string;
      sessions?: { items?: unknown[] };
    };
    assert.equal(sessionPayload.surface, "session_management_summary");
    assert.equal(sessionPayload.sessions?.items?.length, 1);

    const permissions = await service.readSettings("organization-permissions", { actor });
    const permissionsPayload = permissions.settings as {
      surface?: string;
      authorizationModel?: { permissions?: unknown[] };
      users?: { items?: unknown[] };
      groups?: { items?: unknown[] };
    };
    assert.equal(permissionsPayload.surface, "organization_permissions_summary");
    assert.equal(permissionsPayload.authorizationModel?.permissions?.length, 1);
    assert.equal(permissionsPayload.users?.items?.length, 1);
    assert.equal(permissionsPayload.groups?.items?.length, 1);

    const serviceAccounts = await service.readSettings("service-accounts", { actor });
    const serviceAccountsPayload = serviceAccounts.settings as {
      surface?: string;
      serviceAccounts?: { items?: unknown[] };
      apiKeys?: { total?: number; active?: number; revoked?: number; expired?: number };
    };
    assert.equal(serviceAccountsPayload.surface, "service_accounts_summary");
    assert.equal(serviceAccountsPayload.serviceAccounts?.items?.length, 1);
    assert.deepEqual(serviceAccountsPayload.apiKeys, {
      total: 2,
      active: 1,
      revoked: 1,
      expired: 0
    });

    const auditLog = await service.readSettings("audit-log", { actor });
    const auditLogPayload = auditLog.settings as {
      surface?: string;
      authEvents?: { items?: unknown[] };
      summary?: { totalEvents?: number; authEvents?: number; serviceAccountEvents?: number; sessionEvents?: number };
    };
    assert.equal(auditLogPayload.surface, "audit_log_summary");
    assert.equal(auditLogPayload.authEvents?.items?.length, 2);
    assert.equal("approvals" in auditLogPayload, false);
    assert.deepEqual(auditLogPayload.summary, {
      totalEvents: 2,
      authEvents: 2,
      serviceAccountEvents: 1,
      userEvents: 0,
      groupEvents: 0,
      sessionEvents: 1
    });
  });

  it("persists Control Panel approval requests and decisions", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({ persistence });

    const created = await service.createApproval({
      moduleId: "authentication",
      title: "Review SSO login policy",
      requestedBy: "admin",
      summary: "Enable corporate SSO for the enrollment.",
      notes: ["change-ticket CP-42"],
      payload: { loginEnabled: true }
    });

    assert.equal(created.approval.status, "pending");
    assert.equal(created.approval.moduleId, "authentication");
    assert.equal(created.approval.requestedBy, "admin");

    const inbox = await service.approvals();
    assert.equal(inbox.items.length, 1);
    assert.equal(inbox.items[0]?.approvalId, created.approval.approvalId);

    const approved = await service.decideApproval(created.approval.approvalId, "approved", {
      actor: "reviewer",
      expectedStatus: "pending",
      expectedUpdatedAt: created.approval.updatedAt,
      notes: ["approved for pilot"]
    });

    assert.equal(approved.approval.status, "approved");
    assert.equal(approved.approval.reviewedBy, "reviewer");
    assert.deepEqual(approved.approval.notes, ["change-ticket CP-42", "approved for pilot"]);

    const reviewedInbox = await service.approvals();
    assert.equal(reviewedInbox.items[0]?.status, "approved");
    assert.equal(persistence.events.length, 2);
    assert.equal(persistence.events[0]?.eventType, "control_panel.approval.requested");
    assert.equal(persistence.events[1]?.eventType, "control_panel.approval.approved");

    await assert.rejects(
      () => service.decideApproval(created.approval.approvalId, "rejected", { actor: "reviewer" }),
      /already approved/
    );
  });

  it("isolates Control Panel approval lifecycles by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createControlPanelService({ persistence });
    const tenantA = service.forTenant({
      organizationId: "org_control_a",
      spaceId: "space_control_a"
    });
    const tenantB = service.forTenant({
      organizationId: "org_control_b",
      spaceId: "space_control_b"
    });

    const createdA = await tenantA.createApproval({
      moduleId: "authentication",
      title: "Tenant A authentication review",
      requestedBy: "tenant-a-admin"
    });
    const createdB = await tenantB.createApproval({
      moduleId: "authentication",
      title: "Tenant B authentication review",
      requestedBy: "tenant-b-admin"
    });

    assert.deepEqual(
      (await tenantA.approvals()).items.map((approval) => approval.approvalId),
      [createdA.approval.approvalId]
    );
    assert.deepEqual(
      (await tenantB.approvals()).items.map((approval) => approval.approvalId),
      [createdB.approval.approvalId]
    );
    await assert.rejects(
      () => tenantB.getApproval!(createdA.approval.approvalId),
      /Unknown Control Panel approval/
    );

    await tenantA.decideApproval(createdA.approval.approvalId, "approved", {
      actor: "tenant-a-reviewer",
      expectedStatus: "pending",
      expectedUpdatedAt: createdA.approval.updatedAt
    });

    assert.equal((await tenantA.getApproval!(createdA.approval.approvalId)).status, "approved");
    assert.equal((await tenantB.getApproval!(createdB.approval.approvalId)).status, "pending");
  });

  it("prevents a requester from approving their own Control Panel request", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({ persistence });
    const created = await service.createApproval({
      moduleId: "authentication",
      title: "Review authentication policy",
      requestedBy: "Admin"
    });

    await assert.rejects(
      () => service.decideApproval(created.approval.approvalId, "approved", {
        actor: "admin",
        expectedStatus: "pending",
        expectedUpdatedAt: created.approval.updatedAt
      }),
      /requester cannot approve their own request/
    );

    const inbox = await service.approvals({ status: "pending" });
    assert.equal(inbox.items[0]?.status, "pending");
    assert.equal(persistence.events.length, 1);

    const rejected = await service.decideApproval(created.approval.approvalId, "rejected", {
      actor: "admin",
      expectedStatus: "pending",
      expectedUpdatedAt: created.approval.updatedAt,
      notes: ["withdrawn by requester"]
    });
    assert.equal(rejected.approval.status, "rejected");
  });

  it("prevents self approval when username and principal id are aliases of the same user", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({ persistence });
    const created = await service.createApproval({
      moduleId: "pipeline-event-replay",
      title: "Review source",
      requestedBy: "user_admin",
      requestedByPrincipalId: "user_admin"
    });

    await assert.rejects(
      () => service.decideApproval(created.approval.approvalId, "approved", {
        actor: "admin",
        actorPrincipalId: "user_admin",
        actorAliases: ["user_admin", "admin", "Platform Admin"],
        expectedStatus: "pending",
        expectedUpdatedAt: created.approval.updatedAt
      }),
      /requester cannot approve their own request/
    );
    assert.equal((await service.getApproval!(created.approval.approvalId)).status, "pending");
  });

  it("allows and audits platform administrator self approval as an explicit exception", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({ persistence });
    const created = await service.createApproval({
      moduleId: "pipeline-event-replay",
      title: "Review source",
      requestedBy: "user_admin",
      requestedByPrincipalId: "user_admin"
    });

    const approved = await service.decideApproval(created.approval.approvalId, "approved", {
      actor: "admin",
      actorPrincipalId: "user_admin",
      actorAliases: ["user_admin", "admin", "Platform Admin"],
      actorIsPlatformAdmin: true,
      allowSelfApproval: true,
      selfApprovalReason: "Platform administrator break-glass self approval",
      expectedStatus: "pending",
      expectedUpdatedAt: created.approval.updatedAt
    });

    assert.equal(approved.approval.status, "approved");
    assert.deepEqual(approved.approval.reviewException, {
      kind: "platform_admin_self_approval",
      actorPrincipalId: "user_admin",
      reason: "Platform administrator break-glass self approval"
    });
  });

  it("consumes an approved request exactly once while allowing an identical retry", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({ persistence });
    const created = await service.createApproval({
      moduleId: "pipeline-event-replay",
      title: "Onboard source",
      requestedBy: "builder"
    });
    const approved = await service.decideApproval(created.approval.approvalId, "approved", {
      actor: "reviewer",
      expectedStatus: "pending",
      expectedUpdatedAt: created.approval.updatedAt
    });

    const plan = await service.planApprovalConsumption!(created.approval.approvalId, {
      consumer: "pipeline-event-replay",
      idempotencyKey: "target-one",
      actor: "builder",
      expectedUpdatedAt: approved.approval.updatedAt,
      evidence: { contractDigest: "digest-one" }
    });
    assert.equal(plan.operations.length, 2);
    assert.equal((await service.getApproval!(created.approval.approvalId)).consumption, undefined);
    await persistence.writeBatch(plan.operations);
    const consumed = { approval: await service.getApproval!(created.approval.approvalId) };
    assert.deepEqual(consumed.approval.consumption, {
      consumer: "pipeline-event-replay",
      idempotencyKey: "target-one",
      consumedAt: consumed.approval.updatedAt,
      consumedBy: "builder",
      evidence: { contractDigest: "digest-one" }
    });

    const retried = await service.consumeApproval!(created.approval.approvalId, {
      consumer: "pipeline-event-replay",
      idempotencyKey: "target-one",
      actor: "builder"
    });
    assert.equal(retried.approval.updatedAt, consumed.approval.updatedAt);
    await assert.rejects(() => service.consumeApproval!(created.approval.approvalId, {
      consumer: "pipeline-event-replay",
      idempotencyKey: "target-two",
      actor: "builder"
    }), /already consumed/);
    assert.equal(persistence.events.at(-1)?.eventType, "control_panel.approval.consumed");
  });

  it("summarizes consumed replay sources and licence alerts in module settings", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({
      persistence,
      pipelineEventReplayGovernanceScheduler: async () => ({
        scheduler: {
          started: true,
          running: false,
          intervalMs: 60_000,
          ticks: 2,
          completedTicks: 2,
          skippedTicks: 0,
          failedTicks: 0,
          lastFinishedAt: "2026-07-21T12:00:00.000Z"
        },
        recentRuns: [],
        recentAlerts: []
      })
    });
    const created = await service.createApproval({
      moduleId: "pipeline-event-replay",
      title: "Onboard expired source",
      requestedBy: "builder",
      payload: {
        producer: "pipeline",
        action: "onboard",
        projectId: "project-one",
        resourceId: "pipeline-one",
        outputId: "output-one",
        licenceValidUntil: "2020-01-01T00:00:00.000Z"
      }
    });
    const approved = await service.decideApproval(created.approval.approvalId, "approved", {
      actor: "reviewer",
      expectedStatus: "pending",
      expectedUpdatedAt: created.approval.updatedAt
    });
    await service.consumeApproval!(created.approval.approvalId, {
      consumer: "pipeline-event-replay",
      idempotencyKey: "expired-target",
      actor: "builder",
      expectedUpdatedAt: approved.approval.updatedAt
    });

    const settings = await service.readSettings("pipeline-event-replay");
    assert.deepEqual((settings.settings as { summary: unknown }).summary, {
      approvals: 1,
      pending: 0,
      approvedUnconsumed: 0,
      consumed: 1,
      activeSources: 0,
      expiringSources: 0,
      expiredSources: 1,
      revokedSources: 0,
      alerts: 1
    });
    assert.equal((settings.settings as { alerts: Array<{ code: string }> }).alerts[0]?.code, "licence_expired");
    assert.equal((settings.settings as { backgroundGovernance: { scheduler: { started: boolean } } }).backgroundGovernance.scheduler.started, true);
  });

  it("returns stable bounded approval pages with exact status summaries", async () => {
    const persistence = memoryPersistence();
    const service = createControlPanelService({ persistence });
    for (const title of ["First", "Second", "Third"]) {
      await service.createApproval({ moduleId: "authentication", title });
    }

    const first = await service.approvals({ limit: 2 });
    assert.equal(first.items.length, 2);
    assert.ok(first.page.nextCursor);
    assert.deepEqual(first.summary, {
      total: 3,
      byStatus: { pending: 3, approved: 0, rejected: 0 }
    });

    const second = await service.approvals({ limit: 2, cursor: first.page.nextCursor ?? undefined });
    assert.equal(second.items.length, 1);
    assert.equal(second.page.nextCursor, null);
    assert.equal(first.items.some((approval) => approval.approvalId === second.items[0]?.approvalId), false);

    await service.decideApproval(first.items[0]!.approvalId, "approved", {
      expectedStatus: "pending",
      expectedUpdatedAt: first.items[0]!.updatedAt
    });
    const pending = await service.approvals({ status: "pending", limit: 10 });
    assert.equal(pending.items.length, 2);
    assert.deepEqual(pending.summary.byStatus, { pending: 2, approved: 1, rejected: 0 });
  });

  it("creates server-generated retention requests idempotently and annotates existing approvals", async () => {
    const persistence = memoryPersistence();
    const retentionRequest: ControlPanelDataConnectionRetentionRequest = {
      requestId: "request-dc-retention-1234",
      status: "pending_approval",
      policy: {
        generationRetentionDays: 30,
        governanceRetentionDays: 365,
        activeGenerationProtection: true
      },
      policyDigest: "a".repeat(64),
      scope: {
        organizationId: TEST_TENANT.organizationId,
        spaceId: TEST_TENANT.spaceId,
        namespace: "foundry-platform",
        targetDatasetId: "dataset-vessel-positions",
        scheduleId: "schedule-vessel-positions",
        syncName: "Vessel positions"
      },
      selectors: {
        dataset: { mode: "select", datasetIds: ["dataset-vessel-positions"] },
        transaction: { mode: "select", transactionTypes: ["snapshot"] },
        latestView: "protected"
      },
      officialAlignment: {
        policyScope: "space",
        datasetSelectorMode: "select",
        latestViewProtection: "protected_by_default",
        customPolicyLimitPerSpace: 50
      },
      approvalRequest: {
        moduleId: "data-connection-retention",
        title: "Data Connection retention: Vessel positions",
        summary: "Review the Dataset-scoped retention policy.",
        notes: ["This is a request only."],
        payload: {
          kind: "data_connection_retention_request",
          requestId: "request-dc-retention-1234",
          moduleId: "data-connection-retention",
          dataConnectionRetentionPolicyDigest: "a".repeat(64)
        }
      },
      sourceEvidence: { sampledRuns: 8 }
    };
    const response: ControlPanelDataConnectionRetentionRequestsResponse = {
      ok: true,
      kind: "control_panel_data_connection_retention_requests",
      generatedAt: "2026-08-02T00:00:00.000Z",
      source: {
        diagnostic: "db:storage:status",
        diagnosticStatus: "attention",
        readOnly: true,
        archiveOrDeletePerformed: false
      },
      summary: { inputCandidates: 1, ignoredCandidates: 0, proposedRequests: 1, blockedCandidates: 0, spaces: 1 },
      requests: [retentionRequest],
      blockedCandidates: []
    };
    const provider = {
      list: async () => response,
      get: async () => retentionRequest
    };
    const service = createControlPanelService({
      persistence,
      dataConnectionRetention: provider
    });
    const first = await service.forTenant(TEST_TENANT).createRetentionApproval!({
      requestId: retentionRequest.requestId,
      expectedPolicyDigest: retentionRequest.policyDigest,
      requestedBy: "requester",
      requestedByPrincipalId: "requester"
    });
    const second = await service.forTenant(TEST_TENANT).createRetentionApproval!({
      requestId: retentionRequest.requestId,
      expectedPolicyDigest: retentionRequest.policyDigest,
      requestedBy: "requester",
      requestedByPrincipalId: "requester"
    });

    assert.equal(second.approval.approvalId, first.approval.approvalId);
    assert.equal(second.approval.status, "pending");
    assert.deepEqual(second.approval.payload, retentionRequest.approvalRequest.payload);
    const listed = await service.forTenant(TEST_TENANT).retentionRequests!();
    assert.equal(listed.requests[0]?.existingApprovalId, first.approval.approvalId);
    assert.equal(listed.requests[0]?.existingApprovalStatus, "pending");
    assert.equal(persistence.events.filter((event) => event.eventType === "control_panel.approval.requested").length, 1);
  });
});

function identityAccessProvider(
  actor: PlatformAuthUser,
  serviceAccount: PlatformAuthServiceAccount
): PlatformControlPanelIdentityAccessProvider {
  return {
    auditEvents: async () => ({
    ok: true,
    summary: {
        total: 2,
        byEventType: { "auth.service_account_created": 1, "auth.session_revoked": 1 }
    },
    page: { limit: 100, nextCursor: null },
    items: [
        {
            eventId: "event_service_account_created",
            eventType: "auth.service_account_created",
            actorUserId: actor.userId,
            createdAt: "2026-06-10T00:00:00.000Z",
            payload: { serviceAccountId: serviceAccount.serviceAccountId }
        },
        {
            eventId: "event_session_revoked",
            eventType: "auth.session_revoked",
            actorUserId: actor.userId,
            sessionId: "session_old",
            createdAt: "2026-06-10T00:05:00.000Z",
            payload: { reason: "test" }
        }
    ]
}),
    authorizationModel: async () => ({
      ok: true,
      kind: "platform_auth_authorization_model",
      generatedAt: "2026-06-10T00:00:00.000Z",
      permissions: [{
        id: "platform.admin",
        label: "Platform administrator",
        description: "Grants all platform permissions.",
        category: "Platform security",
        grantsAll: true
      }],
      roles: [],
      roleSets: []
    }),
    groups: async () => ({
    ok: true,
    items: [{
            groupId: "group_admins",
            name: "admins",
            displayName: "Administrators",
            status: "active",
            roles: ["admin"],
            permissions: [],
            createdAt: "2026-06-10T00:00:00.000Z",
            updatedAt: "2026-06-10T00:00:00.000Z"
        }],
    summary: { active: 1, disabled: 0, total: 1 },
    page: { limit: 100, nextCursor: null }
}),
    identitySources: async () => ({
    ok: true,
    items: [{
            sourceId: "internal",
            realmId: "internal",
            name: "internal",
            displayName: "Internal",
            type: "internal",
            status: "active",
            authenticationMode: "local_password",
            userProvisioning: "platform_managed",
            groupProvisioning: "platform_managed",
            managedInPlatform: true,
            loginEnabled: true,
            userCount: 1,
            groupCount: 1,
            createdAt: "2026-06-10T00:00:00.000Z",
            updatedAt: "2026-06-10T00:00:00.000Z"
        }],
    summary: { active: 1, disabled: 0, external: 0, loginEnabled: 1, total: 1 },
    page: { limit: 100, nextCursor: null }
}),
    serviceAccounts: async () => ({
    ok: true,
    items: [serviceAccount],
    summary: { active: 1, disabled: 0, total: 1, apiKeys: serviceAccount.apiKeySummary },
    page: { limit: 100, nextCursor: null }
}),
    sessions: async () => ({
      ok: true,
      items: [{
        sessionId: "session_admin",
        userId: actor.userId,
        issuedAt: "2026-06-10T00:00:00.000Z",
        expiresAt: "2026-06-10T12:00:00.000Z",
        lastSeenAt: "2026-06-10T00:05:00.000Z",
        credentialSource: "cookie",
        active: true,
        user: {
          userId: actor.userId,
          username: actor.username,
          displayName: actor.displayName,
          status: actor.status
        }
      }],
      summary: { active: 1, inactive: 0, total: 1 },
      page: { limit: 100, nextCursor: null }
    }),
    status: async () => ({
      ok: true,
      kind: "platform_auth_status",
      generatedAt: "2026-06-10T00:00:00.000Z",
      enabled: true,
      requireLogin: true,
      bootstrapRequired: false,
      users: {
        total: 1,
        active: 1,
        disabled: 0
      },
      sessions: {
        active: 1
      },
      persistence: {
        backend: "postgres"
      },
      cookie: {
        name: "platform_session",
        secure: false,
        sameSite: "Lax",
        httpOnly: true,
        maxAgeSeconds: 3600
      },
      apiKeys: {
        enabled: true,
        managed: true,
        active: 1,
        credentialSources: ["api_key"],
        acceptedRequestHeaders: ["Authorization"]
      }
    }),
    users: async () => ({
    ok: true,
    items: [actor],
    summary: { active: 1, disabled: 0, total: 1, withEmail: 0, withExternalIdentity: 0 },
    page: { limit: 100, nextCursor: null }
})
  };
}

function authUser(): PlatformAuthUser {
  return {
    userId: "user_admin",
    username: "admin",
    displayName: "Platform Admin",
    status: "active",
    roles: ["admin"],
    groups: ["group_admins"],
    permissions: ["platform.admin"],
    createdAt: "2026-06-10T00:00:00.000Z",
    updatedAt: "2026-06-10T00:00:00.000Z"
  };
}

function createMapControlTestPersistence(): PlatformPersistenceService {
  const persistence = createMemoryPlatformPersistence();
  const settingsByTenant = new Map<string, ControlPanelMapSettings>();
  const tenantKey = (tenant: { organizationId?: string; spaceId?: string }) =>
    `${tenant.organizationId ?? ""}:${tenant.spaceId ?? ""}`;
  const writeBatch = persistence.writeBatch.bind(persistence);
  persistence.mapControl = {
    getSettings: async (_namespace, tenant = {}) =>
      settingsByTenant.get(tenantKey(tenant)) ?? null
  };
  persistence.writeBatch = async (operations) => {
    const mapOperations = operations.filter(
      (operation) => operation.kind === "map-control.settings.upsert"
    );
    for (const operation of mapOperations) {
      if (operation.kind !== "map-control.settings.upsert") continue;
      settingsByTenant.set(tenantKey(operation), operation.settings);
    }
    const remaining = operations.filter(
      (operation) => operation.kind !== "map-control.settings.upsert"
    );
    if (remaining.length) await writeBatch(remaining);
  };
  return persistence;
}

function authServiceAccount(patch: Partial<PlatformAuthServiceAccount> = {}): PlatformAuthServiceAccount {
  const apiKeys = patch.apiKeys ?? [];
  const apiKeySummary = patch.apiKeySummary ?? {
    active: apiKeys.filter((key) => key.status === "active").length,
    expired: apiKeys.filter((key) => key.status === "expired").length,
    revoked: apiKeys.filter((key) => key.status === "revoked").length,
    total: apiKeys.length
  };
  return {
    serviceAccountId: "svc_ci",
    userId: "user_svc_ci",
    name: "ci",
    displayName: "CI Service Account",
    status: "active",
    roles: [],
    groups: [],
    permissions: ["agent.run"],
    apiKeys,
    apiKeySummary,
    apiKeyPage: { limit: 100, nextCursor: null },
    createdAt: "2026-06-10T00:00:00.000Z",
    updatedAt: "2026-06-10T00:00:00.000Z",
    ...patch
  };
}

function memoryPersistence(): PlatformPersistenceService & { events: Array<{ eventType: string }> } {
  const records = new Map<string, { payload: unknown; createdAt: string; updatedAt: string }>();
  const approvals = new Map<string, { payload: unknown; status: string; updatedAt: string }>();
  const events: Array<{ eventType: string }> = [];
  const status = { enabled: true, backend: "postgres" as const, state: "ready" as const };
  const key = (input: {
    namespace: string;
    area: string;
    recordType?: string;
    recordId?: string;
  }) => `${input.namespace}:${input.area}:${input.recordType ?? ""}:${input.recordId ?? ""}`;

  const service = {
    events,
    status: () => status,
    ready: async () => undefined,
    ping: async () => ({ ok: true, status }),
    summary: async () => ({
      ok: true,
      generatedAt: "2026-06-10T00:00:00.000Z",
      status,
      totals: {
        records: records.size,
        values: 0,
        events: events.length,
        schemaBaselineModules: 0,
        assetGraphSnapshots: 0,
        assetGraphNodes: 0,
        assetGraphEdges: 0,
        workflowLineageRelationshipRows: 0,
        workflowLineageRemovedEdgeRows: 0,
        ontologyDefinitions: 0,
        projectResources: 0,
        logicDrafts: 0,
        projectResourceFiles: 0,
        projectResourceFileBytes: 0
      },
      records: [],
      values: [],
      events: [],
      assetGraphs: [],
      workflowLineage: [],
      ontologyDefinitions: [],
      projectResources: [],
      logicDrafts: [],
      projectResourceFiles: [],
      schemaBaseline: []
    }),
    experience: {
      listMarketplaceInstallations: async () => [],
      listMarketplaceInstallationsPage: async () => ({ installations: [] }),
      getWorkshopDraft: async () => null,
      listWorkshopDrafts: async () => [],
      getWorkshopPublishedApp: async () => null,
      listWorkshopPublishedApps: async () => [],
      getControlPanelApproval: async (namespace: string, approvalId: string) =>
        (approvals.get(`${namespace}:${approvalId}`)?.payload as ControlPanelApprovalRecord | undefined) ?? null,
      listControlPanelApprovalPage: async (namespace: string, options = {}) => {
        const limit = options.limit ?? 100;
        const matches = [...approvals.entries()]
          .filter(([approvalKey]) => approvalKey.startsWith(`${namespace}:`))
          .map(([, approval]) => approval.payload as ControlPanelApprovalRecord)
          .filter((approval) => !options.status || approval.status === options.status)
          .filter((approval) => !options.moduleId || approval.moduleId === options.moduleId)
          .filter((approval) => !options.cursor
            || approval.createdAt < options.cursor.createdAt
            || (approval.createdAt === options.cursor.createdAt && approval.approvalId < options.cursor.approvalId))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.approvalId.localeCompare(left.approvalId));
        const page = matches.slice(0, limit);
        const last = matches.length > limit ? page.at(-1) : undefined;
        return { approvals: page, ...(last ? { nextCursor: { createdAt: last.createdAt, approvalId: last.approvalId } } : {}) };
      },
      countControlPanelApprovals: async (namespace: string, filters = {}) => {
        const counts = { pending: 0, approved: 0, rejected: 0, total: 0 };
        for (const [approvalKey, stored] of approvals.entries()) {
          if (!approvalKey.startsWith(`${namespace}:`)) continue;
          const approval = stored.payload as ControlPanelApprovalRecord;
          if (filters.moduleId && approval.moduleId !== filters.moduleId) continue;
          counts[approval.status] += 1;
          counts.total += 1;
        }
        return counts;
      }
    },
    getRecord: async <T>(input: { namespace: string; area: string; recordType: string; recordId: string }) => {
      const record = records.get(key(input));
      return record
        ? {
          namespace: input.namespace,
          area: input.area,
          recordType: input.recordType,
          recordId: input.recordId,
          payload: record.payload as T,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt
        }
        : null;
    },
    listRecords: async <T>(input: { namespace: string; area: string; recordType: string; limit?: number }) => {
      return [...records.entries()]
        .filter(([recordKey]) => recordKey.startsWith(`${input.namespace}:${input.area}:${input.recordType}:`))
        .map(([recordKey, record]) => ({
          namespace: input.namespace,
          area: input.area,
          recordType: input.recordType,
          recordId: recordKey.split(":").at(-1) ?? "",
          payload: record.payload as T,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt
        }))
        .slice(0, input.limit ?? 100);
    },
    upsertRecord: async <T>(record: {
      namespace: string;
      area: string;
      recordType: string;
      recordId: string;
      payload: T;
      createdAt: string;
      updatedAt: string;
    }) => {
      records.set(key(record), {
        payload: record.payload,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt
      });
    },
    getValue: async () => null,
    setValue: async () => undefined,
    appendEvent: async (event: { eventType: string }) => {
      events.push({ eventType: event.eventType });
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      for (const operation of operations) {
        if (operation.kind === "control-panel-approval.upsert") {
          const approvalKey = `${operation.namespace}:${operation.approval.approvalId}`;
          const current = approvals.get(approvalKey);
          if (operation.expected?.status && current?.status !== operation.expected.status) {
            throw new Error("persistence record changed before write");
          }
          if (operation.expected?.updatedAt && current?.updatedAt !== operation.expected.updatedAt) {
            throw new Error("persistence record changed before write");
          }
          approvals.set(approvalKey, {
            payload: operation.approval,
            status: operation.approval.status,
            updatedAt: operation.approval.updatedAt
          });
        } else if (operation.kind === "record.upsert") {
          if (operation.expected?.payloadStatus) {
            const current = records.get(key(operation.record));
            const status = (current?.payload as { status?: string } | undefined)?.status;
            if (status !== operation.expected.payloadStatus) throw new Error("persistence record changed before write");
          }
          if (operation.expected?.updatedAt) {
            const current = records.get(key(operation.record));
            if (current?.updatedAt !== operation.expected.updatedAt) throw new Error("persistence record changed before write");
          }
          await service.upsertRecord(operation.record);
        } else if (operation.kind === "event.append") {
          await service.appendEvent(operation.event);
        }
      }
    }
  } as PlatformPersistenceService & { events: Array<{ eventType: string }> };

  return service;
}
