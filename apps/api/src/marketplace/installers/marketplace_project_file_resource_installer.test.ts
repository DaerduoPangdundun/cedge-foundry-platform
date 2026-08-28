import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MarketplaceDocumentPackage,
  MarketplaceMediaPackage,
  MarketplaceProduct,
  MarketplaceUninstallJob
} from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import {
  marketplaceTestProjectAccess,
  marketplaceTestRuntimeProjectAccess
} from "../core/marketplace_project_access.test_support.js";
import { installMarketplaceProduct, reconcileMarketplaceInstallation } from "../core/marketplace.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import { reconcileMarketplaceUninstall } from "../uninstall/marketplace_uninstall_reconciliation.js";
import { writeMarketplaceUninstallJob } from "../uninstall/marketplace_uninstall_persistence.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceDocumentPackageIssues,
  marketplaceMediaPackageIssues
} from "../packages/marketplace_project_file_package.js";
import {
  marketplaceProjectFileAuthoringOptions,
  marketplaceProjectFileAuthoringPackages
} from "../products/marketplace_project_file_authoring.js";
import {
  MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE
} from "./marketplace_project_file_resource_installer.js";

const tenant = { organizationId: "org-project-file", spaceId: "space-project-file" };

test("validates portable media and document packages without accepting project bindings", () => {
  const media = mediaPackage();
  const document = documentPackage();
  assert.deepEqual(marketplaceMediaPackageIssues(media), []);
  assert.deepEqual(marketplaceDocumentPackageIssues(document), []);
  assert.match(
    marketplaceDocumentPackageIssues({ ...document, projectId: "forged" } as MarketplaceDocumentPackage & { projectId: string }).join(" "),
    /not portable/
  );
  assert.match(
    marketplaceMediaPackageIssues({ ...media, mimeType: "text/plain" }).join(" "),
    /media mimeType/
  );
});

