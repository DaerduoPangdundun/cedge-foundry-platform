import { createHash } from "node:crypto";
import type { CodeBuildRecord } from "#shared/code";
import type { LogicDraftRecord, LogicFunctionDefinition } from "#shared/logic";
import type {
  MarketplaceFunctionPackage,
  MarketplaceFunctionResolution,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import {
  createPlatformBlobStore,
  type PlatformBlobStore
} from "../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceProjectAccess,
  marketplaceProjectResourceMetadata,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";
import { readVerifiedCodeBuildBundle } from "../../code/build/code_build_artifact.js";
import { assertFunctionBuildReference } from "../../platform/logic/execution/platform_logic_isolated_execution.js";
import {
  buildLogicDraftRecord,
  publishedFunctionDefinitionFromDraft
} from "../../platform/logic/functions/platform_logic_function_model.js";
import { immutableFunctionVersionWriteOperation } from "../../platform/logic/functions/platform_logic_function_versions.js";
import {
  marketplaceFunctionArtifactIssues,
  marketplaceFunctionPackageIssues
} from "../packages/marketplace_function_package.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";

export interface MarketplaceFunctionResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  logic?: Pick<PlatformLogicService, "getDraft">;
  logicProjects?: PlatformProjectService;
}

export interface MarketplaceFunctionResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  stagedArtifacts: MarketplaceFunctionStagedArtifact[];
  resourceStates: ReadonlyMap<string, {
    status: "resolved" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export interface MarketplaceFunctionStagedArtifact {
  blobRef: string;
  buildId: string;
}

export function marketplaceFunctionResources(product: MarketplaceProduct): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "function" && resource.strategy === "function_resolution"
  );
}

export async function preflightMarketplaceFunctionResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceFunctionResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceFunctionResources(product);
  if (!resources.length) return [];
  if (
    !context.logic
    || !context.logicProjects?.getProject
    || !context.logicProjects.getResource
    || !context.logicProjects.getResourceCreateOperations
  ) {
    return [{
      code: "function_registry_unavailable",
      message: "Marketplace Function resources require the tenant-scoped Logic and project resource services."
    }];
  }

  const packages = new Map(
    (product.content.functions ?? []).map((packaged) => [packaged.definition.id, packaged])
  );
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  for (const resource of resources) {
    const packaged = packages.get(resource.resourceId);
    if (!packaged) {
      issues.push(functionIssue(
        "function_artifact_invalid",
        `Marketplace Function resource '${resource.resourceId}' has no packaged Function definition.`,
        resource
      ));
      continue;
    }
    const packageIssues = [
      ...marketplaceFunctionPackageIssues(packaged),
      ...marketplaceFunctionArtifactIssues(packaged)
    ];
    if (packageIssues.length) {
      issues.push(functionIssue(
        "function_artifact_invalid",
        packageIssues.join(" "),
        resource
      ));
      continue;
    }
    try {
      await context.logicProjects.getProject(projectId, {
        ...tenant,
        ...marketplaceProjectAccess(context)
      });
      if (!installationId) continue;
      const target = marketplaceFunctionTargetIdentity(installationId, projectId, resource, tenant);
      const existingResource = await readProjectResource(
        context.logicProjects,
        projectId,
        target.resourceId,
        tenant,
        context
      );
      if (existingResource && !ownsProjectResource(existingResource, product, resource, installationId)) {
        issues.push(functionIssue(
          "function_resource_conflict",
          `Marketplace Function target resource '${target.resourceId}' already exists with different ownership or type.`,
          resource
        ));
        continue;
      }
      const existingDraft = await context.logic.getDraft(target.resourceId, {
        ...tenant,
        ...marketplaceProjectAccess(context),
        projectId,
        resourceId: target.resourceId,
        resourceType: "runtime-logic"
      });
      if (existingDraft && !sameFunctionDraftIdentity(existingDraft, packaged.definition, projectId, target.resourceId)) {
        issues.push(functionIssue(
          "function_resource_conflict",
          `Marketplace Function target draft '${target.resourceId}' already contains a different immutable definition.`,
          resource
        ));
      }
    } catch (error) {
      issues.push(functionIssue(
        "function_registry_unavailable",
        `The target project Logic or project resource service could not be read: ${errorMessage(error)}`,
        resource
      ));
    }
  }
  return issues;
}

