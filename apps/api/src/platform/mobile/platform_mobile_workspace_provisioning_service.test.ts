import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketplaceInstallation, MarketplaceProduct, PlatformProjectRecord } from "#shared";
import type { PlatformMobilePersistence } from "../../core/persistence/platform_mobile_persistence.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import {
  createPlatformMobileWorkspaceProvisioningService,
  type PlatformMobileWorkspaceProvisioningContext,
  type PlatformMobileWorkspaceProvisioningPolicy
} from "./platform_mobile_workspace_provisioning_service.js";

const policy: PlatformMobileWorkspaceProvisioningPolicy = {
  enabled: true,
  appId: "mainland-china-shrimp-mobile",
  productId: "mainland-china-shrimp-operations",
  version: "0.1.0",
  projectName: "Mainland China Shrimp",
  projectPortfolio: "Aquaculture",
  projectTags: ["mainland-china", "shrimp"]
};

const actorContext: PlatformMobileWorkspaceProvisioningContext = {
  appId: policy.appId,
  actor: {
    userId: "user-1",
    username: "operator",
    displayName: "Pond Operator",
    groups: [],
    permissions: ["platform.admin"]
  },
  organizationId: "org-1",
  spaceId: "space-1"
};

describe("mobile workspace provisioning", () => {
  it("does not create an orphan project while the Marketplace product is unpublished", async () => {
    const fixture = provisioningFixture({ productAvailable: false });
    const result = await fixture.service.provision(actorContext);

    assert.equal(result.provisioning.status, "blocked");
    assert.equal(result.provisioning.blockCode, "product_unavailable");
    assert.equal(fixture.projectCreateCalls(), 0);
    assert.equal(fixture.installCalls(), 0);
  });

  it("creates and installs one user-owned workspace across concurrent retries", async () => {
    const fixture = provisioningFixture();
    const [first, second] = await Promise.all([
      fixture.service.provision(actorContext),
      fixture.service.provision(actorContext)
    ]);

    assert.equal(first.provisioning.status, "ready");
    assert.equal(second.provisioning.status, "ready");
    assert.equal(first.provisioning.projectId, second.provisioning.projectId);
    assert.equal(fixture.projectCreateCalls(), 1);
    assert.equal(fixture.installCalls(), 1);
    assert.equal(fixture.projects()[0]?.members[0]?.principalId, "user-1");
    assert.equal(fixture.projects()[0]?.members[0]?.role, "owner");
  });

  it("persists a preflight blocker and never calls install", async () => {
    const fixture = provisioningFixture({ preflightBlocked: true });
    const result = await fixture.service.provision(actorContext);

    assert.equal(result.provisioning.status, "blocked");
    assert.equal(result.provisioning.blockCode, "installation_preflight_blocked");
    assert.deepEqual(result.provisioning.issues, [{
      code: "missing_data_source_binding",
      message: "Choose a governed pond data source."
    }]);
    assert.equal(fixture.projectCreateCalls(), 1);
    assert.equal(fixture.installCalls(), 0);
  });

  it("resumes a failed Marketplace installation without creating another project", async () => {
    const fixture = provisioningFixture({ installFails: true });
    assert.equal((await fixture.service.provision(actorContext)).provisioning.status, "failed");
    assert.equal((await fixture.service.provision(actorContext)).provisioning.status, "ready");
    assert.equal(fixture.projectCreateCalls(), 1);
    assert.equal(fixture.installCalls(), 1);
    assert.equal(fixture.retryCalls(), 1);
  });

  it("rejects a different app id before reading or mutating tenant resources", async () => {
    const fixture = provisioningFixture();
    await assert.rejects(
      () => fixture.service.provision({ ...actorContext, appId: "untrusted-mobile" }),
      (error: unknown) => (error as { status?: number }).status === 403
    );
    assert.equal(fixture.projectCreateCalls(), 0);
    assert.equal(fixture.installCalls(), 0);
  });

  it("keeps installation outputs reviewable by default", async () => {
    const fixture = provisioningFixture({ pendingInstallation: true });
    const result = await fixture.service.provision(actorContext);

    assert.equal(result.provisioning.status, "installing");
    assert.equal(fixture.publishCalls(), 0);
    assert.equal(fixture.reconcileCalls(), 0);
  });

  it("publishes validated installation outputs and reconciles in explicit single-operator mode", async () => {
    const fixture = provisioningFixture({ pendingInstallation: true, singleOperator: true });
    const result = await fixture.service.provision(actorContext);

    assert.equal(result.provisioning.status, "ready");
    assert.equal(fixture.publishCalls(), 1);
    assert.equal(fixture.reconcileCalls(), 1);
  });
});

