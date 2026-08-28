import { createHash } from "node:crypto";
import type {
  MarketplacePlaceholderInputsRequest,
  MarketplacePlaceholderInputsResponse,
  MarketplacePipelineDatasetInput,
  MarketplaceProduct
} from "#shared/marketplace";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { MarketplaceError } from "../core/marketplace_error.js";

const PLACEHOLDER_SCHEMA_VERSION = "marketplace-placeholder-dataset/v1";

export async function generateMarketplacePlaceholderInputs(options: {
  request: MarketplacePlaceholderInputsRequest;
  product: MarketplaceProduct;
  actor: string;
  projects: PlatformProjectService;
  projectAccess: Parameters<PlatformProjectService["getProject"]>[1];
  tenant: PlatformTenantScope;
}): Promise<MarketplacePlaceholderInputsResponse> {
  const { request, product, projects, projectAccess, tenant } = options;
  const actor = requiredText(options.actor, "Marketplace placeholder generation requires a verified actor");
  const idempotencyKey = requiredText(request.idempotencyKey, "Marketplace placeholder generation requires idempotencyKey");
  if (idempotencyKey.length > 200) throw new MarketplaceError("Marketplace placeholder idempotencyKey is too long", 400);
  const projectId = requiredText(request.projectId, "Marketplace placeholder generation requires projectId");
  const folderId = requiredText(request.folderId, "Marketplace placeholder generation requires folderId");
  const requestedInputIds = [...new Set(request.inputIds.map((value) => value.trim()).filter(Boolean))];
  if (!requestedInputIds.length) throw new MarketplaceError("Select at least one Dataset input for placeholder generation", 400);
  if (requestedInputIds.length > 100) throw new MarketplaceError("Marketplace placeholder generation is limited to 100 inputs", 400);

  const folder = await readProjectResource(projects, projectId, folderId, tenant, projectAccess);
  if (!folder || folder.kind !== "folder" || folder.status !== "active") {
    throw new MarketplaceError("Marketplace placeholder destination folder was not found or is not active", 404);
  }

  const declarations = new Map(product.inputs.map((input) => [input.id, input]));
  const datasetDefinitions = marketplacePipelineDatasetInputs(product);
  const results: MarketplacePlaceholderInputsResponse["inputs"] = [];
  for (const inputId of requestedInputIds) {
    const declaration = declarations.get(inputId);
    if (!declaration || declaration.type !== "project_dataset") {
      throw new MarketplaceError(`Marketplace input '${inputId}' is not a Dataset input`, 400);
    }
    const definition = datasetDefinitions.get(inputId);
    if (!definition?.columns.length) {
      throw new MarketplaceError(`Marketplace Dataset input '${inputId}' has no portable placeholder schema`, 409);
    }
    const resourceId = marketplacePlaceholderResourceId(product, projectId, folderId, inputId, idempotencyKey);
    const existing = await readProjectResource(projects, projectId, resourceId, tenant, projectAccess);
    if (existing) {
      assertMatchingPlaceholder(existing, product, inputId, idempotencyKey);
      results.push({ inputId, resourceId, resourceName: existing.name, created: false });
      continue;
    }
    const resourceName = `${declaration.label || definition.label} placeholder`;
    const columns = definition.columns.map((column) => ({
      key: column.key,
      label: column.label || column.key,
      type: column.type
    }));
    const created = await projects.createResource(projectId, {
      resourceId,
      name: resourceName,
      kind: "file",
      resourceType: "dataset",
      status: "active",
      placement: "files",
      metadata: {
        parentFolderId: folderId,
        rowCount: 0,
        columns,
        marketplacePlaceholderInput: {
          schemaVersion: PLACEHOLDER_SCHEMA_VERSION,
          productId: product.productId,
          productVersion: product.version,
          inputId,
          idempotencyKey,
          requestedBy: actor
        }
      },
      files: [{
        fileName: `${safeFileName(declaration.label || inputId)}.csv`,
        mimeType: "text/csv",
        contentBase64: Buffer.from(`${columns.map((column) => csvCell(column.key)).join(",")}\n`, "utf8").toString("base64")
      }],
      ...tenant,
      ...projectAccess
    });
    results.push({ inputId, resourceId: created.resource.resourceId, resourceName: created.resource.name, created: true });
  }
  return {
    idempotencyKey,
    productId: product.productId,
    version: product.version,
    projectId,
    folderId,
    inputs: results
  };
}

export function marketplacePipelineDatasetInputs(product: MarketplaceProduct): Map<string, MarketplacePipelineDatasetInput> {
  const result = new Map<string, MarketplacePipelineDatasetInput>();
  for (const packaged of product.content.pipelinePackages ?? []) {
    for (const input of packaged.datasetInputs ?? []) {
      const existing = result.get(input.inputId);
      if (existing && JSON.stringify(existing.columns) !== JSON.stringify(input.columns)) {
        throw new MarketplaceError(`Marketplace Dataset input '${input.inputId}' has conflicting placeholder schemas`, 409);
      }
      result.set(input.inputId, input);
    }
  }
  return result;
}

function marketplacePlaceholderResourceId(
  product: MarketplaceProduct,
  projectId: string,
  folderId: string,
  inputId: string,
  idempotencyKey: string
): string {
  const digest = createHash("sha256")
    .update([product.productId, product.version, projectId, folderId, inputId, idempotencyKey].join("\u0000"))
    .digest("hex")
    .slice(0, 24);
  return `marketplace-placeholder-${digest}`;
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  projectAccess: Parameters<PlatformProjectService["getProject"]>[1]
): Promise<PlatformProjectResourceRecord | undefined> {
  if (!projects.getResource) throw new MarketplaceError("Marketplace placeholder resource lookup infrastructure is unavailable", 503);
  try {
    return (await projects.getResource(projectId, resourceId, { ...tenant, ...projectAccess })).resource ?? undefined;
  } catch (error) {
    if (error && typeof error === "object" && "status" in error && (error as { status?: unknown }).status === 404) return undefined;
    throw error;
  }
}

function assertMatchingPlaceholder(
  resource: PlatformProjectResourceRecord,
  product: MarketplaceProduct,
  inputId: string,
  idempotencyKey: string
): void {
  const candidate = resource.metadata?.marketplacePlaceholderInput;
  const metadata = candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? candidate as Record<string, unknown>
    : undefined;
  if (resource.status !== "active"
    || resource.resourceType !== "dataset"
    || metadata?.schemaVersion !== PLACEHOLDER_SCHEMA_VERSION
    || metadata.productId !== product.productId
    || metadata.productVersion !== product.version
    || metadata.inputId !== inputId
    || metadata.idempotencyKey !== idempotencyKey) {
    throw new MarketplaceError(`Marketplace placeholder resource '${resource.resourceId}' has an incompatible identity`, 409);
  }
}

function csvCell(value: string): string {
  return /[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function safeFileName(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 80) || "placeholder";
}

function requiredText(value: unknown, message: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new MarketplaceError(message, 400);
  return normalized;
}
