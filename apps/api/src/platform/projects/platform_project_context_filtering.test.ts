import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  PlatformApplicationDetail,
  PlatformApplicationStorageKernelMetadata,
  PlatformApplicationStorageReadSurfaceSource,
  PlatformApplicationSummary
} from "#shared/applications";
import { normalizeWorkshopDraftPayload } from "#shared/workshop";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createFoundryConfigService,
  createMarketplaceService
} from "../../core/runtime/control_plane_services.js";
import { createPlatformApplicationRegistryService } from "../applications/platform_applications.js";
import { createWorkshopService } from "../../core/runtime/platform_core_services.js";
import {
  projectContextFiltersFromUrl,
  projectContextMatches,
  projectContextPayloadTextFilters
} from "./project_context_filtering.js";

describe("platform project context filtering", () => {
  it("normalizes project filters for route, memory, and persistence filtering", () => {
    const filters = projectContextFiltersFromUrl(new URL("http://localhost/api/workshop/apps?projectId=%20project-one%20&resourceId=%20resource-one%20&resourceType=%20runtime-agent%20"));

    assert.deepEqual(filters, { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent" });
    assert.equal(projectContextMatches({ projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent" }, filters), true);
    assert.equal(projectContextMatches({ projectId: "project-two" }, filters), false);
    assert.equal(projectContextMatches({ projectId: "project-one", resourceId: "resource-two", resourceType: "runtime-agent" }, filters), false);
    assert.deepEqual(projectContextPayloadTextFilters(filters), [
      { path: ["projectId"], equals: "project-one" },
      { path: ["resourceId"], equals: "resource-one" },
      { path: ["resourceType"], equals: "runtime-agent" }
    ]);
  });

  it("filters Workshop drafts and published apps by project id", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-project-filter-"));
    try {
      const workshop = createWorkshopService(
        appRoot,
        { namespace: "workshop-project-filter" },
        createMemoryPlatformPersistence()
      );

      await workshop.saveDraft("draft-one", workshopDraftRequest("project-one", "Project One App"));
      await workshop.saveDraft("draft-two", workshopDraftRequest("project-two", "Project Two App"));
      await workshop.publishDraft("draft-one", { publishedBy: "test" });
      await workshop.publishDraft("draft-two", { publishedBy: "test" });

      assert.deepEqual(
        (await workshop.listDrafts({ projectId: "project-one" })).map((draft) => draft.draftId),
        ["draft-one"]
      );
      assert.deepEqual(
        (await workshop.listPublishedApps({ projectId: "project-two" })).map((app) => app.draftId),
        ["draft-two"]
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("filters Marketplace catalog installations by project id", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-marketplace-project-filter-"));
    try {
      const persistence = createMemoryPlatformPersistence();
      const marketplace = createMarketplaceService(
        appRoot,
        {
          stores: [{
            storeId: "local",
            name: "Local",
            description: "Local store",
            kind: "local",
            owner: "test",
            tags: [],
            updatedAt: "2026-01-01T00:00:00.000Z"
          }],
          products: [{
            productId: "case-app",
            storeId: "local",
            name: "Case App",
            summary: "Case app",
            description: "Case app",
            category: "operations",
            version: "1.0.0",
            releaseChannel: "stable",
            icon: "applications",
            tags: [],
            updatedAt: "2026-01-01T00:00:00.000Z",
            builder: "test",
            content: {
              ontologyObjects: [],
              actionTypes: [],
              toolboxes: [],
              scenarios: [],
              codeTemplates: [],
              dataSources: []
            },
            inputs: [],
            changelog: []
          }]
        },
        { namespace: "marketplace-project-filter" },
        persistence
      );

      await marketplace.install({
        productId: "case-app",
        projectId: "project-one",
        projectName: "Project One",
        installedBy: "test",
        idempotencyKey: "project-one-install"
      }, {}, { actor: "test" });
      await marketplace.install({
        productId: "case-app",
        projectId: "project-two",
        projectName: "Project Two",
        installedBy: "test",
        idempotencyKey: "project-two-install"
      }, {}, { actor: "test" });

      const projectOneCatalog = await marketplace.catalog({ projectId: "project-one" }) as { installations: Array<{ projectId: string }> };
      assert.deepEqual(projectOneCatalog.installations.map((installation) => installation.projectId), ["project-one"]);
      assert.equal((await marketplace.installations({ projectId: "project-missing" })).length, 0);

      const tenantA = { organizationId: "org-market-a", spaceId: "space-market-a" };
      const tenantB = { organizationId: "org-market-b", spaceId: "space-market-b" };
      const scopedA = marketplace.forTenant(tenantA);
      const scopedB = marketplace.forTenant(tenantB);
      await scopedA.install({ productId: "case-app", projectId: "project-shared", projectName: "Shared A", installedBy: "test-a", idempotencyKey: "shared-a-install" }, {}, { actor: "test-a" });
      await scopedB.install({ productId: "case-app", projectId: "project-shared", projectName: "Shared B", installedBy: "test-b", idempotencyKey: "shared-b-install" }, {}, { actor: "test-b" });
      assert.deepEqual((await scopedA.installations({ projectId: "project-shared" })).map((item) => item.projectName), ["Shared A"]);
      assert.deepEqual((await scopedB.installations({ projectId: "project-shared" })).map((item) => item.projectName), ["Shared B"]);
      assert.deepEqual((await scopedA.installations({ projectId: "project-shared", ...tenantB })).map((item) => item.projectName), ["Shared A"]);
      assert.deepEqual(await marketplace.installations({ projectId: "project-shared" }), []);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("carries Foundry Config draft tenant filters through the runtime service", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-foundry-config-tenant-filter-"));
    try {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "foundry-config-tenant-filter" };
      const tenantA = { organizationId: "org-config-a", spaceId: "space-config-a" };
      const tenantB = { organizationId: "org-config-b", spaceId: "space-config-b" };
      const writerA = createFoundryConfigService(appRoot, storage, persistence, { tenant: tenantA });
      const writerB = createFoundryConfigService(appRoot, storage, persistence, { tenant: tenantB });
      const reader = createFoundryConfigService(appRoot, storage, persistence);

      await writerA.createDraft(foundryConfigDraftRequest("project-one", "Tenant A Draft"));
      await writerB.createDraft(foundryConfigDraftRequest("project-one", "Tenant B Draft"));
      const scopedA = reader.forTenant(tenantA);
      const scopedB = reader.forTenant(tenantB);
      await scopedA.createDraft(foundryConfigDraftRequest("project-one", "Scoped Tenant A Draft"));
      await scopedB.createDraft(foundryConfigDraftRequest("project-one", "Scoped Tenant B Draft"));

      const tenantAOptions: Parameters<typeof reader.listDrafts>[0] & typeof tenantA = {
        limit: 10,
        projectId: "project-one",
        ...tenantA
      };
      const tenantBOptions: Parameters<typeof reader.listDrafts>[0] & typeof tenantB = {
        limit: 10,
        projectId: "project-one",
        ...tenantB
      };
      const tenantADrafts = await reader.listDrafts(tenantAOptions);
      const tenantBDrafts = await reader.listDrafts(tenantBOptions);
      const defaultDrafts = await reader.listDrafts({ limit: 10, projectId: "project-one" });

      assert.deepEqual(tenantADrafts.map((draft) => draft.title).sort(), ["Scoped Tenant A Draft", "Tenant A Draft"]);
      assert.deepEqual(tenantBDrafts.map((draft) => draft.title).sort(), ["Scoped Tenant B Draft", "Tenant B Draft"]);
      assert.deepEqual((await scopedA.workspace({ projectId: "project-one" })).drafts.map((draft) => draft.title).sort(), ["Scoped Tenant A Draft", "Tenant A Draft"]);
      assert.deepEqual((await scopedB.workspace({ projectId: "project-one" })).drafts.map((draft) => draft.title).sort(), ["Scoped Tenant B Draft", "Tenant B Draft"]);
      assert.deepEqual((await scopedA.listDrafts({ limit: 10, projectId: "project-one", ...tenantB })).map((draft) => draft.title).sort(), ["Scoped Tenant A Draft", "Tenant A Draft"]);
      assert.deepEqual(defaultDrafts, []);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("does not return application details outside the requested project", async () => {
    const projectOneApp = application("agent:agent-one", "agent-one", "project-one", "resource-one");
    const projectTwoApp = application("agent:agent-two", "agent-two", "project-two", "resource-two");
    const registry = createPlatformApplicationRegistryService({
      producers: [{
        producer: "agent",
        capabilityId: "core.agents",
        route: "/api/agents/apps",
        unavailableMessage: "Agent producer unavailable.",
        list: async (_limit, filters = {}) => [projectOneApp, projectTwoApp]
          .filter((app) => !filters.projectId || app.projectId === filters.projectId),
        get: async (producerAppId) =>
          [projectOneApp, projectTwoApp].find((app) => app.producerAppId === producerAppId) ?? null
      }]
    });

    const visible = await registry.get("agent:agent-one", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });
    assert.equal(visible.app?.applicationId, "agent:agent-one");
    assertPlatformApplicationReadSurface(visible.storage, {
      source: "platform_application_detail",
      surfaceId: "platform-applications.detail",
      readerId: "platform-applications.get"
    });

    const hidden = await registry.get("agent:agent-one", {
      projectId: "project-two",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });
    assert.equal(hidden.app, null);

    const unscoped = await registry.get("agent:agent-one", { projectId: "project-one" });
    assert.equal(unscoped.app, null);

    const resourceFiltered = await registry.list({ projectId: "project-one", resourceId: "resource-one" });
    assert.deepEqual(resourceFiltered.apps.map((app) => app.applicationId), ["agent:agent-one"]);
    assertPlatformApplicationReadSurface(resourceFiltered.storage, {
      source: "platform_applications_catalog",
      surfaceId: "platform-applications.catalog",
      readerId: "platform-applications.list"
    });

    const resourceHidden = await registry.list({ projectId: "project-one", resourceId: "resource-two" });
    assert.deepEqual(resourceHidden.apps, []);
  });
});

function assertPlatformApplicationReadSurface(
  storage: PlatformApplicationStorageKernelMetadata | undefined,
  expected: {
    source: PlatformApplicationStorageReadSurfaceSource;
    surfaceId: string;
    readerId: string;
  }
): void {
  assert.equal(storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(storage?.readSurface.source, expected.source);
  assert.equal(storage?.readSurface.surfaceId, expected.surfaceId);
  assert.equal(storage?.readSurface.readerId, expected.readerId);
  assert.equal(storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(storage?.readSurface.proofChainInternalsExposed, false);
}

function workshopDraftRequest(projectId: string, title: string) {
  return {
    appId: "workshop",
    projectId,
    title,
    purpose: title,
    savedBy: "test",
    draft: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: `workshop-${projectId}`,
      name: title,
      description: title,
      variables: [],
      widgets: [],
      layout: {
        pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system"
      }
    })
  };
}

function foundryConfigDraftRequest(projectId: string, title: string) {
  return {
    kind: "workspace" as const,
    projectId,
    title,
    createdBy: "test",
    payload: {
      projectId,
      projectBinding: { projectId },
      title
    }
  };
}

function application(applicationId: string, producerAppId: string, projectId: string, resourceId: string): PlatformApplicationDetail {
  const summary: PlatformApplicationSummary = {
    applicationId,
    producer: "agent",
    producerAppId,
    selectionType: "platformApplication",
    title: producerAppId,
    description: producerAppId,
    projectId,
    resourceId,
    resourceType: "runtime-agent",
    projectBinding: {
      projectId,
      resourceId,
      resourceType: "runtime-agent"
    },
    status: "published",
    publishedAt: "2026-01-01T00:00:00.000Z",
    publishedBy: "test",
    version: 1,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      actionTypes: [],
      tools: []
    },
    assetReferences: [],
    counts: {
      objectTypes: 0,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 0,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "agent_published_app",
      route: `/api/agents/apps/${producerAppId}`,
      capabilityId: "core.agents"
    }
  };
  return {
    ...summary,
    dependencies: [],
    versionHistory: [{
      version: 1,
      publishedAt: summary.publishedAt,
      publishedBy: summary.publishedBy,
      producerVersion: 1
    }],
    producerDetailRoute: summary.source.route
  };
}
