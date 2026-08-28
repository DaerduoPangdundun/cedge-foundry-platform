import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceCodeTemplatePackage, MarketplaceProduct, MarketplaceUninstallJob } from "#shared/marketplace";
import { listCodeRepositoryTemplates } from "../../code/repositories/repository_templates.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { createCodeService } from "../../core/runtime/platform_core_services.js";
import { installMarketplaceProduct, reconcileMarketplaceInstallation } from "../core/marketplace.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import { reconcileMarketplaceUninstall } from "../uninstall/marketplace_uninstall_reconciliation.js";
import { writeMarketplaceUninstallJob } from "../uninstall/marketplace_uninstall_persistence.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceCodeSourcePackagesForRepositories,
  marketplaceCodeTemplatePackageIssues,
  marketplaceCodeTemplatePackages
} from "../packages/marketplace_code_template_package.js";
import { CODE_TEMPLATE_RESOURCE_TYPE } from "./marketplace_code_template_resource_installer.js";

const tenant = { organizationId: "org-code-template", spaceId: "space-code-template" };

test("accepts governed Code template metadata and rejects project bindings", () => {
  const packaged = codeTemplatePackage();
  assert.deepEqual(marketplaceCodeTemplatePackageIssues(packaged), []);
  const invalid = {
    ...packaged,
    projectId: "forged-project"
  } as MarketplaceCodeTemplatePackage & { projectId: string };
  assert.match(marketplaceCodeTemplatePackageIssues(invalid).join(" "), /project binding/);
  assert.deepEqual(marketplaceCodeTemplatePackages(product().content), [packaged]);
});

test("captures a project repository as an immutable source package without enabling brace templating", async () => {
  const content = "export const style = {{ color: 'red' }};\n";
  const [packaged] = await marketplaceCodeSourcePackagesForRepositories({
    getTree: async () => ({
      repoId: "source-repository",
      path: "",
      root: {
        name: "source-repository",
        path: "",
        kind: "directory",
        modifiedAt: "2026-08-13T00:00:00.000Z",
        children: [{
          name: "index.ts",
          path: "src/index.ts",
          kind: "file",
          modifiedAt: "2026-08-13T00:00:00.000Z"
        }]
      }
    }),
    readFile: async () => ({
      repoId: "source-repository",
      path: "src/index.ts",
      language: "typescript",
      content,
      size: Buffer.byteLength(content),
      modifiedAt: "2026-08-13T00:00:00.000Z"
    })
  }, [{
    repoId: "source-repository",
    name: "Source repository",
    description: "Portable application source",
    branch: "master",
    root: "postgres://source-repository",
    managed: true,
    provider: "postgres",
    kind: "application",
    status: "active",
    languages: ["typescript"],
    capabilities: ["file read/write"],
    updatedAt: "2026-08-13T00:00:00.000Z",
    projectId: "project-source"
  }]);
  assert.equal(packaged?.source?.files[0]?.content, content);
  assert.equal(packaged?.source?.files[0]?.sha256, createHash("sha256").update(content).digest("hex"));
  assert.equal(packaged?.source?.templating, undefined);
  assert.deepEqual(marketplaceCodeTemplatePackageIssues(packaged!), []);
});

