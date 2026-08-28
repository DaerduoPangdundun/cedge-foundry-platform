import type {
  MarketplaceInstallRequest,
  MarketplaceInstallationDraft,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceProduct,
  MarketplaceProductVersion,
  PlatformProjectRecord,
} from "../../../shared/types";

export interface MarketplaceInstallationDraftResumeState {
  currentProduct: MarketplaceProduct;
  currentRequest: MarketplaceInstallRequest;
  queue: MarketplaceProduct[];
  stagedRequests: MarketplaceInstallRequest[];
  batchProductIds: Set<string>;
  targetProject: PlatformProjectRecord;
}

export function marketplaceInstallationDraftSaveRequest(input: {
  draft?: MarketplaceInstallationDraft | null;
  idempotencyKey: string;
  projectId: string;
  projectName: string;
  selectedProducts: MarketplaceProduct[];
  currentProduct: MarketplaceProduct;
  queue: MarketplaceProduct[];
  currentRequest: MarketplaceInstallRequest;
  stagedRequests: MarketplaceInstallRequest[];
}): MarketplaceInstallationDraftSaveRequest {
  const productSelections = uniqueProducts(input.selectedProducts).map((product) => ({
    productId: product.productId,
    storeId: product.storeId,
    version: product.version,
  }));
  const selectedIds = new Set(productSelections.map((selection) => selection.productId));
  if (!selectedIds.has(input.currentProduct.productId)) {
    productSelections.push({
      productId: input.currentProduct.productId,
      storeId: input.currentProduct.storeId,
      version: input.currentProduct.version,
    });
  }
  const items = upsertRequest(input.stagedRequests, input.currentRequest);
  return {
    ...(input.draft
      ? { draftId: input.draft.draftId, expectedUpdatedAt: input.draft.updatedAt }
      : {}),
    idempotencyKey: input.idempotencyKey,
    projectId: input.projectId,
    projectName: input.projectName,
    productSelections,
    currentProductId: input.currentProduct.productId,
    remainingProductIds: uniqueIds(input.queue.map((product) => product.productId)),
    items,
  };
}

export function marketplaceInstallationDraftResumeState(
  draft: MarketplaceInstallationDraft,
  products: MarketplaceProduct[],
  versions: MarketplaceProductVersion[],
  projects: PlatformProjectRecord[],
): MarketplaceInstallationDraftResumeState {
  const selectedProducts = draft.productSelections.map((selection) => {
    const product = marketplaceDraftProduct(selection, products, versions);
    if (!product) {
      throw new Error(
        `Marketplace installation draft product '${selection.productId}' version '${selection.version}' is no longer available.`,
      );
    }
    return product;
  });
  const byProductId = new Map(selectedProducts.map((product) => [product.productId, product]));
  const currentProduct = byProductId.get(draft.currentProductId);
  if (!currentProduct) {
    throw new Error("Marketplace installation draft current product is no longer available.");
  }
  const currentRequest = draft.items.find((item) => item.productId === currentProduct.productId);
  if (!currentRequest) {
    throw new Error("Marketplace installation draft is missing the current product configuration.");
  }
  const targetProject = projects.find((project) => project.projectId === currentRequest.projectId);
  if (!targetProject) {
    throw new Error("Marketplace installation draft target project is no longer writable.");
  }
  const queue = draft.remainingProductIds.map((productId) => {
    const product = byProductId.get(productId);
    if (!product) throw new Error(`Marketplace installation draft product '${productId}' is unavailable.`);
    return product;
  });
  if (!queue.some((product) => product.productId === currentProduct.productId)) {
    queue.unshift(currentProduct);
  }
  return {
    currentProduct,
    currentRequest: structuredClone(currentRequest),
    queue,
    stagedRequests: draft.items
      .filter((item) => item.productId !== currentProduct.productId)
      .map((item) => structuredClone(item)),
    batchProductIds: new Set(selectedProducts.map((product) => product.productId)),
    targetProject,
  };
}

function marketplaceDraftProduct(
  selection: MarketplaceInstallationDraft["productSelections"][number],
  products: MarketplaceProduct[],
  versions: MarketplaceProductVersion[],
): MarketplaceProduct | undefined {
  const version = versions.find((candidate) =>
    candidate.productId === selection.productId
    && candidate.version === selection.version
    && candidate.product.storeId === selection.storeId
  );
  if (version) return version.product;
  return products.find((candidate) =>
    candidate.productId === selection.productId
    && candidate.storeId === selection.storeId
    && candidate.version === selection.version
  );
}

function upsertRequest(
  requests: MarketplaceInstallRequest[],
  current: MarketplaceInstallRequest,
): MarketplaceInstallRequest[] {
  return [
    ...requests.filter((request) => request.productId !== current.productId),
    structuredClone(current),
  ];
}

function uniqueProducts(products: MarketplaceProduct[]): MarketplaceProduct[] {
  const seen = new Set<string>();
  return products.filter((product) => {
    if (seen.has(product.productId)) return false;
    seen.add(product.productId);
    return true;
  });
}

function uniqueIds(values: string[]): string[] {
  return [...new Set(values)];
}