export async function prepareMarketplaceFunctionResourceInstallation(
  appRoot: string,
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceFunctionResourceRuntimeContext,
  functionResolutions: readonly MarketplaceFunctionResolution[]
): Promise<MarketplaceFunctionResourceInstallationPlan> {
  const resources = marketplaceFunctionResources(product);
  if (!resources.length) return { operations: [], stagedArtifacts: [], resourceStates: new Map() };
  if (!context.logic || !context.logicProjects) {
    throw new Error(
      "Marketplace Function resources require the tenant-scoped Logic and project resource services."
    );
  }
  if (!persistence.code || !persistence.logicDrafts) {
    throw new Error(
      "Marketplace Function resources require Code Build and Logic draft persistence."
    );
  }

  const namespace = persistenceNamespace(storage.namespace);
  const packages = new Map(
    (product.content.functions ?? []).map((packaged) => [packaged.definition.id, packaged])
  );
  const resolutions = new Map(
    functionResolutions.map((resolution) => [resolution.packagedFunctionId, resolution])
  );
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "resolved" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  const preparedBuilds = new Map<string, CodeBuildRecord>();
  const blobStore = createPlatformBlobStore(appRoot, storage);
  const stagedArtifacts: MarketplaceFunctionStagedArtifact[] = [];

  try {
  for (const resource of resources) {
    const packaged = packages.get(resource.resourceId);
    const resolution = resolutions.get(resource.resourceId);
    if (!packaged || !resolution) {
      throw new Error(`Marketplace Function resource '${resource.resourceId}' is not fully resolved.`);
    }
    const packageIssues = [
      ...marketplaceFunctionPackageIssues(packaged),
      ...marketplaceFunctionArtifactIssues(packaged)
    ];
    if (packageIssues.length) {
      throw new Error(packageIssues.join(" "));
    }

    const target = marketplaceFunctionTargetIdentity(installationId, projectId, resource, tenant);
    const existingResource = await readProjectResource(
      context.logicProjects,
      projectId,
      target.resourceId,
      tenant,
      context,
      actor
    );
    if (existingResource && !ownsProjectResource(existingResource, product, resource, installationId)) {
      throw new Error(
        `Marketplace Function target resource '${target.resourceId}' already exists with different ownership or type.`
      );
    }
    const existingDraft = await context.logic.getDraft(target.resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context),
      projectId,
      resourceId: target.resourceId,
      resourceType: "runtime-logic"
    });
    if (existingDraft && !sameFunctionDraftIdentity(existingDraft, packaged.definition, projectId, target.resourceId)) {
      throw new Error(
        `Marketplace Function target draft '${target.resourceId}' already contains a different immutable definition.`
      );
    }

    const sourceDefinition = functionDefinitionForInstallation(packaged.definition, resolution, product, projectId, target.resourceId);
    let build = preparedBuilds.get(sourceDefinition.source!.artifact!.buildId)
      ?? await persistence.code.getBuild(namespace, sourceDefinition.source!.artifact!.buildId, tenant);
    if (build) {
      assertFunctionBuildReference(sourceDefinition, build);
      await assertVerifiedBundle(build, sourceDefinition, blobStore);
    } else {
      build = await importFunctionBuild(
        blobStore,
        packaged,
        sourceDefinition,
        product,
        installationId,
        actor,
        marketplaceFunctionArtifactCollection(installationId),
        context
      );
      stagedArtifacts.push({
        blobRef: build.artifact!.artifactRef,
        buildId: build.buildId
      });
      operations.push({
        kind: "code.build.upsert",
        namespace,
        ...tenant,
        build
      });
    }
    preparedBuilds.set(build.buildId, build);
    assertFunctionBuildReference(sourceDefinition, build);

    const metadata = functionProjectResourceMetadata(product, resource, installationId, resolution, packaged);
    if (existingResource) {
      if (!context.logicProjects.getResourceUpdateOperations) {
        throw new Error("Marketplace Function project resource update persistence is unavailable.");
      }
      const updated = await context.logicProjects.getResourceUpdateOperations(
        projectId,
        target.resourceId,
        {
          name: resource.label,
          kind: "workspace",
          resourceType: "runtime-logic",
          icon: "function",
          status: "active",
          section: "aipLogic",
          tags: ["aip-logic", "marketplace"],
          metadata,
          expectedUpdatedAt: existingResource.updatedAt,
          ...marketplaceProjectAccess(context),
          actor: context.projectAccess?.actor ?? actor,
          ...tenant
        }
      );
      operations.push(...updated.operations);
    } else {
      if (!context.logicProjects.getResourceCreateOperations) {
        throw new Error("Marketplace Function project resource creation persistence is unavailable.");
      }
      const created = await context.logicProjects.getResourceCreateOperations(
        projectId,
        {
          resourceId: target.resourceId,
          name: resource.label,
          kind: "workspace",
          resourceType: "runtime-logic",
          icon: "function",
          status: "active",
          section: "aipLogic",
          tags: ["aip-logic", "marketplace"],
          metadata,
          ...marketplaceProjectAccess(context),
          actor: context.projectAccess?.actor ?? actor,
          ...tenant
        }
      );
      operations.push(...created.operations);
    }

    const draft = draftForInstallation(
      packaged,
      sourceDefinition,
      resolution,
      product,
      projectId,
      target.resourceId,
      actor,
      existingDraft
    );
    const publishedDefinition = publishedFunctionDefinitionFromDraft(draft);
    operations.push(await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      publishedDefinition,
      draft.publishedAt ?? draft.updatedAt,
      draft.publishedBy ?? actor,
      tenant
    ));
    operations.push({
      kind: "logic-draft.upsert",
      namespace,
      ...tenant,
      draft
    });
    operations.push({
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: "logic",
        eventType: existingDraft ? "logic.draft.marketplace_reused" : "logic.draft.marketplace_materialized",
        recordId: draft.draftId,
        payload: {
          draftId: draft.draftId,
          functionId: publishedDefinition.id,
          packagedFunctionId: resource.resourceId,
          projectId,
          resourceId: target.resourceId,
          resourceType: "runtime-logic",
          installationId,
          productId: product.productId,
          productVersion: product.version,
          buildId: build.buildId,
          artifactSha256: build.artifact?.sha256,
          updatedBy: actor,
          updatedAt: draft.updatedAt
        }
      }
    });
    resourceStates.set(marketplaceResourceKey(resource.kind, resource.resourceId), {
      status: "resolved",
      resolvedResourceId: target.resourceId,
      reason: existingDraft
        ? "The target-project Logic draft and immutable Function version were reconciled idempotently."
        : "The target-project Logic draft and immutable Function version were materialized from the Marketplace package."
    });
  }

  return { operations, stagedArtifacts, resourceStates };
  } catch (error) {
    await rollbackMarketplaceFunctionStagedArtifacts(
      appRoot,
      stagedArtifacts,
      storage,
      persistence,
      tenant
    );
    throw error;
  }
}

