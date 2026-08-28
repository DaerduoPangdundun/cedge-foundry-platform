import { createHash } from "node:crypto";
import type {
  MarketplaceCatalogSeed,
  MarketplaceDependencyGraph,
  MarketplaceDependencyGraphEdge,
  MarketplaceDependencyGraphNode,
  MarketplaceInstallRequest,
  MarketplaceInstallation,
  MarketplaceInstallationBatchRequest,
  MarketplaceLinkedProduct,
  MarketplaceLinkedProductInstallationReference,
  MarketplaceProduct
} from "#shared/marketplace";
import {
  getMarketplaceProduct,
  MarketplaceError
} from "../core/marketplace.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import { marketplaceVersionSatisfiesRange } from "../core/marketplace_dependency_contract.js";

export { marketplaceVersionSatisfiesRange } from "../core/marketplace_dependency_contract.js";

export interface MarketplaceInstallationBatchPlanItem {
  product: MarketplaceProduct;
  request: MarketplaceInstallRequest;
}

export interface MarketplaceInstallationBatchPlan {
  projectId: string;
  projectName: string;
  projectIds: string[];
  referenceProjectIds: string[];
  productIds: string[];
  items: MarketplaceInstallationBatchPlanItem[];
  dependencyGraph: MarketplaceDependencyGraph;
}

export interface MarketplaceInstallationBatchIdentity {
  idempotencyKey: string;
  batchId: string;
  lockKey: string;
  requestFingerprint: string;
}

export function marketplaceInstallationBatchIdentity(
  request: MarketplaceInstallationBatchRequest,
  scope: {
    namespace: string;
    organizationId?: string;
    spaceId?: string;
    projectId?: string;
    projectIds?: string[];
  }
): MarketplaceInstallationBatchIdentity {
  const idempotencyKey = request.idempotencyKey?.trim() ?? "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u.test(idempotencyKey)) {
    throw new MarketplaceError(
      "Marketplace installation batch idempotencyKey must contain 8-200 safe characters."
    );
  }
  const projectIds = [...new Set([
    ...(scope.projectIds ?? []),
    ...(scope.projectId ? [scope.projectId] : []),
  ].map((projectId) => projectId.trim()).filter(Boolean))].sort();
  if (!projectIds.length) {
    throw new MarketplaceError("Marketplace installation batch requires at least one target project.");
  }
  const digest = createHash("sha256").update(JSON.stringify([
    scope.namespace,
    scope.organizationId ?? "",
    scope.spaceId ?? "",
    projectIds,
    idempotencyKey
  ])).digest("hex");
  const requestFingerprint = createHash("sha256")
    .update(canonicalJson({
      projectId: request.projectId?.trim() || scope.projectId,
      projectName: request.projectName?.trim() || "",
      items: request.items
    }))
    .digest("hex");
  return {
    idempotencyKey,
    batchId: `marketplace-batch-${digest.slice(0, 40)}`,
    requestFingerprint,
    lockKey: JSON.stringify([
      "marketplace-installation-batch",
      scope.namespace,
      scope.organizationId ?? "",
      scope.spaceId ?? "",
      projectIds,
      idempotencyKey
    ])
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function marketplaceInstallationBatchItemIdempotencyKey(
  batchIdempotencyKey: string,
  productId: string
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify([batchIdempotencyKey, productId]))
    .digest("hex");
  return `marketplace-batch-item:${digest}`;
}

