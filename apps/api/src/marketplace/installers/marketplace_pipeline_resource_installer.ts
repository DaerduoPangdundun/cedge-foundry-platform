import { createHash } from "node:crypto";
import type {
  MarketplaceInstallationPreflightIssue,
  MarketplacePipelinePackage,
  MarketplaceProduct,
  MarketplaceProductResource,
  MarketplaceProductInput,
} from "#shared/marketplace";
import type {
  PipelineLocalUploadRecord,
  PipelinePreviewColumn,
  PipelineWorkspaceState,
} from "#shared/pipeline";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation,
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService,
} from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceProjectAccess,
  marketplaceProjectResourceMetadata,
  type MarketplaceProjectAccessRuntimeContext,
} from "../core/marketplace_project_access.js";
import {
  MARKETPLACE_PIPELINE_PACKAGE_SOURCE_VERSION,
  marketplacePipelinePackageById,
  marketplacePipelinePackageIssues,
} from "../packages/marketplace_pipeline_package.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey,
} from "../packages/marketplace_resource_manifest.js";

export const MARKETPLACE_PIPELINE_RESOURCE_PREFIX = "marketplace-pipeline-";
export const MARKETPLACE_PIPELINE_RESOURCE_TYPE = "data-pipeline";

export interface MarketplacePipelineResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  projectResources?: PlatformProjectService;
}

export interface MarketplacePipelineResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<
    string,
    {
      status: "materialized" | "failed" | "pending";
      resolvedResourceId?: string;
      reason?: string;
    }
  >;
}

export function marketplacePipelineResources(
  product: MarketplaceProduct,
): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter(
    (resource) =>
      resource.kind === "data_pipeline" &&
      resource.strategy === "pipeline_project_resource_registry" &&
      resource.source?.version === MARKETPLACE_PIPELINE_PACKAGE_SOURCE_VERSION,
  );
}

export function marketplacePipelineResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string,
): string {
  return [
    "marketplace-pipeline-project-resource-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId,
  ].join("\u0000");
}

export async function preflightMarketplacePipelineResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  inputValues: Record<string, string>,
  context: MarketplacePipelineResourceRuntimeContext,
  tenant: PlatformTenantScope,
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplacePipelineResources(product);
  if (!resources.length) return [];
  const projects = context.projectResources;
  if (
    !projects?.getProject ||
    !projects.getResource ||
    !projects.getResourceCreateOperations
  ) {
    return [
      {
        code: "pipeline_registry_unavailable",
        message:
          "Portable pipelines require the governed project resource service.",
      },
    ];
  }
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  try {
    await requireTargetProject(projects, projectId, tenant, context);
    for (const resource of resources) {
      const packaged = marketplacePipelinePackageById(
        product,
        resource.resourceId,
      );
      const packageIssues = packaged
        ? marketplacePipelinePackageIssues(packaged)
        : ["portable pipeline package is missing"];
      if (packageIssues.length) {
        issues.push({
          code: "pipeline_definition_invalid",
          message: `Marketplace Pipeline '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`,
        });
        continue;
      }
      issues.push(
        ...(await pipelineDatasetInputIssues(
          product,
          packaged!,
          projectId,
          inputValues,
          projects,
          tenant,
          context,
        )),
      );
      if (!installationId) continue;
      const targetId = marketplacePipelineTargetResourceId(
        installationId,
        projectId,
        resource,
        tenant,
      );
      const existing = await readProjectResource(
        projects,
        projectId,
        targetId,
        tenant,
        context,
      );
      if (
        existing &&
        !ownsMarketplacePipelineResource(existing, installationId, packaged)
      ) {
        issues.push({
          code: "pipeline_resource_conflict",
          message: `Marketplace Pipeline '${resource.resourceId}' collides with an existing target project resource.`,
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "pipeline_registry_unavailable",
      message: `The target Pipeline project resource registry could not be read: ${errorMessage(error)}`,
    });
  }
  return issues;
}

export async function prepareMarketplacePipelineResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplacePipelineResourceRuntimeContext,
  inputValues: Record<string, string>,
): Promise<MarketplacePipelineResourceInstallationPlan> {
  const resources = marketplacePipelineResources(product);
  if (!resources.length) return { operations: [], resourceStates: new Map() };
  const projects = context.projectResources;
  if (
    !projects?.getProject ||
    !projects.getResource ||
    !projects.getResourceCreateOperations
  ) {
    throw new Error(
      "Portable pipelines require the governed project resource service.",
    );
  }
  await requireTargetProject(projects, projectId, tenant, context);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<
    string,
    {
      status: "materialized" | "failed" | "pending";
      resolvedResourceId?: string;
      reason?: string;
    }
  >();

  for (const resource of resources) {
    const resourceKey = marketplaceResourceKey(
      resource.kind,
      resource.resourceId,
    );
    const packaged = marketplacePipelinePackageById(
      product,
      resource.resourceId,
    );
    const packageIssues = packaged
      ? marketplacePipelinePackageIssues(packaged)
      : ["portable pipeline package is missing"];
    if (!packaged || packageIssues.length) {
      resourceStates.set(resourceKey, {
        status: "failed",
        reason: packageIssues.join("; "),
      });
      continue;
    }
    const targetId = marketplacePipelineTargetResourceId(
      installationId,
      projectId,
      resource,
      tenant,
    );
    const existing = await readProjectResource(
      projects,
      projectId,
      targetId,
      tenant,
      context,
    );
    if (
      existing &&
      !ownsMarketplacePipelineResource(existing, installationId, packaged)
    ) {
      throw new Error(
        `Marketplace Pipeline '${resource.resourceId}' collides with an existing project resource.`,
      );
    }
    const updatedAt = new Date().toISOString();
    const workspace = await installedPipelineWorkspace(
      packaged,
      projectId,
      targetId,
      inputValues,
      product.inputs,
      projects,
      tenant,
      context,
    );
    const request = {
      resourceId: targetId,
      name: packaged.name,
      kind: "workspace",
      resourceType: MARKETPLACE_PIPELINE_RESOURCE_TYPE,
      status: "active",
      icon: "data-lineage",
      section: "pipeline",
      actor: context.projectAccess?.actor ?? actor,
      tags: [
        "marketplace",
        "pipeline",
        `marketplace-installation:${installationId}`,
        `marketplace-product:${product.productId}`,
      ],
      metadata: marketplaceProjectResourceMetadata(context, {
        artifactType: "marketplace-data-pipeline",
        marketplaceResourceKind: "data_pipeline",
        installationId,
        productId: product.productId,
        version: product.version,
        sourceResourceId: packaged.pipelineId,
        ...(packaged.description ? { description: packaged.description } : {}),
        pipelineWorkspace: workspace,
        pipelineWorkspaceSavedAt: updatedAt,
        pipelineWorkspaceSavedBy: context.projectAccess?.actor ?? actor,
      }),
      ...marketplaceProjectAccess(context),
    };
    const planned =
      existing && existing.status !== "deleted"
        ? projects.getResourceUpdateOperations
          ? await projects.getResourceUpdateOperations(projectId, targetId, {
              ...request,
              expectedUpdatedAt: existing.updatedAt,
              ...tenant,
            })
          : undefined
        : await projects.getResourceCreateOperations(projectId, {
            ...request,
            ...tenant,
          });
    if (!planned) {
      throw new Error(
        `Atomic project resource update is unavailable for Marketplace Pipeline '${resource.resourceId}'.`,
      );
    }
    operations.push(...planned.operations, {
      kind: "event.append",
      event: {
        ...tenant,
        namespace: persistenceNamespace(storage.namespace),
        area: "marketplace",
        eventType: "project.resource.marketplace_pipeline_materialized",
        recordId: targetId,
        payload: {
          projectId,
          resourceId: targetId,
          sourceResourceId: packaged.pipelineId,
          installationId,
          productId: product.productId,
          version: product.version,
          prepared: true,
          actor: context.projectAccess?.actor ?? actor,
        },
      },
    });
    resourceStates.set(resourceKey, {
      status: "materialized",
      resolvedResourceId: targetId,
    });
  }
  return { operations, resourceStates };
}

