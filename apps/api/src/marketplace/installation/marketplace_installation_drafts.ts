import { randomUUID } from "node:crypto";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallRequest,
  MarketplaceInstallationDraft,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceInstallationDraftsResponse,
} from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformMarketplaceInstallationDraftPersistence } from "../../core/persistence/platform_marketplace_installation_draft_persistence.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { MarketplaceError } from "../core/marketplace_error.js";

const MAX_DRAFTS = 200;
const MAX_PRODUCTS = 25;
const MAX_INPUTS_PER_PRODUCT = 200;
const MAX_INPUT_VALUE_LENGTH = 4_096;

export interface MarketplaceInstallationDraftDependencies {
  namespace: string;
  persistence?: PlatformPersistenceService;
  tenant: PlatformTenantScope;
}

export async function listMarketplaceInstallationDrafts(
  dependencies: MarketplaceInstallationDraftDependencies,
  projectId: string,
  limit = 50,
): Promise<MarketplaceInstallationDraftsResponse> {
  const persistence = requirePersistence(dependencies);
  const boundedLimit = Math.max(1, Math.min(Math.floor(limit), MAX_DRAFTS));
  const result = await persistence.listActive(
    dependencies.namespace,
    requiredId(projectId, "installation draft project ID"),
    boundedLimit,
    dependencies.tenant,
  );
  const drafts = result.drafts
    .map((draft) => normalizeStoredDraft(draft))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return { drafts, truncated: result.truncated };
}

export async function saveMarketplaceInstallationDraft(
  dependencies: MarketplaceInstallationDraftDependencies,
  request: MarketplaceInstallationDraftSaveRequest,
  actor: string,
  now = new Date(),
): Promise<MarketplaceInstallationDraft> {
  const persistence = requirePersistence(dependencies);
  const updatedAt = now.toISOString();
  const draftId = optionalId(request.draftId) ?? `marketplace-installation-draft-${randomUUID()}`;
  const existing = await persistence.get(dependencies.namespace, draftId, dependencies.tenant);
  if (existing?.draft.status === "archived") {
    throw new MarketplaceError("Archived Marketplace installation drafts cannot be modified.", 409);
  }
  if (existing && existing.draft.projectId !== request.projectId?.trim()) {
    throw new MarketplaceError("Marketplace installation draft cannot move between projects.", 409);
  }
  const draft: MarketplaceInstallationDraft = {
    schemaVersion: "marketplace-installation-draft/v1",
    draftId,
    status: "active",
    idempotencyKey: requiredId(request.idempotencyKey, "installation draft idempotency key", 300),
    projectId: requiredId(request.projectId, "installation draft project ID"),
    projectName: requiredText(request.projectName, "installation draft project name", 300),
    productSelections: normalizeSelections(request.productSelections),
    currentProductId: requiredId(request.currentProductId, "installation draft current product ID"),
    remainingProductIds: normalizedIds(request.remainingProductIds, MAX_PRODUCTS),
    items: normalizeItems(request.items),
    createdAt: existing?.draft.createdAt ?? updatedAt,
    createdBy: existing?.draft.createdBy ?? requiredText(actor, "installation draft actor", 300),
    updatedAt,
    updatedBy: requiredText(actor, "installation draft actor", 300),
  };
  validateDraftGraph(draft);
  await persistence.upsert(
    dependencies.namespace,
    draft,
    dependencies.tenant,
    existing ? { updatedAt: request.expectedUpdatedAt ?? existing.updatedAt } : undefined,
  );
  return draft;
}

/**
 * Validate every persisted selection against the viewer's effective catalog.
 * This deliberately happens on every save; a resumed draft still goes through
 * the normal installation preflight before it can execute.
 */