export function planMarketplaceInstallationBatch(
  catalog: MarketplaceCatalogSeed,
  request: MarketplaceInstallationBatchRequest,
  scopedProjectId?: string,
  existingInstallations: MarketplaceInstallation[] = []
): MarketplaceInstallationBatchPlan {
  if (!Array.isArray(request.items) || request.items.length === 0) {
    throw new MarketplaceError("Marketplace installation batch requires at least one product.");
  }
  if (request.items.length > 25) {
    throw new MarketplaceError("Marketplace installation batch cannot exceed 25 products.");
  }
  const projectId = scopedProjectId?.trim() || request.projectId?.trim() || request.items[0]?.projectId?.trim() || "";
  if (!projectId) {
    throw new MarketplaceError("Marketplace installation batch requires projectId.");
  }
  if (
    request.projectId?.trim()
    && scopedProjectId?.trim()
    && request.projectId.trim() !== scopedProjectId.trim()
  ) {
    throw new MarketplaceError("Marketplace installation batch project scope mismatch.", 403);
  }

  const byId = new Map<string, MarketplaceInstallationBatchPlanItem>();
  for (const item of request.items) {
    const product = getMarketplaceProduct(
      item.productId?.trim() || "",
      catalog,
      item.version
    );
    if (byId.has(product.productId)) {
      throw new MarketplaceError(
        `Marketplace installation batch contains duplicate product '${product.productId}'.`
      );
    }
    const itemProjectId = item.projectId?.trim() || projectId;
    if (!itemProjectId) {
      throw new MarketplaceError(`Marketplace product '${product.productId}' requires a target project.`);
    }
    byId.set(product.productId, {
      product,
      request: {
        ...item,
        productId: product.productId,
        version: product.version,
        projectId: itemProjectId,
        projectName: item.projectName?.trim()
          || (itemProjectId === projectId ? request.projectName?.trim() : "")
          || itemProjectId,
        linkedProductReferences: normalizedLinkedProductReferences(product, item)
      }
    });
  }
  const jobStoreIds = new Set(
    [...byId.values()].map((item) => item.product.storeId),
  );
  if (jobStoreIds.size > 1) {
    throw new MarketplaceError(
      "Marketplace products installed or upgraded in one job must come from the same store.",
      422,
    );
  }
  for (const item of byId.values()) {
    validateMarketplaceResourceInputContracts(item);
  }

  const ordered: MarketplaceInstallationBatchPlanItem[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const graphNodes = new Map<string, MarketplaceDependencyGraphNode>();
  const graphEdges = new Map<string, MarketplaceDependencyGraphEdge>();
  for (const item of byId.values()) {
    graphNodes.set(item.product.productId, {
      productId: item.product.productId,
      productName: item.product.name,
      storeId: item.product.storeId,
      version: item.product.version,
      resolution: "batch"
    });
  }
  const visit = (item: MarketplaceInstallationBatchPlanItem) => {
    const productId = item.product.productId;
    const itemProjectId = item.request.projectId!;
    if (visited.has(productId)) return;
    if (visiting.has(productId)) {
      throw new MarketplaceError(
        `Marketplace installation batch contains a linked product cycle at '${productId}'.`
      );
    }
    visiting.add(productId);
    for (const link of item.product.linkedProducts ?? []) {
      const upstream = byId.get(link.upstreamProductId);
      const requestedReference = linkedProductReference(item.request, link);
      if (upstream && requestedReference) {
        throw new MarketplaceError(
          `Marketplace linked product '${link.upstreamProductId}' cannot be both included in the job and referenced as an existing installation.`
        );
      }
      const expectedInstallationId = requestedReference?.installationId
        || link.sourceInstallationId;
      const installed = existingInstallations.find((candidate) =>
        candidate.status === "installed"
        && candidate.productId === link.upstreamProductId
        && (!expectedInstallationId || candidate.installationId === expectedInstallationId)
        && (requestedReference
          ? candidate.projectId === requestedReference.projectId
          : candidate.projectId === itemProjectId)
      );
      if (!upstream && !installed) {
        const mappingIsRequested = link.mappings.some((mapping) =>
          item.request.inputValues?.[mapping.inputId]?.trim() === mapping.upstreamObjectTypeId
        ) || (link.resourceMappings ?? []).some((mapping) =>
          item.request.inputValues?.[mapping.inputId]?.trim() === mapping.upstreamResourceKey
        );
        if (link.required || link.source !== "same_store" || mappingIsRequested) {
          throw new MarketplaceError(
            requestedReference
              ? `Marketplace linked product reference '${requestedReference.installationId}' for '${link.upstreamProductId}' was not found as an installed product in project '${requestedReference.projectId}'.`
              : `Marketplace linked product '${link.upstreamProductId}' is required by '${productId}' but is not selected in this job or available as a verified installation reference.`
          );
        }
        continue;
      }
      const upstreamProduct = upstream?.product
        ?? getMarketplaceProduct(link.upstreamProductId, catalog, installed?.version);
      validateDependencyLink(link, item.product, upstreamProduct, item.request, installed);
      const resolution = upstream ? "batch" : "installed";
      if (resolution === "installed" && installed) {
        item.request.linkedProductReferences = upsertLinkedProductReference(
          item.request.linkedProductReferences,
          {
            upstreamProductId: link.upstreamProductId,
            upstreamStoreId: link.upstreamStoreId,
            installationId: installed.installationId,
            projectId: installed.projectId
          }
        );
      }
      if (!graphNodes.has(upstreamProduct.productId)) {
        graphNodes.set(upstreamProduct.productId, {
          productId: upstreamProduct.productId,
          productName: upstreamProduct.name,
          storeId: upstreamProduct.storeId,
          version: upstreamProduct.version,
          resolution,
          ...(resolution === "installed" && installed?.installationId
            ? { sourceInstallationId: installed.installationId }
            : {}),
          ...(resolution === "installed" && installed?.projectId
            ? { sourceProjectId: installed.projectId }
            : {}),
        });
      } else {
        const existingNode = graphNodes.get(upstreamProduct.productId)!;
        if (
          existingNode.resolution !== resolution
          || existingNode.sourceInstallationId !== installed?.installationId
          || existingNode.sourceProjectId !== installed?.projectId
        ) {
          throw new MarketplaceError(
            `Marketplace linked product '${upstreamProduct.productId}' must use one consistent batch or existing-installation resolution per job.`
          );
        }
      }
      graphEdges.set([
        item.product.productId,
        link.source,
        link.upstreamStoreId,
        link.upstreamProductId,
        installed?.installationId ?? link.sourceInstallationId ?? ""
      ].join("\u0000"), {
        downstreamProductId: item.product.productId,
        upstreamProductId: upstreamProduct.productId,
        upstreamStoreId: upstreamProduct.storeId,
        source: link.source,
        versionRange: link.versionRange,
        required: Boolean(link.required),
        resolution,
        ...(installed?.installationId
          ? { sourceInstallationId: installed.installationId }
          : link.sourceInstallationId
            ? { sourceInstallationId: link.sourceInstallationId }
            : {}),
        ...(installed?.projectId ? { sourceProjectId: installed.projectId } : {}),
        objectMappingCount: link.mappings.length,
        resourceMappingCount: link.resourceMappings?.length ?? 0
      });
      if (upstream) visit(upstream);
    }
    visiting.delete(productId);
    visited.add(productId);
    ordered.push(item);
  };
  for (const item of byId.values()) visit(item);

  return {
    projectId,
    projectName: request.projectName?.trim() || projectId,
    projectIds: [...new Set(ordered.map((item) => item.request.projectId!))],
    referenceProjectIds: [...new Set([...graphNodes.values()].flatMap((node) =>
      node.resolution === "installed" && node.sourceProjectId ? [node.sourceProjectId] : []
    ))],
    productIds: ordered.map((item) => item.product.productId),
    items: ordered,
    dependencyGraph: {
      schemaVersion: 1,
      nodes: [...graphNodes.values()].sort((left, right) => (
        (ordered.findIndex((item) => item.product.productId === left.productId)
          - ordered.findIndex((item) => item.product.productId === right.productId))
        || left.productId.localeCompare(right.productId)
      )),
      edges: [...graphEdges.values()].sort((left, right) => (
        left.downstreamProductId.localeCompare(right.downstreamProductId)
        || left.upstreamProductId.localeCompare(right.upstreamProductId)
        || left.source.localeCompare(right.source)
      ))
    }
  };
}

function validateMarketplaceResourceInputContracts(
  item: MarketplaceInstallationBatchPlanItem
): void {
  for (const input of item.product.inputs.filter((candidate) =>
    candidate.type === "marketplace_resource"
  )) {
    const mappings = (item.product.linkedProducts ?? []).flatMap((link) =>
      (link.resourceMappings ?? []).filter((mapping) => mapping.inputId === input.id)
    );
    const value = item.request.inputValues?.[input.id]?.trim()
      || input.defaultValue?.trim()
      || "";
    if (!mappings.length) {
      if (input.required || value) {
        throw new MarketplaceError(
          `Marketplace resource input '${input.id}' has no governed upstream output mapping.`
        );
      }
      continue;
    }
    if (input.required && !value) {
      throw new MarketplaceError(`missing required input: ${input.id}`);
    }
    if (value && !mappings.some((mapping) => mapping.upstreamResourceKey === value)) {
      throw new MarketplaceError(
        `Marketplace linked resource input '${input.id}' must map to a declared upstream output.`
      );
    }
  }
}

function validateDependencyLink(
  link: MarketplaceLinkedProduct,
  downstream: MarketplaceProduct,
  upstream: MarketplaceProduct,
  request: MarketplaceInstallRequest,
  installed?: MarketplaceInstallation
): void {
  if (link.source === "same_store" && link.upstreamStoreId !== downstream.storeId) {
    throw new MarketplaceError(
      `Marketplace linked product '${link.upstreamProductId}' is not from the same store as '${downstream.productId}'.`
    );
  }
  if (link.source === "cross_store" && link.upstreamStoreId === downstream.storeId) {
    throw new MarketplaceError(
      `Marketplace cross-store dependency '${link.upstreamProductId}' must reference a different store.`
    );
  }
  if (link.source === "installation") {
    if (!link.sourceInstallationId) {
      throw new MarketplaceError(
        `Marketplace installation dependency '${link.upstreamProductId}' must name sourceInstallationId.`
      );
    }
    if (!installed || installed.installationId !== link.sourceInstallationId) {
      throw new MarketplaceError(
        `Marketplace installation dependency '${link.upstreamProductId}' is not satisfied by the requested existing installation.`
      );
    }
  }
  if (link.upstreamStoreId !== upstream.storeId || link.upstreamProductId !== upstream.productId) {
    throw new MarketplaceError(
      `Marketplace dependency '${link.upstreamProductId}' does not match its verified upstream product.`
    );
  }
  if (!marketplaceVersionSatisfiesRange(upstream.version, link.versionRange)) {
    throw new MarketplaceError(
      `Marketplace linked product '${link.upstreamProductId}' version '${upstream.version}' does not satisfy '${link.versionRange}'.`
    );
  }
  const downstreamInputs = new Map(downstream.inputs.map((input) => [input.id, input]));
  const upstreamObjectIds = new Set(upstream.content.ontologyObjects.map((item) => item.definition.id));
  for (const mapping of link.mappings) {
    const input = downstreamInputs.get(mapping.inputId);
    if (input?.ontologyObjectDependency?.sourceObjectTypeId !== mapping.sourceObjectTypeId) {
      throw new MarketplaceError(
        `Marketplace linked input '${mapping.inputId}' does not match the downstream Ontology dependency contract.`
      );
    }
    if (!upstreamObjectIds.has(mapping.upstreamObjectTypeId)) {
      throw new MarketplaceError(
        `Marketplace linked input '${mapping.inputId}' does not map to a verified upstream Ontology output.`
      );
    }
    const value = request.inputValues?.[mapping.inputId]?.trim();
    if (value !== mapping.upstreamObjectTypeId) {
      throw new MarketplaceError(
        `Marketplace linked input '${mapping.inputId}' must map to verified upstream output '${mapping.upstreamObjectTypeId}'.`
      );
    }
  }
  const upstreamResources = marketplaceProductResourceManifest(upstream).resources;
  for (const mapping of link.resourceMappings ?? []) {
    const input = downstreamInputs.get(mapping.inputId);
    if (
      input?.type !== "marketplace_resource"
      || input.resourceDependency?.sourceResourceKey !== mapping.sourceResourceKey
    ) {
      throw new MarketplaceError(
        `Marketplace linked resource input '${mapping.inputId}' does not match the downstream resource dependency contract.`
      );
    }
    const upstreamResource = upstreamResources.find((resource) =>
      marketplaceResourceKey(resource.kind, resource.resourceId) === mapping.upstreamResourceKey
    );
    if (!upstreamResource) {
      throw new MarketplaceError(
        `Marketplace linked resource input '${mapping.inputId}' does not map to a verified upstream output.`
      );
    }
    if (upstreamResource.strategy === "unsupported" || upstreamResource.strategy === "metadata_only") {
      throw new MarketplaceError(
        `Marketplace linked resource input '${mapping.inputId}' maps to a non-installable upstream output '${mapping.upstreamResourceKey}'.`
      );
    }
    const value = request.inputValues?.[mapping.inputId]?.trim();
    if (value !== mapping.upstreamResourceKey) {
      throw new MarketplaceError(
        `Marketplace linked resource input '${mapping.inputId}' must map to verified upstream output '${mapping.upstreamResourceKey}'.`
      );
    }
  }
}

function normalizedLinkedProductReferences(
  product: MarketplaceProduct,
  request: MarketplaceInstallRequest,
): MarketplaceLinkedProductInstallationReference[] {
  const references = request.linkedProductReferences ?? [];
  if (references.length > 25) {
    throw new MarketplaceError(`Marketplace product '${product.productId}' cannot reference more than 25 linked installations.`);
  }
  const links = new Set((product.linkedProducts ?? []).map((link) =>
    `${link.upstreamStoreId}\u0000${link.upstreamProductId}`
  ));
  const normalized = references.map((reference) => ({
    upstreamProductId: reference.upstreamProductId?.trim() || "",
    upstreamStoreId: reference.upstreamStoreId?.trim() || "",
    installationId: reference.installationId?.trim() || "",
    projectId: reference.projectId?.trim() || "",
  }));
  const keys = new Set<string>();
  for (const reference of normalized) {
    if (!reference.upstreamProductId || !reference.upstreamStoreId || !reference.installationId || !reference.projectId) {
      throw new MarketplaceError(`Marketplace product '${product.productId}' contains an incomplete linked installation reference.`);
    }
    const key = `${reference.upstreamStoreId}\u0000${reference.upstreamProductId}`;
    if (!links.has(key)) {
      throw new MarketplaceError(
        `Marketplace product '${product.productId}' references an installation that is not a declared linked product.`
      );
    }
    if (keys.has(key)) {
      throw new MarketplaceError(
        `Marketplace product '${product.productId}' contains duplicate existing-installation selections for '${reference.upstreamProductId}'.`
      );
    }
    keys.add(key);
  }
  return normalized;
}

function linkedProductReference(
  request: MarketplaceInstallRequest,
  link: MarketplaceLinkedProduct,
): MarketplaceLinkedProductInstallationReference | undefined {
  return request.linkedProductReferences?.find((reference) =>
    reference.upstreamProductId === link.upstreamProductId
    && reference.upstreamStoreId === link.upstreamStoreId
  );
}

function upsertLinkedProductReference(
  references: MarketplaceLinkedProductInstallationReference[] | undefined,
  reference: MarketplaceLinkedProductInstallationReference,
): MarketplaceLinkedProductInstallationReference[] {
  return [
    ...(references ?? []).filter((candidate) =>
      candidate.upstreamProductId !== reference.upstreamProductId
      || candidate.upstreamStoreId !== reference.upstreamStoreId
    ),
    reference,
  ];
}