test("keeps file bytes out of authoring options while retaining them for server-side preview", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-project-file-authoring-"));
  try {
    const projects = createPlatformProjectService(
      appRoot,
      { namespace: "marketplace-project-file-authoring" },
      createMemoryPlatformPersistence()
    );
    const project = (await projects.createProject({
      name: "Project file authoring",
      actor: "author",
      ...tenant
    })).project;
    assert.ok(project);
    await projects.createResource(project.projectId, {
      name: "Authoring files",
      resourceType: "upload-files",
      kind: "file",
      status: "active",
      actor: "author",
      ...tenant,
      files: [
        {
          fileName: "diagram.png",
          mimeType: "image/png",
          contentBase64: Buffer.from("image-bytes").toString("base64")
        },
        {
          fileName: "notes.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("document-bytes").toString("base64")
        }
      ]
    });

    const options = await marketplaceProjectFileAuthoringOptions(
      projects,
      project.projectId,
      tenant,
      marketplaceTestProjectAccess()
    );
    assert.equal(options.mediaPackages.length, 1);
    assert.equal(options.documentPackages.length, 1);
    assert.equal("contentBase64" in options.mediaPackages[0]!, false);
    assert.equal("contentBase64" in options.documentPackages[0]!, false);

    const noSelection = await marketplaceProjectFileAuthoringPackages(
      projects,
      project.projectId,
      tenant,
      { mediaIds: [], documentIds: [] },
      marketplaceTestProjectAccess()
    );
    assert.equal(noSelection.mediaPackages.length, 0);
    assert.equal(noSelection.documentPackages.length, 0);

    const packages = await marketplaceProjectFileAuthoringPackages(
      projects,
      project.projectId,
      tenant,
      {},
      marketplaceTestProjectAccess()
    );
    assert.equal(packages.mediaPackages[0]?.contentBase64, Buffer.from("image-bytes").toString("base64"));
    assert.equal(packages.documentPackages[0]?.contentBase64, Buffer.from("document-bytes").toString("base64"));
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("materializes, reconciles, and uninstalls Marketplace media and documents as project files", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-project-file-resource-"));
  const storage = { namespace: "marketplace-project-file-resource" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(appRoot, storage, persistence);
    const project = (await projects.createProject({
      name: "Project file target",
      actor: "installer",
      ...tenant
    })).project;
    assert.ok(project);
    const packagedProduct = product();
    const context = { projectResources: projects, ...marketplaceTestRuntimeProjectAccess() };
    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [packagedProduct] },
      {
        idempotencyKey: "marketplace-project-file-resource-0001",
        productId: packagedProduct.productId,
        version: packagedProduct.version,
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
      installed.installation.resourceStates?.filter((state) => state.kind === "media" || state.kind === "document")
        .every((state) => state.status === "pending"),
      true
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
      { stores: [], products: [packagedProduct] },
      installed.installation.installationId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(reconciled.installation.status, "installed");
    const states = reconciled.installation.resourceStates?.filter((state) =>
      state.kind === "media" || state.kind === "document"
    ) ?? [];
    assert.equal(states.length, 2);
    assert.ok(states.every((state) => state.status === "materialized" && state.resolvedResourceId));

    for (const state of states) {
      const resourceResponse = await projects.getResource!(
        project.projectId,
        state.resolvedResourceId!,
        { ...tenant, ...projectTestServiceAccessElevation("marketplace-test", "inspect installed project file") }
      );
      const resource = resourceResponse.resource;
      assert.equal(resource.resourceType, MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE);
      assert.equal(resource.metadata?.marketplaceResourceKind, state.kind);
      assert.equal(resource.metadata?.installationId, installed.installation.installationId);
      const files = await projects.listResourceFiles(
        project.projectId,
        state.resolvedResourceId!,
        { ...tenant, ...projectTestServiceAccessElevation("marketplace-test", "list installed project files") }
      );
      assert.equal(files.items.length, 1);
      const content = await projects.readResourceFile(
        project.projectId,
        state.resolvedResourceId!,
        files.items[0]!.fileId,
        { ...tenant, ...projectTestServiceAccessElevation("marketplace-test", "read installed project file") }
      );
      assert.ok(content.content.length > 0);
    }

    const uninstallResources = marketplaceOwnedUninstallResources(
      reconciled.installation,
      [await getFoundryConfigDraft(
        appRoot,
        workspaceDraft.draftId,
        storage,
        persistence,
        { ...tenant, projectId: project.projectId }
      )],
      packagedProduct
    );
    assert.equal(uninstallResources.filter((resource) => resource.kind === "media" || resource.kind === "document").length, 2);

    const authorizationDraft = {
      draftId: "authorization-project-file-resource",
      kind: "workspace" as const,
      title: "Uninstall project file product",
      status: "published" as const,
      createdAt: "2026-08-07T00:00:00.000Z",
      updatedAt: "2026-08-07T00:00:00.000Z",
      createdBy: "owner",
      projectId: project.projectId,
      payload: { installationId: installed.installation.installationId },
      notes: [],
      publishedAt: "2026-08-07T00:00:00.000Z",
      publishedBy: "reviewer",
      publishedVersion: "v1"
    };
    await persistence.writeBatch([foundryConfigDraftRecordOperation(authorizationDraft, storage, undefined, tenant)]);
    const job: MarketplaceUninstallJob = {
      uninstallId: "uninstall-project-file-resource",
      installationId: installed.installation.installationId,
      projectId: project.projectId,
      status: "awaiting_authorization",
      authorizationDraftId: authorizationDraft.draftId,
      cleanupDraftIds: [],
      resources: uninstallResources,
      requestedAt: "2026-08-07T00:00:00.000Z",
      requestedBy: "owner",
      updatedAt: "2026-08-07T00:00:00.000Z"
    };
    await writeMarketplaceUninstallJob(
      persistence,
      persistenceNamespace(storage.namespace),
      job,
      tenant
    );
    const uninstalled = await reconcileMarketplaceUninstall(
      appRoot,
      job.uninstallId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(uninstalled.installation.status, "uninstalled");
    assert.equal(uninstalled.installation.uninstall?.resources.filter((resource) =>
      (resource.kind === "media" || resource.kind === "document") && resource.status === "deleted"
    ).length, 2);
    for (const state of states) {
      await assert.rejects(
        projects.getResource!(project.projectId, state.resolvedResourceId!, {
          ...tenant,
          ...projectTestServiceAccessElevation("marketplace-test", "inspect reconciled project file")
        }),
        (error: unknown) => Boolean(
          error && typeof error === "object" && "status" in error
            && (error as { status?: unknown }).status === 404
        )
      );
    }
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function product(): MarketplaceProduct {
  const value: MarketplaceProduct = {
    productId: "project-file-product",
    storeId: "local",
    name: "Project File Product",
    summary: "Portable media and document files",
    description: "Portable media and document files",
    category: "Files",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "folder-close",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      mediaPackages: [mediaPackage()],
      documentPackages: [documentPackage()]
    },
    inputs: [],
    changelog: []
  };
  value.resourceManifest = marketplaceProductResourceManifest(value);
  return value;
}

function mediaPackage(): MarketplaceMediaPackage {
  return {
    mediaId: "shipment-image",
    name: "Shipment image",
    fileName: "shipment.png",
    mimeType: "image/png",
    contentBase64: Buffer.from("portable-media").toString("base64"),
    mediaKind: "image"
  };
}

function documentPackage(): MarketplaceDocumentPackage {
  return {
    documentId: "shipment-readme",
    name: "Shipment readme",
    fileName: "README.md",
    mimeType: "text/markdown",
    contentBase64: Buffer.from("# Shipment\n").toString("base64")
  };
}
