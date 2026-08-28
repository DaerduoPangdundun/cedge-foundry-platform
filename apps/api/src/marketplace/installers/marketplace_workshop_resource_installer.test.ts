import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import { normalizeWorkshopDraftPayload, type WorkshopDraftPayload } from "#shared/workshop";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { createWorkshopService } from "../../core/runtime/platform_core_services.js";
import {
  installMarketplaceProduct,
  reconcileMarketplaceInstallation
} from "../core/marketplace.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";

const tenant = { organizationId: "org-workshop", spaceId: "space-workshop" };

test("materializes a portable Workshop module through Marketplace review and reconciliation", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-workshop-resource-"));
  const storage = { namespace: "marketplace-workshop-resource" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(appRoot, storage, persistence);
    const project = (await projects.createProject({
      name: "Workshop target",
      actor: "installer",
      ...tenant
    })).project;
    assert.ok(project);
    const workshop = createWorkshopService(appRoot, storage, persistence, projects);
    const product = marketplaceProduct();
    const context = {
      workshop,
      workshopProjects: projects,
      ...marketplaceTestRuntimeProjectAccess()
    };

    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [product] },
      {
        idempotencyKey: "marketplace-workshop-resource-0001",
        productId: product.productId,
        version: product.version,
        projectId: project.projectId,
        projectName: project.name,
        installedBy: "installer"
      },
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(installed.installation.status, "installing");
    assert.equal(
      installed.installation.resourceStates?.find((state) => state.kind === "workshop_module")?.status,
      "pending"
    );

    const workspaceDraft = await getFoundryConfigDraft(
      appRoot,
      installed.installation.generatedDraftIds.at(-1)!,
      storage,
      persistence,
      { ...tenant, projectId: project.projectId }
    );
    await persistence.writeBatch([foundryConfigDraftRecordOperation({
      ...workspaceDraft,
      status: "published",
      revision: (workspaceDraft.revision ?? 1) + 1,
      publishedAt: "2026-08-07T00:00:00.000Z",
      publishedBy: "reviewer",
      publishedVersion: "v1",
      updatedAt: "2026-08-07T00:00:00.000Z"
    }, storage, undefined, tenant)]);

    const reconciled = await reconcileMarketplaceInstallation(
      appRoot,
      { stores: [], products: [product] },
      installed.installation.installationId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(reconciled.installation.status, "installed");
    const workshopState = reconciled.installation.resourceStates?.find((state) =>
      state.kind === "workshop_module"
    );
    assert.equal(workshopState?.status, "materialized");
    assert.ok(workshopState?.resolvedResourceId);

    const draft = await workshop.getDraft(workshopState!.resolvedResourceId!, {
      ...tenant,
      projectId: project.projectId,
      resourceId: workshopState!.resolvedResourceId!,
      resourceType: "runtime-workshop",
      ...projectTestServiceAccessElevation("marketplace-test", "inspect installed Workshop resource")
    });
    assert.equal(draft?.projectId, project.projectId);
    assert.equal(draft?.payload.id, "quality-workshop");
    assert.equal(draft?.appId, "quality-workshop");
    assert.equal(
      (await projects.getResource!(project.projectId, workshopState!.resolvedResourceId!, {
        ...tenant,
        ...projectTestServiceAccessElevation("marketplace-test", "inspect installed Workshop draft")
      })).resource.resourceType,
      "runtime-workshop"
    );

    const owned = marketplaceOwnedUninstallResources(
      reconciled.installation,
      [await getFoundryConfigDraft(
        appRoot,
        workspaceDraft.draftId,
        storage,
        persistence,
        { ...tenant, projectId: project.projectId }
      )],
      product
    );
    assert.deepEqual(
      owned.find((resource) => resource.kind === "workshop_module"),
      {
        kind: "workshop_module",
        resourceId: workshopState!.resolvedResourceId,
        resourceName: "Quality Workshop",
        status: "pending"
      }
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function marketplaceProduct(): MarketplaceProduct {
  const payload: WorkshopDraftPayload = normalizeWorkshopDraftPayload({
    schemaVersion: 1,
    id: "quality-workshop",
    name: "Quality Workshop",
    description: "Review quality inspections",
    variables: [{
      id: "quality-search:value",
      name: "Inspection ID",
      type: { kind: "string" },
      definition: { kind: "widget_output", widgetId: "quality-search", outputId: "value" }
    }],
    widgets: [{
      id: "quality-search",
      kind: "textInput",
      name: "Inspection ID",
      inputs: {},
      outputs: { value: { variableId: "quality-search:value" } },
      configuration: { placeholder: "Inspection ID" }
    }],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        externalId: "main",
        root: { id: "main:root", kind: "container", direction: "columns", children: [{ id: "quality-search:slot", kind: "widget", widgetId: "quality-search" }] }
      }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
  const product: MarketplaceProduct = {
    productId: "quality-workshop-product",
    storeId: "local",
    name: "Quality Workshop Product",
    summary: "Portable Workshop",
    description: "Portable Workshop module",
    category: "Workshop",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "application",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      workshopModules: ["quality-workshop"],
      workshopModulePackages: [{
        moduleId: "quality-workshop",
        appId: "quality-workshop",
        title: "Quality Workshop",
        purpose: "Review quality inspections",
        version: 1,
        payload
      }],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
  product.resourceManifest = marketplaceProductResourceManifest(product);
  return product;
}