function provisioningFixture(options: {
  productAvailable?: boolean;
  preflightBlocked?: boolean;
  installFails?: boolean;
  pendingInstallation?: boolean;
  singleOperator?: boolean;
} = {}) {
  const records = new Map<string, { payload: unknown; createdAt: string; updatedAt: string }>();
  const lockTails = new Map<string, Promise<unknown>>();
  const projects: PlatformProjectRecord[] = [];
  const installations: MarketplaceInstallation[] = [];
  let projectCreateCalls = 0;
  let installCalls = 0;
  let retryCalls = 0;
  let publishCalls = 0;
  let draftStatus: "draft" | "validated" | "in_review" | "published" = "draft";
  let draftRevision = 0;
  let reconcileCalls = 0;
  const persistence = {
    getWorkspaceProvisioning: async (recordId: string) => {
      const record = records.get(recordId);
      return record ?? null;
    },
    commitWorkspaceProvisioning: async (
      recordId: string,
      record: { payload: unknown; createdAt: string; updatedAt: string }
    ) => {
      records.set(recordId, {
        payload: structuredClone(record.payload),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt
      });
    },
    withWorkspaceProvisioningLock: async <T,>(key: string, task: () => Promise<T>) => {
      const previous = lockTails.get(key) ?? Promise.resolve();
      let release!: () => void;
      const tail = new Promise<void>((resolve) => { release = resolve; });
      const chained = previous.then(() => tail);
      lockTails.set(key, chained);
      await previous;
      try {
        return await task();
      } finally {
        release();
        if (lockTails.get(key) === chained) lockTails.delete(key);
      }
    }
  } as unknown as PlatformMobilePersistence;
  const projectService = {
    listProjects: async () => ({
      ok: true,
      kind: "platform_projects",
      generatedAt: "2026-08-25T00:00:00.000Z",
      total: projects.length,
      items: projects,
      page: { limit: 100, nextCursor: null }
    }),
    createProject: async (request: { name?: string; actor?: string; metadata?: unknown; tags?: unknown; portfolio?: string }) => {
      projectCreateCalls += 1;
      const project = projectRecord(`project-${projectCreateCalls}`, request);
      projects.push(project);
      return {
        ok: true,
        kind: "platform_project",
        generatedAt: project.createdAt,
        project
      };
    }
  } as unknown as PlatformProjectService;
  const marketplace = {
    forTenant() { return this; },
    product: async () => {
      if (options.productAvailable === false) {
        const error = new Error("marketplace product not found") as Error & { status: number };
        error.status = 404;
        throw error;
      }
      return { productId: policy.productId, version: policy.version } as MarketplaceProduct;
    },
    installationsPage: async (_filters: unknown, page: { productId?: string }) => ({
      items: installations.filter((item) => !page.productId || item.productId === page.productId),
      page: { limit: 10, nextCursor: null }
    }),
    preflightInstall: async (request: { projectId?: string }) => options.preflightBlocked
      ? {
          ok: false,
          status: "blocked",
          productId: policy.productId,
          projectId: request.projectId!,
          transition: { operation: "install", toVersion: policy.version },
          issues: [{ code: "missing_data_source_binding", message: "Choose a governed pond data source." }],
          dataSourceOptions: [],
          ontologyObjectOptions: [],
          dataSourceResolutions: []
        }
      : {
          ok: true,
          status: "ready",
          productId: policy.productId,
          projectId: request.projectId!,
          transition: { operation: "install", toVersion: policy.version },
          issues: [],
          dataSourceOptions: [],
          ontologyObjectOptions: [],
          dataSourceResolutions: []
        },
    install: async (request: { projectId?: string; projectName?: string; installedBy?: string; idempotencyKey?: string }) => {
      installCalls += 1;
      const installation = {
        ...installationRecord(request),
        ...(options.pendingInstallation ? {
          status: "installing" as const,
          generatedDraftIds: ["draft-workspace"]
        } : {}),
        ...(options.installFails ? { status: "failed" as const, failureReason: "transient installer failure" } : {})
      };
      installations.push(installation);
      return { installation };
    },
    retryInstallation: async (installationId: string) => {
      retryCalls += 1;
      const index = installations.findIndex((item) => item.installationId === installationId);
      const installation = { ...installations[index]!, status: "installed" as const, failureReason: undefined };
      installations[index] = installation;
      return { installation };
    },
    reconcileInstallation: async (installationId: string) => {
      reconcileCalls += 1;
      const index = installations.findIndex((item) => item.installationId === installationId);
      const installation = { ...installations[index]!, status: "installed" as const };
      installations[index] = installation;
      return { installation };
    }
  } as unknown as PlatformMarketplaceService;
  const foundryConfig = {
    forTenant() { return this; },
    getDraft: async () => ({
      draftId: "draft-workspace",
      kind: "workspace",
      title: "Installation manifest",
      status: draftStatus,
      revision: draftRevision,
      payload: {},
      validation: { ok: true, errors: [], warnings: [] },
      createdAt: "2026-08-25T00:00:00.000Z",
      createdBy: "user-1",
      updatedAt: "2026-08-25T00:00:00.000Z"
    }),
    validateDraft: async () => {
      draftStatus = "validated";
      draftRevision += 1;
      return { draft: await foundryConfig.getDraft("draft-workspace"), validation: { ok: true, errors: [], warnings: [] } };
    },
    requestReview: async () => {
      draftStatus = "in_review";
      draftRevision += 1;
      return { draft: await foundryConfig.getDraft("draft-workspace") };
    },
    publishDraft: async () => {
      publishCalls += 1;
      draftStatus = "published";
      draftRevision += 1;
      return { draft: await foundryConfig.getDraft("draft-workspace") };
    }
  } as unknown as NonNullable<Parameters<typeof createPlatformMobileWorkspaceProvisioningService>[0]["foundryConfig"]>;
  return {
    service: createPlatformMobileWorkspaceProvisioningService({
      persistence,
      projects: projectService,
      marketplace,
      foundryConfig,
      actionTestRuns: {} as NonNullable<Parameters<typeof createPlatformMobileWorkspaceProvisioningService>[0]["actionTestRuns"]>,
      policy: {
        ...policy,
        requireInstallationReview: options.singleOperator ? false : true
      },
      now: () => new Date("2026-08-25T00:00:00.000Z")
    }),
    projectCreateCalls: () => projectCreateCalls,
    installCalls: () => installCalls,
    retryCalls: () => retryCalls,
    publishCalls: () => publishCalls,
    reconcileCalls: () => reconcileCalls,
    projects: () => projects
  };
}