export function validateMarketplaceInstallationDraftAgainstCatalog(
  request: MarketplaceInstallationDraftSaveRequest,
  catalog: Pick<MarketplaceCatalogSeed, "products" | "productVersions">,
): void {
  const selectedProducts = new Map<string, MarketplaceCatalogSeed["products"][number]>();
  for (const selection of request.productSelections) {
    const version = catalog.productVersions?.find((candidate) =>
      candidate.productId === selection.productId
      && candidate.version === selection.version
      && candidate.product.storeId === selection.storeId
    );
    if (version?.status === "recalled") {
      throw new MarketplaceError(
        `Marketplace product '${selection.productId}' version '${selection.version}' has been recalled.`,
        409,
      );
    }
    const currentProduct = catalog.products.find((candidate) =>
      candidate.productId === selection.productId
      && candidate.version === selection.version
      && candidate.storeId === selection.storeId
    );
    const product = version?.product ?? currentProduct;
    if (!product) {
      throw new MarketplaceError(
        `Marketplace product '${selection.productId}' version '${selection.version}' is unavailable in store '${selection.storeId}'.`,
        409,
      );
    }
    selectedProducts.set(selection.productId, product);
  }
  for (const item of request.items) {
    const productId = item.productId?.trim() ?? "";
    const selection = request.productSelections.find((candidate) => candidate.productId === productId);
    const product = selectedProducts.get(productId);
    if (!selection || !product || item.version !== selection.version) {
      throw new MarketplaceError(
        `Marketplace installation draft request for '${productId}' does not match its selected version.`,
        400,
      );
    }
    validateDraftInputs(item, product.inputs.map((input) => input.id));
  }
}

export async function archiveMarketplaceInstallationDraft(
  dependencies: MarketplaceInstallationDraftDependencies,
  draftIdInput: string,
  projectIdInput: string,
  actor: string,
  now = new Date(),
): Promise<MarketplaceInstallationDraft> {
  const persistence = requirePersistence(dependencies);
  const draftId = requiredId(draftIdInput, "installation draft ID");
  const projectId = requiredId(projectIdInput, "installation draft project ID");
  const existing = await persistence.get(dependencies.namespace, draftId, dependencies.tenant);
  if (!existing || existing.draft.projectId !== projectId) {
    throw new MarketplaceError("Marketplace installation draft was not found.", 404);
  }
  if (existing.draft.status === "archived") return normalizeStoredDraft(existing.draft);
  const updatedAt = now.toISOString();
  const draft: MarketplaceInstallationDraft = {
    ...normalizeStoredDraft(existing.draft),
    status: "archived",
    updatedAt,
    updatedBy: requiredText(actor, "installation draft actor", 300),
  };
  await persistence.upsert(
    dependencies.namespace,
    draft,
    dependencies.tenant,
    { updatedAt: existing.updatedAt },
  );
  return draft;
}

function normalizeStoredDraft(value: MarketplaceInstallationDraft): MarketplaceInstallationDraft {
  if (value.schemaVersion !== "marketplace-installation-draft/v1") {
    throw new MarketplaceError("Marketplace installation draft has an unsupported schema version.", 500);
  }
  return structuredClone(value);
}

function normalizeSelections(
  values: MarketplaceInstallationDraftSaveRequest["productSelections"],
): MarketplaceInstallationDraft["productSelections"] {
  if (!Array.isArray(values) || values.length === 0 || values.length > MAX_PRODUCTS) {
    throw new MarketplaceError("Marketplace installation draft requires 1-25 selected products.", 400);
  }
  const seen = new Set<string>();
  return values.map((selection) => {
    const productId = requiredId(selection.productId, "selected product ID");
    if (seen.has(productId)) throw new MarketplaceError(`Duplicate selected product '${productId}'.`, 400);
    seen.add(productId);
    return {
      productId,
      storeId: requiredId(selection.storeId, "selected product store ID"),
      version: requiredText(selection.version, "selected product version", 100),
    };
  });
}

function normalizeItems(items: MarketplaceInstallRequest[]): MarketplaceInstallRequest[] {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_PRODUCTS) {
    throw new MarketplaceError("Marketplace installation draft requires 1-25 configured requests.", 400);
  }
  return items.map((item) => ({
    ...structuredClone(item),
    productId: requiredId(item.productId, "staged product ID"),
    version: requiredText(item.version, "staged product version", 100),
    projectId: requiredId(item.projectId, "staged product project ID"),
    projectName: requiredText(item.projectName, "staged product project name", 300),
  }));
}