export async function installedPipelineWorkspace(
  packaged: MarketplacePipelinePackage,
  projectId: string,
  resourceId: string,
  inputValues: Record<string, string> = {},
  inputs: MarketplaceProductInput[] = [],
  projects?: PlatformProjectService,
  tenant: PlatformTenantScope = {},
  context: MarketplacePipelineResourceRuntimeContext = {},
): Promise<PipelineWorkspaceState> {
  let portable = structuredClone(
    packaged.workspace,
  ) as MarketplacePipelinePackage["workspace"];
  const objectTypeBindings = marketplaceObjectTypeBindings(inputs, inputValues);
  portable = rewritePortableObjectTypeBindings(
    portable,
    objectTypeBindings,
  ) as MarketplacePipelinePackage["workspace"];
  const uploads: PipelineLocalUploadRecord[] = [];
  for (const input of packaged.datasetInputs ?? []) {
    if (!projects)
      throw new Error(
        `Pipeline dataset input '${input.inputId}' requires the governed project resource service.`,
      );
    const resolved = await resolvePipelineDatasetInput(
      input.inputId,
      input.columns,
      projectId,
      inputValues,
      projects,
      tenant,
      context,
    );
    const nodeId = `local-upload:${resolved.resource.resourceId}:0`;
    portable = rewritePortableNodeId(
      portable,
      input.nodeId,
      nodeId,
    ) as MarketplacePipelinePackage["workspace"];
    const upload = pipelineDatasetUpload(resolved.resource, resolved.file, resolved.columns);
    uploads.push(upload);
    // Portable direct outputs carry no source-project preview rows. Bind their
    // row contract so deployment materializes the complete governed input file.
    const inputPreview = upload.files[0]!;
    portable.localOutputs = portable.localOutputs.map((output) =>
      output.sourceNodeId === nodeId && !output.processLogOutput &&
        output.preview.rowCount === 0 && output.preview.rows.length === 0
        ? { ...output, preview: { ...output.preview, columns: resolved.columns,
            rowCount: inputPreview.rowCount, rows: [], datasetReference: inputPreview.datasetReference } }
        : output,
    );
  }
  return {
    ...portable,
    localUploads: [...portable.localUploads, ...uploads],
    projectBinding: {
      projectId,
      resourceId,
      resourceType: MARKETPLACE_PIPELINE_RESOURCE_TYPE,
      resourceName: packaged.name,
    },
    layout: {
      ...portable.layout,
      localDeploymentStatus: "idle",
    },
  };
}

function marketplaceObjectTypeBindings(
  inputs: MarketplaceProductInput[],
  inputValues: Record<string, string>,
): Map<string, string> {
  return new Map(
    inputs.flatMap((input) => {
      const source = input.ontologyObjectDependency?.sourceObjectTypeId?.trim();
      const target = stringValue(inputValues[input.id]);
      return source && target ? [[source, target] as const] : [];
    }),
  );
}

function rewritePortableObjectTypeBindings(
  value: unknown,
  bindings: ReadonlyMap<string, string>,
): unknown {
  if (!bindings.size) return value;
  if (Array.isArray(value))
    return value.map((item) =>
      rewritePortableObjectTypeBindings(item, bindings),
    );
  const record = recordValue(value);
  if (!record) return value;
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key,
      key === "objectTypeId" ||
      key === "targetObjectTypeId" ||
      key === "sourceObjectTypeId"
        ? typeof item === "string"
          ? (bindings.get(item) ?? item)
          : item
        : rewritePortableObjectTypeBindings(item, bindings),
    ]),
  );
}