test("materializes, reconciles, and uninstalls a Code repository from a Marketplace template", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-code-template-resource-"));
  const storage = { namespace: "marketplace-code-template-resource" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(appRoot, storage, persistence);
    const project = (await projects.createProject({
      name: "Code target",
      actor: "installer",
      ...tenant
    })).project;
    assert.ok(project);
    const code = createCodeService(
      appRoot,
      storage,
      persistence,
      projects,
      tenant
    );
    const packagedProduct = product(true);
    const context = { code, codeProjects: projects, ...marketplaceTestRuntimeProjectAccess() };
    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [packagedProduct] },
      {
        idempotencyKey: "marketplace-code-template-resource-0001",
        productId: packagedProduct.productId,
        version: packagedProduct.version,
        projectId: project.projectId,
        projectName: project.name,
        installedBy: "installer",
        installationMode: "bootstrap",
        inputValues: { region: "ap-southeast" }
      },
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(installed.installation.status, "installing");
    assert.equal(
      installed.installation.resourceStates?.find((state) => state.kind === "code_template")?.status,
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
      { stores: [], products: [packagedProduct] },
      installed.installation.installationId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(reconciled.installation.status, "installed");
    const state = reconciled.installation.resourceStates?.find((candidate) =>
      candidate.kind === "code_template"
    );
    assert.equal(state?.status, "materialized");
    assert.ok(state?.resolvedResourceId);

    const repository = await code.repositories.getRepository(state!.resolvedResourceId!);
    assert.equal(repository.projectId, project.projectId);
    assert.equal(repository.resourceType, CODE_TEMPLATE_RESOURCE_TYPE);
    assert.equal(repository.templateId, codeTemplatePackage().templateId);
    const readme = await code.repositories.readFile(repository.repoId, "README.md");
    assert.equal(readme.repoId, repository.repoId);
    assert.equal(readme.content, `repository=${repository.repoId}\nregion=ap-southeast\n`);
    const resource = (await projects.getResource!(
      project.projectId,
      state!.resolvedResourceId!,
      { ...tenant, ...projectTestServiceAccessElevation("marketplace-test", "inspect installed code template") }
    )).resource;
    assert.equal(resource.resourceType, CODE_TEMPLATE_RESOURCE_TYPE);
    assert.equal(resource.metadata?.artifactType, "code-repository");
    assert.equal(resource.metadata?.marketplaceResourceKind, "code_template");
    assert.equal(resource.metadata?.installationId, installed.installation.installationId);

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
    assert.deepEqual(
      uninstallResources.find((candidate) => candidate.kind === "code_template"),
      {
        kind: "code_template",
        resourceId: state!.resolvedResourceId,
        resourceName: "TypeScript v2 function",
        status: "pending"
      }
    );

    const authorizationDraft = {
      draftId: "authorization-code-template",
      kind: "workspace" as const,
      title: "Uninstall Code template product",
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
    await persistence.writeBatch([foundryConfigDraftRecordOperation(
      authorizationDraft,
      storage,
      undefined,
      tenant
    )]);
    const job: MarketplaceUninstallJob = {
      uninstallId: "uninstall-code-template-resource",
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
    assert.equal(uninstalled.installation.uninstall?.resources[0]?.status, "deleted");
    assert.equal((await code.repositories.getRepository(repository.repoId)).status, "archived");
    await assert.rejects(
      projects.getResource!(project.projectId, state!.resolvedResourceId!, {
        ...tenant,
        ...projectTestServiceAccessElevation("marketplace-test", "inspect reconciled code template")
      }),
      (error: unknown) => Boolean(
        error
        && typeof error === "object"
        && "status" in error
        && (error as { status?: unknown }).status === 404
      )
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function product(withSource = false): MarketplaceProduct {
  const value: MarketplaceProduct = {
    productId: "code-template-product",
    storeId: "local",
    name: "Code Template Product",
    summary: "Portable Code template",
    description: "Portable Code template",
    category: "Code",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "code",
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
      codeTemplatePackages: [codeTemplatePackage(withSource)]
    },
    inputs: withSource ? [{
      id: "region",
      label: "Region",
      type: "string",
      required: true
    }] : [],
    changelog: []
  };
  value.resourceManifest = marketplaceProductResourceManifest(value);
  return value;
}

function codeTemplatePackage(withSource = false): MarketplaceCodeTemplatePackage {
  const template = listCodeRepositoryTemplates().find((candidate) => candidate.templateId === "function-typescript");
  assert.ok(template);
  const content = "repository={{REPOSITORY_RID}}\nregion={{REGION}}\n";
  return {
    templateId: template.templateId,
    kind: template.kind,
    name: template.name,
    description: template.description,
    defaultName: template.defaultName,
    languages: [...template.languages],
    capabilities: [...template.capabilities],
    tags: [...template.tags],
    ...(template.entrypoint ? { entrypoint: template.entrypoint } : {}),
    ...(withSource ? {
      source: {
        schemaVersion: 1 as const,
        files: [{
          path: "README.md",
          content,
          sha256: createHash("sha256").update(content, "utf8").digest("hex")
        }],
        templating: {
          enabled: true as const,
          parameters: { REGION: "region" }
        }
      }
    } : {})
  };
}