/**
 * Delete an installation-owned immutable Blob only after proving that its
 * Code Build reference was not committed. A lost commit acknowledgement is
 * therefore never turned into destructive compensation.
 */
export async function rollbackMarketplaceFunctionStagedArtifacts(
  appRoot: string,
  artifacts: readonly MarketplaceFunctionStagedArtifact[],
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope
): Promise<string[]> {
  if (!artifacts.length) return [];
  if (!persistence.code) {
    throw new Error("Marketplace Function artifact rollback requires Code Build persistence.");
  }
  const blobStore = createPlatformBlobStore(appRoot, storage);
  const namespace = persistenceNamespace(storage.namespace);
  const deleted: string[] = [];
  for (const artifact of uniqueStagedArtifacts(artifacts)) {
    const committed = await persistence.code.getBuild(namespace, artifact.buildId, tenant);
    if (committed?.artifact?.artifactRef === artifact.blobRef) continue;
    if (await blobStore.delete(artifact.blobRef)) deleted.push(artifact.blobRef);
  }
  return deleted;
}

export function marketplaceFunctionResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-function-resource-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export function marketplaceFunctionTargetIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { functionId: string; resourceId: string } {
  const digest = createHash("sha256")
    .update(JSON.stringify([
      "marketplace-function-target",
      tenant.organizationId ?? "",
      tenant.spaceId ?? "",
      projectId,
      installationId,
      resource.kind,
      resource.resourceId
    ]))
    .digest("hex")
    .slice(0, 40);
  const id = `marketplace-function-${digest}`;
  return { functionId: id, resourceId: id };
}