async function pipelineDatasetInputIssues(
  product: MarketplaceProduct,
  packaged: MarketplacePipelinePackage,
  projectId: string,
  inputValues: Record<string, string>,
  projects: PlatformProjectService,
  tenant: PlatformTenantScope,
  context: MarketplacePipelineResourceRuntimeContext,
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  for (const input of packaged.datasetInputs ?? []) {
    const declaration = product.inputs.find(
      (candidate) => candidate.id === input.inputId,
    );
    if (!declaration || declaration.type !== "project_dataset") {
      issues.push({
        code: "pipeline_definition_invalid",
        inputId: input.inputId,
        message: `Pipeline dataset socket '${input.inputId}' requires a project_dataset product input.`,
      });
      continue;
    }
    if (!stringValue(inputValues[input.inputId])) {
      issues.push({
        code: "pipeline_dataset_binding_missing",
        inputId: input.inputId,
        message: `Pipeline dataset input '${declaration.label}' requires a target-project dataset.`,
      });
      continue;
    }
    try {
      await resolvePipelineDatasetInput(
        input.inputId,
        input.columns,
        projectId,
        inputValues,
        projects,
        tenant,
        context,
      );
    } catch (error) {
      issues.push({
        code: "pipeline_dataset_binding_invalid",
        inputId: input.inputId,
        message: `Pipeline dataset input '${declaration.label}' is invalid: ${errorMessage(error)}`,
      });
    }
  }
  return issues;
}

export async function resolvePipelineDatasetInput(
  inputId: string,
  expectedColumns: PipelinePreviewColumn[],
  projectId: string,
  inputValues: Record<string, string>,
  projects: PlatformProjectService,
  tenant: PlatformTenantScope,
  context: MarketplacePipelineResourceRuntimeContext,
) {
  const resourceId = stringValue(inputValues[inputId]);
  if (!resourceId) throw new Error("no dataset resource was selected");
  const resource = await readProjectResource(
    projects,
    projectId,
    resourceId,
    tenant,
    context,
  );
  if (!resource || resource.status !== "active")
    throw new Error(
      `project dataset '${resourceId}' was not found or is not active`,
    );
  if (
    resource.resourceType === MARKETPLACE_PIPELINE_RESOURCE_TYPE ||
    resource.kind === "link"
  ) {
    throw new Error(`project resource '${resourceId}' is not a dataset`);
  }
  const columns = pipelineDatasetColumns(resource);
  if (!columns.length)
    throw new Error(
      `project dataset '${resourceId}' has no inspectable column contract`,
    );
  assertPipelineDatasetSchema(inputId, expectedColumns, columns);
  const listed = await projects.listResourceFiles(projectId, resourceId, {
    limit: 100,
    ...tenant,
    ...marketplaceProjectAccess(context),
  });
  const files = listed.items.filter((file) =>
    isDelimitedFile(file.fileName, file.mimeType),
  );
  if (files.length !== 1) {
    throw new Error(
      `project dataset '${resourceId}' must expose exactly one active CSV or TSV file; found ${files.length}`,
    );
  }
  return { resource, file: files[0]!, columns };
}

function assertPipelineDatasetSchema(
  inputId: string,
  expectedColumns: PipelinePreviewColumn[],
  actualColumns: PipelinePreviewColumn[],
): void {
  const actualByKey = new Map(
    actualColumns.map((column) => [
      column.key.trim(),
      column.type.trim().toLocaleLowerCase(),
    ]),
  );
  const problems = expectedColumns.flatMap((column) => {
    const key = column.key.trim();
    const expectedType = column.type.trim().toLocaleLowerCase();
    const actualType = actualByKey.get(key);
    if (!actualType) return [`missing '${key}' (${expectedType})`];
    if (actualType !== expectedType)
      return [`'${key}' expects ${expectedType}, found ${actualType}`];
    return [];
  });
  if (problems.length) {
    throw new Error(
      `dataset schema does not satisfy input '${inputId}': ${problems.join("; ")}`,
    );
  }
}

function pipelineDatasetUpload(
  resource: PlatformProjectResourceRecord,
  file: {
    fileId: string;
    fileName: string;
    mimeType?: string;
    sizeBytes: number;
  },
  columns: PipelinePreviewColumn[],
): PipelineLocalUploadRecord {
  const reference = {
    datasetId: resource.resourceId,
    name: resource.name,
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    fileName: file.fileName,
  };
  return {
    resourceId: resource.resourceId,
    resourceName: resource.name,
    uploadedAt: resource.updatedAt,
    sourceDataset: reference,
    files: [
      {
        kind: "tabular",
        fileName: file.fileName,
        ...(file.mimeType ? { mimeType: file.mimeType } : {}),
        sizeBytes: file.sizeBytes,
        columns,
        rows: [],
        rowCount: numericValue(resource.metadata?.rowCount),
        datasetName: resource.name,
        datasetReference: reference,
      },
    ],
  };
}

