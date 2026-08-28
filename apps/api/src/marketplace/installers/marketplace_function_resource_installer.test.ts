import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { createStaticLogicService } from "../../platform/logic/platform_logic.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { resourceWriteOperations } from "../../platform/projects/platform_projects_helpers.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  installMarketplaceProduct,
  reconcileMarketplaceInstallation
} from "../core/marketplace.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import {
  marketplaceFunctionTargetIdentity,
  prepareMarketplaceFunctionResourceInstallation,
  preflightMarketplaceFunctionResources,
  rollbackMarketplaceFunctionStagedArtifacts
} from "./marketplace_function_resource_installer.js";

const tenant = { organizationId: "org-function", spaceId: "space-function" };
const projectId = "project-function";
const installationId = "marketplace-install-function-0001";

test("materializes a Marketplace Function package into a verified Code Build and Logic draft atomically", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-function-resource-"));
  const persistence = createMemoryPlatformPersistence();
  const resources = new Map<string, PlatformProjectResourceRecord>();
  const projects = projectService(resources);
  const product = marketplaceProduct();
  const context = {
    logic: { getDraft: async () => null },
    logicProjects: projects,
    ...marketplaceTestRuntimeProjectAccess()
  };
  try {
    assert.deepEqual(
      await preflightMarketplaceFunctionResources(product, projectId, installationId, context, tenant),
      []
    );
    const resolution = {
      packagedFunctionId: "shipment.score",
      installedFunctionId: "ri.cedgeco.main.logic-function.5ddf92a2-e3c7-467e-a503-b80b7b834588",
      version: "1.0.0",
      versionMode: "stable" as const,
      artifactSha256: product.content.functions![0]!.artifact.metadata.sha256,
      customAliases: {},
      sourceAliases: {}
    };
    const plan = await prepareMarketplaceFunctionResourceInstallation(
      appRoot,
      product,
      installationId,
      projectId,
      "marketplace-installer",
      {},
      persistence,
      tenant,
      context,
      [resolution]
    );
    assert.equal(plan.operations.some((operation) => operation.kind === "code.build.upsert"), true);
    assert.equal(plan.operations.some((operation) => operation.kind === "logic-draft.upsert"), true);
    assert.equal(plan.operations.some((operation) => operation.kind === "logic-function-version.publish"), true);
    assert.equal(plan.operations.some((operation) => operation.kind === "project-resource.upsert"), true);
    assert.equal(plan.stagedArtifacts.length, 1);
    assert.match(plan.stagedArtifacts[0]!.blobRef, /marketplace-function-[a-f0-9]{24}/);

    await persistence.writeBatch(plan.operations);
    const build = await persistence.code!.getBuild(
      persistenceNamespace(),
      "build-shipment-score",
      tenant
    );
    assert.equal(build?.status, "succeeded");
    assert.equal(build?.artifact?.sha256, resolution.artifactSha256);

    const target = marketplaceFunctionTargetIdentity(
      installationId,
      projectId,
      product.resourceManifest!.resources[0]!,
      tenant
    );
    const draft = await persistence.logicDrafts!.getDraft(
      persistenceNamespace(),
      target.resourceId,
      tenant
    );
    assert.equal(draft?.status, "publish_ready");
    assert.equal(draft?.publishedFunctionId, resolution.installedFunctionId);
    assert.equal(draft?.projectId, projectId);
    assert.equal(draft?.resourceId, target.resourceId);
    assert.deepEqual(
      plan.resourceStates.get("function:shipment.score"),
      {
        status: "resolved",
        resolvedResourceId: target.resourceId,
        reason: "The target-project Logic draft and immutable Function version were materialized from the Marketplace package."
      }
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("removes an uncommitted installation-owned Function artifact without deleting a committed one", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-function-rollback-"));
  const persistence = createMemoryPlatformPersistence();
  const product = marketplaceProduct();
  const resolution = {
    packagedFunctionId: "shipment.score",
    installedFunctionId: "ri.cedgeco.main.logic-function.5ddf92a2-e3c7-467e-a503-b80b7b834588",
    version: "1.0.0",
    versionMode: "stable" as const,
    artifactSha256: product.content.functions![0]!.artifact.metadata.sha256,
    customAliases: {},
    sourceAliases: {}
  };
  try {
    const plan = await prepareMarketplaceFunctionResourceInstallation(
      appRoot,
      product,
      installationId,
      projectId,
      "marketplace-installer",
      {},
      persistence,
      tenant,
      {
        logic: { getDraft: async () => null },
        logicProjects: projectService(new Map()),
        ...marketplaceTestRuntimeProjectAccess()
      },
      [resolution]
    );
    const artifact = plan.stagedArtifacts[0]!;
    const blobStore = createPlatformBlobStore(appRoot);
    assert.ok((await blobStore.read(artifact.blobRef)).length > 0);

    assert.deepEqual(
      await rollbackMarketplaceFunctionStagedArtifacts(
        appRoot, plan.stagedArtifacts, {}, persistence, tenant
      ),
      [artifact.blobRef]
    );
    await assert.rejects(blobStore.read(artifact.blobRef));

    const committedPlan = await prepareMarketplaceFunctionResourceInstallation(
      appRoot,
      product,
      installationId,
      projectId,
      "marketplace-installer",
      {},
      persistence,
      tenant,
      {
        logic: { getDraft: async () => null },
        logicProjects: projectService(new Map()),
        ...marketplaceTestRuntimeProjectAccess()
      },
      [resolution]
    );
    await persistence.writeBatch(committedPlan.operations);
    assert.deepEqual(
      await rollbackMarketplaceFunctionStagedArtifacts(
        appRoot, committedPlan.stagedArtifacts, {}, persistence, tenant
      ),
      []
    );
    assert.ok((await blobStore.read(committedPlan.stagedArtifacts[0]!.blobRef)).length > 0);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("reuses an interrupted Function artifact stage and protects it after the retry commits", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-function-replay-"));
  const persistence = createMemoryPlatformPersistence();
  const product = marketplaceProduct();
  const resolution = {
    packagedFunctionId: "shipment.score",
    installedFunctionId: "ri.cedgeco.main.logic-function.5ddf92a2-e3c7-467e-a503-b80b7b834588",
    version: "1.0.0",
    versionMode: "stable" as const,
    artifactSha256: product.content.functions![0]!.artifact.metadata.sha256,
    customAliases: {},
    sourceAliases: {}
  };
  try {
    const interrupted = await prepareMarketplaceFunctionResourceInstallation(
      appRoot,
      product,
      installationId,
      projectId,
      "marketplace-installer",
      {},
      persistence,
      tenant,
      {
        logic: { getDraft: async () => null },
        logicProjects: projectService(new Map()),
        ...marketplaceTestRuntimeProjectAccess()
      },
      [resolution]
    );
    const replayed = await prepareMarketplaceFunctionResourceInstallation(
      appRoot,
      product,
      installationId,
      projectId,
      "marketplace-installer",
      {},
      persistence,
      tenant,
      {
        logic: { getDraft: async () => null },
        logicProjects: projectService(new Map()),
        ...marketplaceTestRuntimeProjectAccess()
      },
      [resolution]
    );

    assert.equal(replayed.stagedArtifacts[0]?.blobRef, interrupted.stagedArtifacts[0]?.blobRef);
    await persistence.writeBatch(replayed.operations);
    assert.deepEqual(
      await rollbackMarketplaceFunctionStagedArtifacts(
        appRoot, interrupted.stagedArtifacts, {}, persistence, tenant
      ),
      []
    );
    const blobs = await createPlatformBlobStore(appRoot).list();
    assert.equal(blobs.length, 1);
    assert.equal(blobs[0]?.blobRef, interrupted.stagedArtifacts[0]?.blobRef);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("fails closed when a Marketplace Function package is not a readable Code Build bundle", async () => {
  const invalid = structuredClone(marketplaceProduct());
  invalid.content.functions![0]!.artifact.contentBase64 = Buffer.from("not-a-gzip-bundle").toString("base64");
  const issues = await preflightMarketplaceFunctionResources(
    invalid,
    projectId,
    installationId,
    {
      logic: { getDraft: async () => null },
      logicProjects: projectService(new Map())
    },
    tenant
  );
  assert.equal(issues[0]?.code, "function_artifact_invalid");
});

test("runs a Function package through Marketplace review, reconciliation, and uninstall preview", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-function-lifecycle-"));
  const storage = { namespace: "marketplace-function-lifecycle" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(appRoot, storage, persistence);
    const project = (await projects.createProject({
      name: "Function target",
      actor: "installer",
      ...tenant
    })).project;
    assert.ok(project);
    const logic = createStaticLogicService({
      appRoot,
      storage,
      projects,
      version: "marketplace-function-lifecycle-v1",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      persistence
    });
    const context = { logic, logicProjects: projects, ...marketplaceTestRuntimeProjectAccess() };
    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [marketplaceProduct()] },
      {
        idempotencyKey: "marketplace-function-lifecycle-0001",
        productId: "shipment-function-package",
        version: "1.0.0",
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
      installed.installation.resourceStates?.find((state) => state.kind === "function")?.status,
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
      { stores: [], products: [marketplaceProduct()] },
      installed.installation.installationId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(reconciled.installation.status, "installed");
    assert.equal(reconciled.installation.resourceTransaction?.status, "committed");
    assert.equal(reconciled.installation.resourceTransaction?.externalArtifacts?.[0]?.status, "referenced");
    const functionState = reconciled.installation.resourceStates?.find((state) => state.kind === "function");
    assert.equal(functionState?.status, "resolved");
    assert.ok(functionState?.resolvedResourceId);
    assert.equal(
      (await persistence.projectResources!.getResource(
        persistenceNamespace(storage.namespace),
        project.projectId,
        functionState!.resolvedResourceId!,
        tenant
      ))?.resourceType,
      "runtime-logic"
    );
    assert.equal(
      (await logic.getDraft(functionState!.resolvedResourceId!, {
        ...tenant,
        projectId: project.projectId,
        resourceId: functionState!.resolvedResourceId!,
        resourceType: "runtime-logic"
      }))?.status,
      "publish_ready"
    );

    const uninstallResources = marketplaceOwnedUninstallResources(
      reconciled.installation,
      [await getFoundryConfigDraft(
        appRoot,
        workspaceDraft.draftId,
        storage,
        persistence,
        { ...tenant, projectId: project.projectId }
      )],
      marketplaceProduct()
    );
    assert.deepEqual(
      uninstallResources.find((resource) => resource.kind === "function"),
      {
        kind: "function",
        resourceId: functionState!.resolvedResourceId,
        resourceName: "Shipment score",
        status: "pending"
      }
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function marketplaceProduct(): MarketplaceProduct {
  const sourceContent = "module.exports = {};";
  const sourceSha256 = createHash("sha256").update(sourceContent).digest("hex");
  const sourceDigest = "b".repeat(64);
  const bundle = {
    formatVersion: 1 as const,
    repoId: "repository-shipment",
    branch: "main",
    sourceDigest,
    files: [{
      path: "main.js",
      language: "javascript" as const,
      content: sourceContent,
      sourceSha256
    }],
    entrypoints: ["main.js"]
  };
  const bytes = gzipSync(JSON.stringify(bundle));
  const artifactSha256 = createHash("sha256").update(bytes).digest("hex");
  const definition: LogicFunctionDefinition = {
    id: "shipment.score",
    familyId: "shipment.score",
    title: { default: "Shipment score" },
    description: { default: "Scores a shipment." },
    version: "1.0.0",
    status: "stable",
    source: {
      kind: "code_repository",
      repositoryId: "repository-shipment",
      language: "typescript",
      artifact: {
        buildId: "build-shipment-score",
        artifactSha256,
        entrypoint: "main.js"
      }
    },
    inputs: [],
    outputs: [{
      id: "score",
      label: { default: "Score" },
      type: "integer",
      required: true
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: true
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z"
  };
  return {
    productId: "shipment-function-package",
    storeId: "local",
    name: "Shipment Function package",
    summary: "Shipment Function package",
    description: "Portable Function package for shipment scoring.",
    category: "operations",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "function",
    tags: ["function"],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "tester",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      functions: [{
        definition,
        versionMode: "stable",
        includeSourceCode: true,
        artifact: {
          metadata: {
            formatVersion: 1,
            artifactRef: "package://shipment-score",
            sha256: artifactSha256,
            sourceDigest,
            sizeBytes: bytes.length,
            mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
            files: 1,
            compiledFiles: 1,
            entrypoints: ["main.js"],
            languages: ["javascript"],
            publishedAt: "2026-08-07T00:00:00.000Z"
          },
          contentBase64: bytes.toString("base64")
        }
      }]
    },
    resourceManifest: {
      schemaVersion: 1,
      resources: [{
        kind: "function",
        resourceId: "shipment.score",
        label: "Shipment score",
        required: true,
        strategy: "function_resolution",
        dependencies: []
      }]
    },
    inputs: [],
    changelog: []
  };
}

function projectService(resources: Map<string, PlatformProjectResourceRecord>): PlatformProjectService {
  return {
    getProject: async () => ({
      ok: true,
      generatedAt: new Date().toISOString(),
      project: {} as never
    }),
    getResource: async (_projectId: string, resourceId: string) => {
      const resource = resources.get(resourceId);
      if (!resource) {
        const error = Object.assign(new Error("resource not found"), { status: 404 });
        throw error;
      }
      return { ok: true, generatedAt: new Date().toISOString(), resource };
    },
    getResourceCreateOperations: async (
      _projectId: string,
      request: { resourceId?: string; name?: string; actor?: string; metadata?: unknown }
    ) => {
      const at = new Date().toISOString();
      const resource: PlatformProjectResourceRecord = {
        resourceId: request.resourceId!,
        projectId,
        name: request.name!,
        kind: "workspace",
        resourceType: "runtime-logic",
        status: "active",
        icon: "function",
        createdAt: at,
        createdBy: request.actor!,
        updatedAt: at,
        updatedBy: request.actor!,
        tags: ["aip-logic", "marketplace"],
        section: "aipLogic",
        metadata: request.metadata as Record<string, unknown>
      };
      resources.set(resource.resourceId, resource);
      return {
        resource,
        operations: resourceWriteOperations(resource, "project.resource.created", {}, [], false, tenant)
      };
    },
    createResource: async () => { throw new Error("unused"); },
    updateResource: async () => { throw new Error("unused"); },
    listProjects: async () => { throw new Error("unused"); },
    listProjectMembers: async () => { throw new Error("unused"); },
    updateProjectMember: async () => { throw new Error("unused"); },
    removeProjectMember: async () => { throw new Error("unused"); },
    listResourceTypes: async () => { throw new Error("unused"); },
    listResources: async () => { throw new Error("unused"); }
  } as unknown as PlatformProjectService;
}