function functionDefinitionForInstallation(
  definition: LogicFunctionDefinition,
  resolution: MarketplaceFunctionResolution,
  product: MarketplaceProduct,
  projectId: string,
  resourceId: string
): LogicFunctionDefinition {
  return {
    ...definition,
    version: resolution.version,
    tags: [...new Set([...definition.tags, "marketplace", `marketplace:${product.productId}`])],
    projectBinding: {
      projectId,
      resourceId,
      resourceType: "runtime-logic"
    },
    updatedAt: new Date().toISOString()
  };
}

function draftForInstallation(
  packaged: MarketplaceFunctionPackage,
  definition: LogicFunctionDefinition,
  resolution: MarketplaceFunctionResolution,
  product: MarketplaceProduct,
  projectId: string,
  resourceId: string,
  actor: string,
  existing: LogicDraftRecord | null
): LogicDraftRecord {
  const samePublishedDraft = existing
    && existing.status === "publish_ready"
    && existing.definition.version === definition.version
    && existing.definition.source?.artifact?.artifactSha256 === definition.source?.artifact?.artifactSha256
    && existing.publishedFunctionId === resolution.installedFunctionId
    && existing.projectId === projectId
    && existing.resourceId === resourceId;
  if (samePublishedDraft) return existing;
  const draft = buildLogicDraftRecord({
    draftId: resourceId,
    projectId,
    resourceId,
    status: "publish_ready",
    title: packaged.definition.title,
    definition,
    validationProblems: [],
    actor
  }, existing, actor);
  if (draft.status !== "publish_ready") {
    throw new Error(
      `Marketplace Function '${packaged.definition.id}' could not be materialized as publish-ready: ${draft.validationProblems.map((problem) => problem.message).join("; ")}`
    );
  }
  return {
    ...draft,
    publishedFunctionId: resolution.installedFunctionId,
    definition: {
      ...draft.definition,
      tags: [...new Set([...draft.definition.tags, "marketplace", `marketplace:${product.productId}`])]
    }
  };
}

async function importFunctionBuild(
  blobStore: PlatformBlobStore,
  packaged: MarketplaceFunctionPackage,
  definition: LogicFunctionDefinition,
  product: MarketplaceProduct,
  installationId: string,
  actor: string,
  collection: string,
  context: MarketplaceFunctionResourceRuntimeContext
): Promise<CodeBuildRecord> {
  const content = Buffer.from(packaged.artifact.contentBase64, "base64");
  const blob = await blobStore.write({
    collection,
    content,
    fileName: `${packaged.artifact.metadata.sha256}.code-build.v1.json.gz`,
    mediaType: packaged.artifact.metadata.mediaType,
    metadata: marketplaceProjectResourceMetadata(context, {
      marketplaceInstallationId: installationId,
      marketplaceProductId: product.productId,
      marketplaceProductVersion: product.version,
      sourceRepositoryId: definition.source?.repositoryId
    })
  });
  const artifact = {
    ...packaged.artifact.metadata,
    artifactRef: blob.blobRef
  };
  const bundle = await assertVerifiedBundle({
    buildId: definition.source!.artifact!.buildId,
    repoId: definition.source!.repositoryId!,
    branch: "",
    status: "succeeded",
    requestedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    requestedBy: actor,
    durationMs: 0,
    summary: emptyBuildSummary(),
    diagnostics: [],
    transforms: [],
    lineage: emptyLineage(definition.source!.repositoryId!),
    logs: [],
    artifact
  }, definition, blobStore);
  const now = new Date().toISOString();
  return {
    buildId: definition.source!.artifact!.buildId,
    repoId: definition.source!.repositoryId!,
    branch: bundle.branch,
    status: "succeeded",
    requestedAt: now,
    completedAt: now,
    requestedBy: actor,
    durationMs: 0,
    summary: {
      filesChecked: bundle.files.length,
      transforms: 0,
      inputs: 0,
      outputs: 0,
      diagnostics: 0,
      errors: 0,
      warnings: 0
    },
    diagnostics: [],
    transforms: [],
    lineage: emptyLineage(definition.source!.repositoryId!),
    logs: [
      `Marketplace imported immutable Code Build artifact ${artifact.sha256}.`
    ],
    artifact
  };
}