function pipelineDatasetColumns(
  resource: PlatformProjectResourceRecord,
): PipelinePreviewColumn[] {
  const metadata = resource.metadata ?? {};
  const candidates = [
    metadata.columns,
    recordValue(metadata.schema)?.columns,
    recordValue(metadata.datasetSchema)?.columns,
    recordValue(metadata.outputContract)?.columns,
  ];
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const columns = candidate.flatMap((value): PipelinePreviewColumn[] => {
      if (typeof value === "string" && value.trim())
        return [{ key: value.trim(), label: value.trim(), type: "unknown" }];
      const column = recordValue(value);
      const key =
        stringValue(column?.id) ||
        stringValue(column?.key) ||
        stringValue(column?.name);
      if (!key) return [];
      return [
        {
          key,
          label:
            stringValue(column?.label) ||
            stringValue(column?.displayName) ||
            key,
          type:
            stringValue(column?.type) ||
            stringValue(column?.dataType) ||
            "unknown",
        },
      ];
    });
    if (columns.length)
      return [
        ...new Map(columns.map((column) => [column.key, column])).values(),
      ];
  }
  return [];
}

function rewritePortableNodeId(
  value: unknown,
  from: string,
  to: string,
): unknown {
  if (typeof value === "string") return value === from ? to : value;
  if (Array.isArray(value))
    return value.map((item) => rewritePortableNodeId(item, from, to));
  const record = recordValue(value);
  if (!record) return value;
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key === from ? to : key,
      rewritePortableNodeId(item, from, to),
    ]),
  );
}

function isDelimitedFile(fileName: string, mimeType?: string): boolean {
  const name = fileName.toLocaleLowerCase();
  const mime = (mimeType ?? "").toLocaleLowerCase();
  return (
    name.endsWith(".csv") ||
    name.endsWith(".tsv") ||
    mime.includes("csv") ||
    mime.includes("tab-separated-values")
  );
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function numericValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

export function ownsMarketplacePipelineResource(
  resource: PlatformProjectResourceRecord,
  installationId: string,
  packaged?: MarketplacePipelinePackage,
): boolean {
  const metadata = resource.metadata ?? {};
  return (
    resource.kind === "workspace" &&
    resource.resourceType === MARKETPLACE_PIPELINE_RESOURCE_TYPE &&
    metadata.artifactType === "marketplace-data-pipeline" &&
    metadata.marketplaceResourceKind === "data_pipeline" &&
    metadata.installationId === installationId &&
    (!packaged || metadata.sourceResourceId === packaged.pipelineId)
  );
}

export function marketplacePipelineTargetResourceId(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope,
): string {
  const digest = createHash("sha256")
    .update(
      [
        tenant.organizationId ?? "default-organization",
        tenant.spaceId ?? "default-space",
        installationId,
        projectId,
        resource.kind,
        resource.resourceId,
      ].join("\u0000"),
    )
    .digest("hex")
    .slice(0, 40);
  return `${MARKETPLACE_PIPELINE_RESOURCE_PREFIX}${digest}`;
}

async function requireTargetProject(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  context: MarketplacePipelineResourceRuntimeContext,
) {
  const response = await projects.getProject(projectId, {
    ...tenant,
    ...marketplaceProjectAccess(context),
  });
  if (!response.project)
    throw new Error(`Target project '${projectId}' was not found.`);
  return response.project;
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplacePipelineResourceRuntimeContext,
): Promise<PlatformProjectResourceRecord | null> {
  try {
    const response = await projects.getResource!(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context),
    });
    return response.resource ?? null;
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

function statusOf(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error
    ? ((error as { status?: unknown }).status as number | undefined)
    : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
