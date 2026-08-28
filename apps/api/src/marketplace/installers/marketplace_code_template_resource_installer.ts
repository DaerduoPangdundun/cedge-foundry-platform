import { createHash } from "node:crypto";
import { CODE_REPOSITORY_RESOURCE_TYPE } from "#shared";
import type {
  CodeProjectContext,
  CodeRepository,
  CodeRepositorySettings,
  CodeRepositoryTemplate
} from "#shared/code";
import type {
  MarketplaceCodeTemplatePackage,
  MarketplaceInstallRequest,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformCodeService } from "../../core/runtime/platform_runtime_services.js";
import {
  assertTextFilePath,
  languageForPath,
  MAX_TEXT_FILE_BYTES,
  normalizeRepoPath
} from "../../code/providers/postgres_code_model.js";
import { findCodeRepositoryTemplate } from "../../code/repositories/repository_templates.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceInstallationParentFolderId,
  marketplaceProjectAccess,
  marketplaceProjectResourceMetadata,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import {
  MARKETPLACE_CODE_TEMPLATE_REGISTRY_VERSION,
  MARKETPLACE_CODE_TEMPLATE_SOURCE_VERSION,
  marketplaceCodeTemplateParameters,
  marketplaceCodeTemplatePackageIssues,
  marketplaceCodeTemplatePackages
} from "../packages/marketplace_code_template_package.js";

export const CODE_TEMPLATE_RESOURCE_TYPE = CODE_REPOSITORY_RESOURCE_TYPE;
const CODE_TEMPLATE_RESOURCE_PREFIX = "marketplace-code-";

export interface MarketplaceCodeTemplateResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  code?: Pick<PlatformCodeService, "forTenant">;
  codeProjects?: PlatformProjectService;
  /** Values resolved from an installation-owned linked Developer Application. */
  codeTemplateApplicationParameters?: Partial<Record<
    "APPLICATION_CLIENT_ID" | "APPLICATION_PACKAGE_NAME" | "APPLICATION_RID",
    string
  >>;
}

export interface MarketplaceCodeTemplateResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceCodeTemplateResources(
  product: MarketplaceProduct
): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "code_template"
    && resource.strategy === "code_repository_template_registry"
    && (
      resource.source?.version === MARKETPLACE_CODE_TEMPLATE_REGISTRY_VERSION
      || resource.source?.version === MARKETPLACE_CODE_TEMPLATE_SOURCE_VERSION
    )
  );
}

export function marketplaceCodeTemplateResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-code-template-resource-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export async function preflightMarketplaceCodeTemplateResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  request: MarketplaceInstallRequest,
  context: MarketplaceCodeTemplateResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceCodeTemplateResources(product);
  if (!resources.length) return [];
  if (!context.code || !context.codeProjects?.getResourceCreateOperations) {
    return [{
      code: "code_template_registry_unavailable",
      message: "Portable Code templates require the Code template registry and project resource services."
    }];
  }

  const packages = new Map(
    marketplaceCodeTemplatePackages(product.content).map((packaged) => [packaged.templateId, packaged])
  );
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  try {
      const project = await targetProject(context.codeProjects, projectId, tenant, context);
    const repositories = context.code.forTenant(tenant).repositories;
    const templates = await repositories.listRepositoryTemplates();
    for (const resource of resources) {
      const packaged = packages.get(resource.resourceId);
      if (!packaged) {
        issues.push({
          code: "code_template_definition_invalid",
          message: `Marketplace Code template '${resource.resourceId}' has no portable package definition.`
        });
        continue;
      }
      const packageIssues = marketplaceCodeTemplatePackageIssues(packaged);
      if (packageIssues.length) {
        issues.push({
          code: "code_template_definition_invalid",
          message: `Marketplace Code template '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
        });
        continue;
      }
      const template = packaged.source ? undefined : matchingTemplate(templates, packaged);
      if (!packaged.source && (!template || !findCodeRepositoryTemplate(packaged.templateId, packaged.kind))) {
        issues.push({
          code: "code_template_registry_unavailable",
          message: `Target Code template registry does not expose the governed template '${packaged.templateId}' with the expected contract.`
        });
        continue;
      }
      const templatingIssues = marketplaceCodeTemplateTemplatingIssues(
        packaged,
        request.installationMode ?? product.installationMode ?? "production",
        request.inputValues ?? {},
        context,
        new Set(product.inputs.map((input) => input.id)),
        Boolean(product.content.developerApplicationPackages?.length)
      );
      for (const message of templatingIssues) {
        issues.push({ code: "code_template_definition_invalid", message });
      }
      if (!installationId) continue;
      const target = marketplaceCodeTemplateTargetIdentity(
        installationId,
        projectId,
        resource,
        tenant
      );
      const projectContext = codeProjectContext(project, context, packaged.templateId);
      const existingRepo = await readRepository(repositories, target.resourceId, projectContext);
      if (existingRepo && !ownsMarketplaceCodeTemplateRepository(
        existingRepo,
        installationId,
        projectId,
        target.resourceId,
        packaged
      )) {
        issues.push({
          code: "code_template_resource_conflict",
          message: `Marketplace Code template '${resource.resourceId}' collides with an existing target repository.`
        });
      }
      const existingResource = await readProjectResource(
        context.codeProjects,
        projectId,
        target.resourceId,
        tenant,
        context
      );
      if (existingResource && !ownsMarketplaceCodeTemplateProjectResource(existingResource, installationId, packaged)) {
        issues.push({
          code: "code_template_resource_conflict",
          message: `Marketplace Code template '${resource.resourceId}' collides with an existing target project resource.`
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "code_template_registry_unavailable",
      message: `The target Code template or project resource service could not be read: ${errorMessage(error)}`
    });
  }
  return issues;
}

export async function prepareMarketplaceCodeTemplateResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceCodeTemplateResourceRuntimeContext,
  installationMode: MarketplaceInstallRequest["installationMode"] = product.installationMode ?? "production",
  inputValues: Record<string, string> = {}
): Promise<MarketplaceCodeTemplateResourceInstallationPlan> {
  const resources = marketplaceCodeTemplateResources(product);
  if (!resources.length) return { operations: [], resourceStates: new Map() };
  if (!context.code || !context.codeProjects?.getResourceCreateOperations) {
    throw new Error("Portable Code templates require the Code template registry and project resource services.");
  }

  const project = await targetProject(context.codeProjects, projectId, tenant, context);
  const repositories = context.code.forTenant(tenant).repositories;
  const templates = await repositories.listRepositoryTemplates();
  const packages = new Map(
    marketplaceCodeTemplatePackages(product.content).map((packaged) => [packaged.templateId, packaged])
  );
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  const namespace = persistenceNamespace(storage.namespace);

  for (const resource of resources) {
    const resourceKey = marketplaceResourceKey(resource.kind, resource.resourceId);
    const packaged = packages.get(resource.resourceId);
    if (!packaged) {
      resourceStates.set(resourceKey, {
        status: "failed",
        reason: "Portable Code template package is missing."
      });
      continue;
    }
    const projectContext = codeProjectContext(project, context, packaged.templateId);
    const packageIssues = marketplaceCodeTemplatePackageIssues(packaged);
    const template = packaged.source ? undefined : matchingTemplate(templates, packaged);
    const definition = packaged.source ? undefined : findCodeRepositoryTemplate(packaged.templateId, packaged.kind);
    const templatingIssues = marketplaceCodeTemplateTemplatingIssues(
      packaged,
      installationMode ?? product.installationMode ?? "production",
      inputValues,
      context,
      new Set(product.inputs.map((input) => input.id)),
      false
    );
    if (packageIssues.length || templatingIssues.length || (!packaged.source && (!template || !definition))) {
      resourceStates.set(resourceKey, {
        status: "failed",
        reason: packageIssues.length || templatingIssues.length
          ? [...packageIssues, ...templatingIssues].join("; ")
          : `Target Code template '${packaged.templateId}' is unavailable or has changed.`
      });
      continue;
    }
    const target = marketplaceCodeTemplateTargetIdentity(
      installationId,
      projectId,
      resource,
      tenant
    );
    const existingRepo = await readRepository(repositories, target.resourceId, projectContext);
    if (existingRepo && !ownsMarketplaceCodeTemplateRepository(
      existingRepo,
      installationId,
      projectId,
      target.resourceId,
      packaged
    )) {
      throw new Error(`Marketplace Code template '${resource.resourceId}' collides with an existing repository.`);
    }
    const existingResource = await readProjectResource(
      context.codeProjects,
      projectId,
      target.resourceId,
      tenant,
      context
    );
    if (existingResource && !ownsMarketplaceCodeTemplateProjectResource(existingResource, installationId, packaged)) {
      throw new Error(`Marketplace Code template '${resource.resourceId}' collides with an existing project resource.`);
    }

    const createdAt = nowIso();
    const repository = marketplaceCodeRepository(
      namespace,
      project,
      target.resourceId,
      packaged,
      installationId,
      product,
      createdAt,
      context
    );
    if (!existingRepo) {
      const files = packaged.source
        ? packaged.source.files.map((file) => ({
            path: file.path,
            content: renderMarketplaceCodeTemplate(
              file.content,
              packaged,
              repository.repoId,
              inputValues,
              context
            )
          }))
        : definition!.files({
            repoId: repository.repoId,
            repoName: repository.name,
            projectContext
          });
      operations.push(
        repositoryUpsert(repository, namespace, tenant, createdAt),
        branchUpsert(repository.repoId, namespace, tenant, createdAt, actor),
        ...files.map((file) => fileUpsert(repository.repoId, file.path, file.content, namespace, tenant, createdAt, actor))
      );
    } else if (existingRepo.status === "archived") {
      operations.push(repositoryUpsert(repository, namespace, tenant, createdAt));
    }

    const resourceRequest = {
      ...projectResourceRequest(
        repository,
        packaged,
        product,
        installationId,
        actor,
        context
      ),
      ...tenant
    };
    if (!existingResource) {
      const planned = await context.codeProjects.getResourceCreateOperations(projectId, resourceRequest);
      operations.push(...planned.operations);
    } else if (existingResource.status === "archived") {
      if (!context.codeProjects.getResourceUpdateOperations) {
        throw new Error("Atomic Code project resource reactivation is unavailable.");
      }
      const planned = await context.codeProjects.getResourceUpdateOperations(
        projectId,
        existingResource.resourceId,
        resourceRequest
      );
      operations.push(...planned.operations);
    }
    operations.push({
      kind: "event.append",
      event: {
        ...tenant,
        namespace,
        area: "code",
        eventType: "code.repository.marketplace_materialized",
        recordId: repository.repoId,
        payload: {
          repoId: repository.repoId,
          templateId: packaged.templateId,
          projectId,
          resourceId: repository.resourceId,
          installationId,
          productId: product.productId,
          version: product.version,
          actor
        }
      }
    });
    resourceStates.set(resourceKey, {
      status: "materialized",
      resolvedResourceId: repository.repoId
    });
  }
  return { operations, resourceStates };
}

function marketplaceCodeTemplateTemplatingIssues(
  packaged: MarketplaceCodeTemplatePackage,
  installationMode: string,
  inputValues: Record<string, string>,
  context: MarketplaceCodeTemplateResourceRuntimeContext,
  productInputIds: ReadonlySet<string>,
  hasLinkedDeveloperApplication: boolean
): string[] {
  if (!packaged.source?.templating?.enabled) return [];
  const issues: string[] = [];
  if (installationMode !== "bootstrap") {
    issues.push(`Code source template '${packaged.templateId}' can only be parameterized in Bootstrap mode.`);
  }
  const mappings = packaged.source.templating.parameters ?? {};
  for (const [parameter, inputId] of Object.entries(mappings)) {
    if (!productInputIds.has(inputId)) {
      issues.push(`Code source template parameter '${parameter}' maps to undeclared product input '${inputId}'.`);
    }
  }
  for (const parameter of marketplaceCodeTemplateParameters(packaged)) {
    if (parameter in mappings && !inputValues[mappings[parameter]!] && inputValues[mappings[parameter]!] !== "") {
      issues.push(`Code source template parameter '${parameter}' requires product input '${mappings[parameter]}'.`);
    }
    if (
      (parameter === "APPLICATION_CLIENT_ID" || parameter === "APPLICATION_PACKAGE_NAME" || parameter === "APPLICATION_RID")
      && !context.codeTemplateApplicationParameters?.[parameter]
      && !hasLinkedDeveloperApplication
    ) {
      issues.push(`Code source template reserved parameter '${parameter}' requires an installed linked Developer Application.`);
    }
    if (parameter === "ONTOLOGY_RID" && !context.installationTarget?.ontologyId) {
      issues.push("Code source template reserved parameter 'ONTOLOGY_RID' requires a resolved target Ontology.");
    }
  }
  return issues;
}

function renderMarketplaceCodeTemplate(
  content: string,
  packaged: MarketplaceCodeTemplatePackage,
  repositoryId: string,
  inputValues: Record<string, string>,
  context: MarketplaceCodeTemplateResourceRuntimeContext
): string {
  if (!packaged.source?.templating?.enabled) return content;
  const mappings = packaged.source.templating.parameters ?? {};
  const reserved: Record<string, string | undefined> = {
    FOUNDRY_HOSTNAME: "foundry.local",
    REPOSITORY_RID: repositoryId,
    ONTOLOGY_RID: context.installationTarget?.ontologyId,
    ...context.codeTemplateApplicationParameters
  };
  return content.replace(/\{\{([^{}]*)\}\}/gu, (_token, rawParameter: string) => {
    const parameter = rawParameter.trim();
    const inputId = mappings[parameter];
    const value = inputId === undefined ? reserved[parameter] : inputValues[inputId];
    if (value === undefined) throw new Error(`Code source template parameter '${parameter}' could not be resolved.`);
    return value;
  });
}

export function ownsMarketplaceCodeTemplateRepository(
  repository: CodeRepository,
  installationId: string,
  projectId: string,
  resourceId: string,
  packaged: MarketplaceCodeTemplatePackage
): boolean {
  return repository.templateId === packaged.templateId
    && repository.kind === packaged.kind
    && (repository.projectId ?? repository.projectBinding?.projectId ?? repository.projectContext?.projectId) === projectId
    && (repository.resourceId ?? repository.projectBinding?.resourceId) === resourceId
    && (repository.resourceType ?? repository.projectBinding?.resourceType) === CODE_TEMPLATE_RESOURCE_TYPE
    && repository.tags?.includes(`marketplace-installation:${installationId}`) === true
    && repository.tags?.includes("marketplace-resource-kind:code_template") === true;
}

export function ownsMarketplaceCodeTemplateRepositoryForInstallation(
  repository: CodeRepository,
  installationId: string,
  projectId: string,
  resourceId: string
): boolean {
  return (repository.projectId ?? repository.projectBinding?.projectId ?? repository.projectContext?.projectId) === projectId
    && (repository.resourceId ?? repository.projectBinding?.resourceId) === resourceId
    && (repository.resourceType ?? repository.projectBinding?.resourceType) === CODE_TEMPLATE_RESOURCE_TYPE
    && repository.tags?.includes(`marketplace-installation:${installationId}`) === true
    && repository.tags?.includes("marketplace-resource-kind:code_template") === true;
}

export function ownsMarketplaceCodeTemplateProjectResource(
  resource: PlatformProjectResourceRecord,
  installationId: string,
  packaged?: MarketplaceCodeTemplatePackage
): boolean {
  return resource.resourceType === CODE_TEMPLATE_RESOURCE_TYPE
    && resource.metadata?.artifactType === "code-repository"
    && resource.metadata?.marketplaceResourceKind === "code_template"
    && (!packaged || resource.metadata?.templateId === packaged.templateId)
    && resource.metadata?.installationId === installationId;
}

function marketplaceCodeTemplateTargetIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { resourceId: string } {
  const digest = createHash("sha256")
    .update([
      tenant.organizationId ?? "default-organization",
      tenant.spaceId ?? "default-space",
      installationId,
      projectId,
      resource.resourceId
    ].join("\u0000"))
    .digest("hex")
    .slice(0, 40);
  return { resourceId: `${CODE_TEMPLATE_RESOURCE_PREFIX}${digest}` };
}

function matchingTemplate(
  templates: CodeRepositoryTemplate[],
  packaged: MarketplaceCodeTemplatePackage
): CodeRepositoryTemplate | undefined {
  return templates.find((template) =>
    template.templateId === packaged.templateId
    && template.kind === packaged.kind
    && template.name === packaged.name
    && template.description === packaged.description
    && template.defaultName === packaged.defaultName
    && sameStrings(template.languages, packaged.languages)
    && sameStrings(template.capabilities, packaged.capabilities)
    && sameStrings(template.tags, packaged.tags)
    && template.entrypoint === packaged.entrypoint
  );
}

function marketplaceCodeRepository(
  namespace: string,
  project: NonNullable<Awaited<ReturnType<PlatformProjectService["getProject"]>>["project"]>,
  repoId: string,
  packaged: MarketplaceCodeTemplatePackage,
  installationId: string,
  product: MarketplaceProduct,
  updatedAt: string,
  context: MarketplaceCodeTemplateResourceRuntimeContext
): CodeRepository {
  const projectContext = codeProjectContext(project, context, packaged.templateId);
  return {
    repoId,
    name: packaged.defaultName,
    description: packaged.description,
    branch: "master",
    root: `postgres://${namespace}/code/repos/${repoId}`,
    managed: true,
    provider: "postgres",
    kind: packaged.kind,
    templateId: packaged.templateId,
    ...(packaged.entrypoint ? { entrypoint: packaged.entrypoint } : {}),
    status: "active",
    settings: defaultRepositorySettings(),
    languages: [...packaged.languages],
    updatedAt,
    capabilities: ["postgres-backed repository", "persistent file tree", "file read/write", ...packaged.capabilities],
    tags: [
      ...packaged.tags,
      "marketplace",
      "marketplace-resource-kind:code_template",
      `marketplace-installation:${installationId}`,
      `marketplace-product:${product.productId}`
    ],
    projectContext,
    projectId: project.projectId,
    resourceId: repoId,
    resourceType: CODE_TEMPLATE_RESOURCE_TYPE,
    projectBinding: {
      projectId: project.projectId,
      resourceId: repoId,
      resourceType: CODE_TEMPLATE_RESOURCE_TYPE
    }
  };
}

function projectResourceRequest(
  repository: CodeRepository,
  packaged: MarketplaceCodeTemplatePackage,
  product: MarketplaceProduct,
  installationId: string,
  actor: string,
  context: MarketplaceCodeTemplateResourceRuntimeContext
) {
  return {
    resourceId: repository.resourceId,
    name: repository.name,
    kind: "repository",
    resourceType: CODE_TEMPLATE_RESOURCE_TYPE,
    status: "draft",
    icon: "code",
    section: "code",
    ...marketplaceProjectAccess(context),
    actor: context.projectAccess?.actor ?? actor,
    tags: [
      "code",
      CODE_TEMPLATE_RESOURCE_TYPE,
      packaged.kind,
      "marketplace",
      `marketplace-installation:${installationId}`
    ],
    metadata: marketplaceProjectResourceMetadata(context, {
      artifactType: "code-repository",
      repoId: repository.repoId,
      provider: repository.provider,
      kind: packaged.kind,
      templateId: packaged.templateId,
      sourceResourceId: packaged.templateId,
      branch: repository.branch,
      resourceType: CODE_TEMPLATE_RESOURCE_TYPE,
      marketplaceResourceKind: "code_template",
      installationId,
      productId: product.productId,
      version: product.version,
      updatedAt: repository.updatedAt
    })
  };
}

function repositoryUpsert(
  repository: CodeRepository,
  namespace: string,
  tenant: PlatformTenantScope,
  updatedAt: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "code.repository.upsert",
    namespace,
    repository,
    createdAt: updatedAt,
    updatedAt,
    ...tenant
  };
}

function branchUpsert(
  repoId: string,
  namespace: string,
  tenant: PlatformTenantScope,
  createdAt: string,
  actor: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "code.branch.upsert",
    namespace,
    branch: {
      repoId,
      name: "master",
      createdAt,
      createdBy: actor,
      storageRepoId: repoId
    },
    ...tenant
  };
}

function fileUpsert(
  repoId: string,
  inputPath: string,
  content: string,
  namespace: string,
  tenant: PlatformTenantScope,
  updatedAt: string,
  actor: string
): PlatformPersistenceWriteOperation {
  const path = normalizeRepoPath(inputPath);
  assertTextFilePath(path);
  if (Buffer.byteLength(content, "utf8") > MAX_TEXT_FILE_BYTES) {
    throw new Error(`Code template file '${path}' exceeds the inline file size limit.`);
  }
  return {
    kind: "code.file.upsert",
    namespace,
    file: {
      repoId,
      path,
      language: languageForPath(path),
      content,
      size: Buffer.byteLength(content, "utf8"),
      modifiedAt: updatedAt,
      updatedBy: actor
    },
    createdAt: updatedAt,
    updatedAt,
    ...tenant
  };
}

async function targetProject(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceCodeTemplateResourceRuntimeContext
) {
  const response = await projects.getProject(projectId, {
    ...tenant,
    ...marketplaceProjectAccess(context)
  });
  if (!response.project) throw new Error(`Target project '${projectId}' was not found.`);
  return response.project;
}

function codeProjectContext(
  project: NonNullable<Awaited<ReturnType<PlatformProjectService["getProject"]>>["project"]>,
  context: MarketplaceCodeTemplateResourceRuntimeContext,
  sourceResourceId?: string,
): CodeProjectContext {
  const folderId = marketplaceInstallationParentFolderId(context, sourceResourceId);
  return {
    projectId: project.projectId,
    name: project.name,
    portfolio: project.portfolio,
    location: folderId ?? "",
    pathSegments: folderId ? [folderId] : []
  };
}

async function readRepository(
  repositories: PlatformCodeService["repositories"],
  repoId: string,
  projectContext: CodeProjectContext
): Promise<CodeRepository | null> {
  try {
    return await repositories.getRepository(repoId, projectContext);
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceCodeTemplateResourceRuntimeContext
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) return null;
  try {
    return (await projects.getResource(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context)
    })).resource;
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

function defaultRepositorySettings(): CodeRepositorySettings {
  return {
    defaultBranch: "master" as const,
    mergeModes: ["squash", "merge", "fast-forward"],
    autoGenerateCommitMessages: true,
    protectedBranches: [{
      branch: "master",
      requireSuccessfulChecks: true,
      requireApproval: true,
      requireNoRejections: true
    }],
    fallbackBranches: []
  };
}

function sameStrings(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function statusOf(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nowIso(): string {
  return new Date().toISOString();
}