function validateDraftGraph(draft: MarketplaceInstallationDraft): void {
  const selected = new Map(draft.productSelections.map((item) => [item.productId, item]));
  if (!selected.has(draft.currentProductId)) {
    throw new MarketplaceError("Marketplace installation draft current product must be selected.", 400);
  }
  for (const productId of draft.remainingProductIds) {
    if (!selected.has(productId)) {
      throw new MarketplaceError(`Remaining product '${productId}' is not selected.`, 400);
    }
  }
  for (const item of draft.items) {
    const selection = item.productId ? selected.get(item.productId) : undefined;
    if (!selection) {
      throw new MarketplaceError(`Staged product '${item.productId ?? ""}' is not selected.`, 400);
    }
    if (item.version !== selection.version) {
      throw new MarketplaceError(`Staged product '${item.productId}' does not match its selected version.`, 400);
    }
  }
  const currentRequests = draft.items.filter((item) => item.productId === draft.currentProductId);
  if (currentRequests.length !== 1) {
    throw new MarketplaceError("Marketplace installation draft requires exactly one current product request.", 400);
  }
}

function validateDraftInputs(item: MarketplaceInstallRequest, productInputIds: string[]): void {
  const allowedInputs = new Set(productInputIds);
  const inputValues = Object.entries(item.inputValues ?? {});
  if (inputValues.length > MAX_INPUTS_PER_PRODUCT) {
    throw new MarketplaceError("Marketplace installation draft has too many input values.", 400);
  }
  for (const [inputId, value] of inputValues) {
    if (!allowedInputs.has(inputId)) {
      throw new MarketplaceError(
        `Marketplace installation draft input '${inputId}' is not declared by product '${item.productId}'.`,
        400,
      );
    }
    if (typeof value !== "string" || value.length > MAX_INPUT_VALUE_LENGTH) {
      throw new MarketplaceError(`Marketplace installation draft input '${inputId}' is invalid.`, 400);
    }
  }
  for (const inputId of Object.keys(item.inputPresetSelections ?? {})) {
    if (!allowedInputs.has(inputId)) {
      throw new MarketplaceError(
        `Marketplace installation draft preset input '${inputId}' is not declared by product '${item.productId}'.`,
        400,
      );
    }
  }
  for (const inputId of Object.keys(item.dataSourceBindings ?? {})) {
    if (!allowedInputs.has(inputId)) {
      throw new MarketplaceError(
        `Marketplace installation draft data-source input '${inputId}' is not declared by product '${item.productId}'.`,
        400,
      );
    }
  }
}

function requirePersistence(
  dependencies: MarketplaceInstallationDraftDependencies,
): PlatformMarketplaceInstallationDraftPersistence {
  if (!dependencies.persistence?.status().enabled || !dependencies.persistence.marketplaceInstallationDrafts) {
    throw new MarketplaceError("Marketplace installation draft persistence is unavailable.", 503);
  }
  return dependencies.persistence.marketplaceInstallationDrafts;
}

function requiredId(value: string | undefined, label: string, max = 500): string {
  const normalized = value?.trim() ?? "";
  if (!normalized || normalized.length > max || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/u.test(normalized)) {
    throw new MarketplaceError(`${label} is invalid.`, 400);
  }
  return normalized;
}

function optionalId(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  return requiredId(value, "installation draft ID");
}

function requiredText(value: string | undefined, label: string, max: number): string {
  const normalized = value?.trim() ?? "";
  if (!normalized || normalized.length > max) throw new MarketplaceError(`${label} is invalid.`, 400);
  return normalized;
}

function normalizedIds(values: string[], max: number): string[] {
  if (!Array.isArray(values) || values.length > max) {
    throw new MarketplaceError("Marketplace installation draft product list is invalid.", 400);
  }
  const normalized = values.map((value) => requiredId(value, "installation draft product ID"));
  if (new Set(normalized).size !== normalized.length) {
    throw new MarketplaceError("Marketplace installation draft product list contains duplicates.", 400);
  }
  return normalized;
}