function marketplaceFunctionArtifactCollection(installationId: string): string {
  const owner = createHash("sha256").update(installationId).digest("hex").slice(0, 24);
  return `marketplace-function-${owner}`;
}

function uniqueStagedArtifacts(
  artifacts: readonly MarketplaceFunctionStagedArtifact[]
): MarketplaceFunctionStagedArtifact[] {
  return [...new Map(artifacts.map((artifact) => [artifact.blobRef, artifact])).values()];
}

async function assertVerifiedBundle(
  build: CodeBuildRecord,
  definition: LogicFunctionDefinition,
  blobStore: PlatformBlobStore
) {
  if (!build.artifact) throw new Error(`Code Build '${build.buildId}' has no immutable artifact.`);
  const bundle = await readVerifiedCodeBuildBundle(build.artifact, blobStore);
  if (bundle.repoId !== definition.source?.repositoryId) {
    throw new Error(`Code Build '${build.buildId}' belongs to a different Code Repository.`);
  }
  if (!bundle.entrypoints.includes(definition.source?.artifact?.entrypoint ?? "")) {
    throw new Error(`Code Build '${build.buildId}' does not contain the Function entrypoint.`);
  }
  return bundle;
}

function functionProjectResourceMetadata(
  product: MarketplaceProduct,
  resource: MarketplaceProductResource,
  installationId: string,
  resolution: MarketplaceFunctionResolution,
  packaged: MarketplaceFunctionPackage
): Record<string, unknown> {
  return {
    artifactType: "aip-logic",
    marketplaceInstallationId: installationId,
    marketplaceProductId: product.productId,
    marketplaceProductVersion: product.version,
    marketplaceResourceKind: resource.kind,
    marketplaceSourceResourceId: resource.resourceId,
    definitionId: packaged.definition.id,
    publishedFunctionId: resolution.installedFunctionId,
    sourceArtifactSha256: resolution.artifactSha256
  };
}

function ownsProjectResource(
  resource: { resourceType: string; metadata?: Record<string, unknown> },
  product: MarketplaceProduct,
  source: MarketplaceProductResource,
  installationId: string
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.resourceType === "runtime-logic"
    && metadata.artifactType === "aip-logic"
    && metadata.marketplaceInstallationId === installationId
    && metadata.marketplaceProductId === product.productId
    && metadata.marketplaceResourceKind === source.kind
    && metadata.marketplaceSourceResourceId === source.resourceId;
}

function sameFunctionDraftIdentity(
  draft: LogicDraftRecord,
  definition: LogicFunctionDefinition,
  projectId: string,
  resourceId: string
): boolean {
  return draft.projectId === projectId
    && draft.resourceId === resourceId
    && draft.definition.id === definition.id
    && draft.definition.source?.repositoryId === definition.source?.repositoryId
    && draft.definition.source?.artifact?.buildId === definition.source?.artifact?.buildId
    && draft.definition.source?.artifact?.artifactSha256 === definition.source?.artifact?.artifactSha256;
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceFunctionResourceRuntimeContext,
  actor = "marketplace"
) {
  if (!projects.getResource) return null;
  try {
    const response = await projects.getResource(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context),
      actor: context.projectAccess?.actor ?? actor,
    });
    return response.resource;
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
    if (status === 404 || status === 410) return null;
    throw error;
  }
}

function functionIssue(
  code: "function_registry_unavailable" | "function_resource_conflict" | "function_artifact_invalid",
  message: string,
  resource: MarketplaceProductResource
): MarketplaceInstallationPreflightIssue {
  return {
    code,
    message,
    inputId: resource.resourceId
  };
}

function emptyBuildSummary(): CodeBuildRecord["summary"] {
  return {
    filesChecked: 0,
    transforms: 0,
    inputs: 0,
    outputs: 0,
    diagnostics: 0,
    errors: 0,
    warnings: 0
  };
}

function emptyLineage(repoId: string): CodeBuildRecord["lineage"] {
  return {
    repoId,
    generatedAt: new Date().toISOString(),
    transforms: [],
    nodes: [],
    edges: [],
    diagnostics: []
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