function projectRecord(
  projectId: string,
  request: { name?: string; actor?: string; metadata?: unknown; tags?: unknown; portfolio?: string }
): PlatformProjectRecord {
  const actor = request.actor ?? "unknown";
  return {
    projectId,
    name: request.name ?? "Workspace",
    portfolio: request.portfolio ?? "",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-08-25T00:00:00.000Z",
    createdBy: actor,
    updatedAt: "2026-08-25T00:00:00.000Z",
    updatedBy: actor,
    tags: Array.isArray(request.tags) ? request.tags as string[] : [],
    members: [{
      principalId: actor,
      role: "owner",
      addedAt: "2026-08-25T00:00:00.000Z",
      addedBy: actor
    }],
    metadata: request.metadata as Record<string, unknown>,
    role: "owner"
  };
}

function installationRecord(request: {
  projectId?: string;
  projectName?: string;
  installedBy?: string;
  idempotencyKey?: string;
}): MarketplaceInstallation {
  return {
    installationId: "installation-1",
    idempotencyKey: request.idempotencyKey,
    productId: policy.productId,
    productName: "Mainland China Shrimp Operations",
    version: policy.version,
    projectId: request.projectId!,
    projectName: request.projectName!,
    status: "installed",
    installedAt: "2026-08-25T00:00:00.000Z",
    installedBy: request.installedBy!,
    inputValues: {},
    generatedDraftIds: []
  };
}
