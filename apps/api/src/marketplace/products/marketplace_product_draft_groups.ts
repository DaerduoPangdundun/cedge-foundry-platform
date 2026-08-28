import { randomUUID } from "node:crypto";
import type {
  MarketplaceCatalogSeed,
  MarketplaceLinkedProduct,
  MarketplaceProduct,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDraftGroup,
  MarketplaceProductDraftGroupDraftResponse,
  MarketplaceProductDraftGroupEdge,
  MarketplaceProductDraftGroupPreviewResponse,
  MarketplaceProductDraftGroupPublishRequest,
  MarketplaceProductDraftGroupPublishResponse,
  MarketplaceProductDraftGroupRequest,
  MarketplaceProductInput,
  MarketplaceProductPublicationPolicy,
} from "#shared/marketplace";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord,
  FoundryConfigTransitionRequest,
} from "#shared/foundry-config";
import { MarketplaceError } from "../core/marketplace_error.js";
import type { ExternalizedMarketplaceProduct } from "../packages/marketplace_product_blob_package.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey,
} from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceLinkedStoreIdsByStore,
  marketplaceProductsWithDependencyLinks,
} from "./marketplace_linked_products.js";

export const MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE = "marketplace_product_draft_group";
export const MARKETPLACE_PRODUCT_DRAFT_GROUP_MAX_PRODUCTS = 25;
export const MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT = 500;

export interface MarketplaceProductDraftGroupPreviewContext {
  projectId: string;
  catalog: MarketplaceCatalogSeed;
  previewProduct: (
    request: MarketplaceProductAuthoringRequest,
  ) => Promise<MarketplaceProductAuthoringPreviewResponse>;
}

interface MarketplaceProductDraftGroupPayload {
  marketplaceDraftGroup: MarketplaceProductDraftGroup;
  marketplaceProduct: MarketplaceProduct;
  marketplaceProductPublicationPolicy: MarketplaceProductPublicationPolicy;
  marketplaceProductPackageRef?: ExternalizedMarketplaceProduct["packageReference"];
  marketplaceDependencies: MarketplaceProductAuthoringPreviewResponse["dependencies"];
}

export function marketplaceProductDraftGroupId(candidate?: string): string {
  const value = candidate?.trim() || `marketplace-draft-group-${randomUUID()}`;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/u.test(value)) {
    throw new MarketplaceError(
      "Marketplace product draft group ID must contain 3-128 safe characters.",
    );
  }
  return value;
}

export async function previewMarketplaceProductDraftGroup(
  request: MarketplaceProductDraftGroupRequest,
  context: MarketplaceProductDraftGroupPreviewContext,
): Promise<MarketplaceProductDraftGroupPreviewResponse> {
  const normalized = normalizeGroupRequest(request, context.projectId);
  const initialPreviews = await Promise.all(
    normalized.products.map((product) => context.previewProduct(product)),
  );
  const resolvedProducts = normalized.products.map(cloneAuthoringRequest);
  const promotionIssues: string[] = [];
  const changedProductIds = new Set<string>();
  const seenMoves = new Set<string>();

  for (const move of normalized.inputMoves ?? []) {
    const moveKey = `${move.downstreamProductId}\u0000${move.inputId}`;
    if (seenMoves.has(moveKey)) {
      promotionIssues.push(
        `Input '${move.inputId}' on '${move.downstreamProductId}' is assigned more than once.`,
      );
      continue;
    }
    seenMoves.add(moveKey);
    if (move.downstreamProductId === move.upstreamProductId) {
      promotionIssues.push(
        `Input '${move.inputId}' cannot be promoted into its own product '${move.downstreamProductId}'.`,
      );
      continue;
    }
    const downstreamIndex = normalized.products.findIndex(
      (product) => product.productId === move.downstreamProductId,
    );
    const upstreamIndex = normalized.products.findIndex(
      (product) => product.productId === move.upstreamProductId,
    );
    if (downstreamIndex < 0 || upstreamIndex < 0) {
      promotionIssues.push(
        `Input move '${move.downstreamProductId}:${move.inputId}' must reference two products in the draft group.`,
      );
      continue;
    }
    const input = initialPreviews[downstreamIndex]?.product.inputs.find(
      (candidate) => candidate.id === move.inputId,
    );
    if (!input) {
      promotionIssues.push(
        `Input '${move.inputId}' was not found on draft product '${move.downstreamProductId}'.`,
      );
      continue;
    }
    const promoted = promoteInputToProduct(input, resolvedProducts[upstreamIndex]!);
    if (typeof promoted === "string") {
      promotionIssues.push(
        `Input '${move.inputId}' cannot be added to '${move.upstreamProductId}': ${promoted}`,
      );
      continue;
    }
    resolvedProducts[upstreamIndex] = promoted;
    changedProductIds.add(move.upstreamProductId);
  }

  const previews = await Promise.all(
    resolvedProducts.map((product, index) =>
      changedProductIds.has(product.productId)
        ? context.previewProduct(product)
        : Promise.resolve(initialPreviews[index]!),
    ),
  );
  const groupIds = new Set(previews.map((preview) => preview.product.productId));
  const relinkableProducts = previews.map((preview) => ({
    ...preview.product,
    linkedProducts: (preview.product.linkedProducts ?? []).filter(
      (link) => !groupIds.has(link.upstreamProductId),
    ),
  }));
  const publishedCandidates = context.catalog.products.filter(
    (product) => !groupIds.has(product.productId),
  );
  const linkedStoreIdsByStore = marketplaceLinkedStoreIdsByStore(context.catalog.stores);
  const linkedProducts = marketplaceProductsWithDependencyLinks(
    relinkableProducts,
    [...relinkableProducts, ...publishedCandidates],
    { linkedStoreIdsByStore },
  );
  const linkedPreviews = previews.map((preview, index) => ({
    ...preview,
    product: linkedProducts[index]!,
  }));
  const graph = draftGroupGraph(linkedProducts, context.catalog.products);
  const issueSet = new Set<string>(promotionIssues);
  for (const preview of linkedPreviews) {
    for (const issue of preview.validation.issues) {
      issueSet.add(`${preview.product.name}: ${issue}`);
    }
  }
  for (const issue of duplicateGroupOutputIssues(linkedProducts)) issueSet.add(issue);
  for (const issue of graph.issues) issueSet.add(issue);
  validateRequestedMoves(normalized, linkedProducts, issueSet);
  const publishOrder = topologicalPublishOrder(
    linkedProducts.map((product) => product.productId),
    graph.edges,
    issueSet,
  );
  const warningSet = new Set(graph.warnings);
  const group: MarketplaceProductDraftGroup = {
    schemaVersion: 1,
    groupId: normalized.groupId!,
    storeId: normalized.storeId,
    title: normalized.title,
    projectId: context.projectId,
    status: "draft",
    productIds: linkedProducts.map((product) => product.productId),
    publishOrder,
    nodes: graph.nodes,
    edges: graph.edges,
    validation: {
      ok: issueSet.size === 0,
      issues: [...issueSet],
      warnings: [...warningSet],
    },
  };
  return { group, products: linkedPreviews, resolvedProducts };
}

export function marketplaceProductDraftGroupDraftRequests(
  preview: MarketplaceProductDraftGroupPreviewResponse,
  externalizedProducts: ReadonlyMap<string, ExternalizedMarketplaceProduct>,
  publicationPolicy: MarketplaceProductPublicationPolicy,
  createdBy: string,
): FoundryConfigDraftCreateRequest[] {
  if (!preview.group.validation.ok) {
    throw new MarketplaceError(
      `Marketplace product draft group validation failed: ${preview.group.validation.issues.join(" ")}`,
    );
  }
  return preview.group.publishOrder.map((productId) => {
    const productPreview = preview.products.find(
      (candidate) => candidate.product.productId === productId,
    );
    const externalized = externalizedProducts.get(productId);
    if (!productPreview || !externalized) {
      throw new MarketplaceError(
        `Marketplace draft group product '${productId}' was not externalized.`,
        500,
      );
    }
    const payload: MarketplaceProductDraftGroupPayload = {
      marketplaceDraftGroup: preview.group,
      marketplaceProduct: externalized.descriptor,
      marketplaceProductPublicationPolicy: publicationPolicy,
      ...(externalized.packageReference
        ? { marketplaceProductPackageRef: externalized.packageReference }
        : {}),
      marketplaceDependencies: productPreview.dependencies,
    };
    return {
      kind: "workspace",
      title: `${preview.group.title}: ${productPreview.product.name}`,
      createdBy,
      projectId: preview.group.projectId,
      resourceId: preview.group.groupId,
      resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
      payload,
      notes: [
        `Marketplace draft group: ${preview.group.title}`,
        `Dependency order: ${preview.group.publishOrder.join(" -> ")}`,
        "Publish the draft group through Marketplace so upstream products are finalized first.",
      ],
    };
  });
}

export function marketplaceProductDraftGroupFromDrafts(
  drafts: readonly FoundryConfigDraftRecord[],
  expectedGroupId?: string,
): MarketplaceProductDraftGroup | null {
  const members = drafts.flatMap((draft) => {
    const payload = marketplaceDraftGroupPayload(draft.payload);
    if (!payload) return [];
    if (expectedGroupId && payload.marketplaceDraftGroup.groupId !== expectedGroupId) return [];
    return [{ draft, payload }];
  });
  if (!members.length) return null;
  const header = members[0]!.payload.marketplaceDraftGroup;
  const issueSet = new Set(header.validation.issues);
  const byProductId = new Map<string, typeof members[number]>();
  for (const member of members) {
    if (member.payload.marketplaceDraftGroup.groupId !== header.groupId) continue;
    const productId = member.payload.marketplaceProduct.productId;
    if (byProductId.has(productId)) {
      issueSet.add(`Draft group contains duplicate member drafts for '${productId}'.`);
    } else {
      byProductId.set(productId, member);
    }
  }
  const nodes = header.nodes.map((node) => {
    if (node.scope !== "group") return node;
    const member = byProductId.get(node.productId);
    if (!member) {
      issueSet.add(`Draft group member '${node.productId}' is missing.`);
      return node;
    }
    return {
      ...node,
      draftId: member.draft.draftId,
      draftStatus: member.draft.status,
    };
  });
  const memberStatuses = header.productIds.map(
    (productId) => byProductId.get(productId)?.draft.status,
  );
  if (memberStatuses.some((status) => status === "rejected")) {
    issueSet.add("One or more product drafts in the group were rejected.");
  }
  const status = memberStatuses.every((status) => status === "published")
    ? "published"
    : memberStatuses.some((status) => status === "rejected")
      ? "failed"
      : memberStatuses.some((status) => status === "published")
        ? "partially_published"
        : "draft";
  return {
    ...header,
    status,
    nodes,
    validation: {
      ...header.validation,
      ok: issueSet.size === 0,
      issues: [...issueSet],
    },
    createdAt: members.map(({ draft }) => draft.createdAt).sort()[0],
    createdBy: members.map(({ draft }) => draft.createdBy).find(Boolean),
    updatedAt: members.map(({ draft }) => draft.updatedAt).sort().at(-1),
  };
}

export function marketplaceProductDraftGroupsFromDrafts(
  drafts: readonly FoundryConfigDraftRecord[],
): MarketplaceProductDraftGroup[] {
  const byGroupId = new Map<string, FoundryConfigDraftRecord[]>();
  for (const draft of drafts) {
    const payload = marketplaceDraftGroupPayload(draft.payload);
    if (!payload) continue;
    const groupId = payload.marketplaceDraftGroup.groupId;
    const groupDrafts = byGroupId.get(groupId) ?? [];
    groupDrafts.push(draft);
    byGroupId.set(groupId, groupDrafts);
  }
  return [...byGroupId.entries()].flatMap(([groupId, groupDrafts]) => {
    const group = marketplaceProductDraftGroupFromDrafts(groupDrafts, groupId);
    return group ? [group] : [];
  }).sort((left, right) =>
    (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")
      || left.title.localeCompare(right.title)
  );
}

export async function publishMarketplaceProductDraftGroup(
  drafts: readonly FoundryConfigDraftRecord[],
  actor: string,
  request: MarketplaceProductDraftGroupPublishRequest,
  publishDraft: (
    draftId: string,
    transition: FoundryConfigTransitionRequest,
  ) => Promise<FoundryConfigDraftRecord>,
): Promise<MarketplaceProductDraftGroupPublishResponse> {
  const group = marketplaceProductDraftGroupFromDrafts(drafts);
  if (!group) throw new MarketplaceError("Marketplace product draft group was not found.", 404);
  if (!group.validation.ok) {
    throw new MarketplaceError(
      `Marketplace product draft group cannot publish: ${group.validation.issues.join(" ")}`,
      409,
    );
  }
  const memberByProductId = new Map<string, FoundryConfigDraftRecord>();
  for (const draft of drafts) {
    const payload = marketplaceDraftGroupPayload(draft.payload);
    if (payload?.marketplaceDraftGroup.groupId === group.groupId) {
      memberByProductId.set(payload.marketplaceProduct.productId, draft);
    }
  }
  const currentDrafts = [...drafts];
  const items: MarketplaceProductDraftGroupPublishResponse["items"] = group.publishOrder.map((productId) => {
    const draft = memberByProductId.get(productId)!;
    return {
      productId,
      draftId: draft?.draftId ?? "",
      status: "not_attempted",
    };
  });
  for (let index = 0; index < group.publishOrder.length; index += 1) {
    const productId = group.publishOrder[index]!;
    const draft = memberByProductId.get(productId);
    const item = items[index]!;
    if (!draft) {
      items[index] = { ...item, status: "failed", error: "Draft group member is missing." };
      return failedPublishResponse(group, currentDrafts, items);
    }
    if (draft.status === "published") {
      items[index] = { ...item, status: "already_published" };
      continue;
    }
    const unpublishedUpstream = group.edges.find((edge) =>
      edge.scope === "group"
      && edge.status === "ready"
      && edge.downstreamProductId === productId
      && memberByProductId.get(edge.upstreamProductId)?.status !== "published"
    );
    if (unpublishedUpstream) {
      items[index] = {
        ...item,
        status: "failed",
        error: `Upstream draft '${unpublishedUpstream.upstreamProductId}' is not published.`,
      };
      return failedPublishResponse(group, currentDrafts, items);
    }
    try {
      const published = await publishDraft(draft.draftId, {
        actor,
        ...(request.changeTicket?.trim() ? { changeTicket: request.changeTicket.trim() } : {}),
        ...(request.notes?.length ? { notes: request.notes } : {}),
      });
      memberByProductId.set(productId, published);
      const draftIndex = currentDrafts.findIndex((candidate) => candidate.draftId === draft.draftId);
      if (draftIndex >= 0) currentDrafts[draftIndex] = published;
      items[index] = { ...item, status: "published" };
    } catch (error) {
      items[index] = {
        ...item,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      };
      return failedPublishResponse(group, currentDrafts, items);
    }
  }
  return {
    ok: true,
    group: marketplaceProductDraftGroupFromDrafts(currentDrafts, group.groupId) ?? group,
    items,
  };
}

function failedPublishResponse(
  group: MarketplaceProductDraftGroup,
  drafts: readonly FoundryConfigDraftRecord[],
  items: MarketplaceProductDraftGroupPublishResponse["items"],
): MarketplaceProductDraftGroupPublishResponse {
  const rebuilt = marketplaceProductDraftGroupFromDrafts(drafts, group.groupId) ?? group;
  return {
    ok: false,
    group: {
      ...rebuilt,
      status: rebuilt.status === "partially_published" ? "partially_published" : "failed",
    },
    items,
  };
}

function normalizeGroupRequest(
  request: MarketplaceProductDraftGroupRequest,
  projectId: string,
): MarketplaceProductDraftGroupRequest & { groupId: string } {
  const title = request.title?.trim() ?? "";
  const storeId = request.storeId?.trim() ?? "";
  if (!projectId.trim()) throw new MarketplaceError("Marketplace product draft group requires projectId.");
  if (!title || title.length > 160) {
    throw new MarketplaceError("Marketplace product draft group title must contain 1-160 characters.");
  }
  if (!storeId) throw new MarketplaceError("Marketplace product draft group requires storeId.");
  if (!Array.isArray(request.products) || request.products.length < 1) {
    throw new MarketplaceError("Marketplace product draft group requires at least one product.");
  }
  if (request.products.length > MARKETPLACE_PRODUCT_DRAFT_GROUP_MAX_PRODUCTS) {
    throw new MarketplaceError(
      `Marketplace product draft group cannot exceed ${MARKETPLACE_PRODUCT_DRAFT_GROUP_MAX_PRODUCTS} products.`,
    );
  }
  const productIds = new Set<string>();
  for (const product of request.products) {
    if (product.storeId !== storeId) {
      throw new MarketplaceError("Every product draft in a group must belong to the selected store.");
    }
    if (productIds.has(product.productId)) {
      throw new MarketplaceError(
        `Marketplace product draft group contains duplicate product '${product.productId}'.`,
      );
    }
    productIds.add(product.productId);
  }
  return {
    ...request,
    groupId: marketplaceProductDraftGroupId(request.groupId),
    storeId,
    title,
    products: request.products.map(cloneAuthoringRequest),
    inputMoves: request.inputMoves?.map((move) => ({ ...move })),
  };
}

function cloneAuthoringRequest(
  request: MarketplaceProductAuthoringRequest,
): MarketplaceProductAuthoringRequest {
  return {
    ...request,
    workshopAppIds: [...request.workshopAppIds],
    manualActionTypeIds: [...(request.manualActionTypeIds ?? [])],
    ontologyObjectTypeIds: [...(request.ontologyObjectTypeIds ?? [])],
    externalOntologyObjectTypeIds: [...(request.externalOntologyObjectTypeIds ?? [])],
    actionTypeIds: [...(request.actionTypeIds ?? [])],
    toolboxes: [...(request.toolboxes ?? [])],
    scenarios: [...(request.scenarios ?? [])],
    vertexGraphs: [...(request.vertexGraphs ?? [])],
    codeTemplates: [...(request.codeTemplates ?? [])],
    dataSources: [...(request.dataSources ?? [])],
    developerApplicationIds: [...(request.developerApplicationIds ?? [])],
    media: [...(request.media ?? [])],
    documents: [...(request.documents ?? [])],
    inputs: request.inputs?.map((input) => ({ ...input })),
    changelog: [...(request.changelog ?? [])],
  };
}

function promoteInputToProduct(
  input: MarketplaceProductInput,
  request: MarketplaceProductAuthoringRequest,
): MarketplaceProductAuthoringRequest | string {
  if (input.ontologyObjectDependency) {
    return {
      ...request,
      ontologyObjectTypeIds: unique([
        ...(request.ontologyObjectTypeIds ?? []),
        input.ontologyObjectDependency.sourceObjectTypeId,
      ]),
    };
  }
  const sourceKey = input.resourceDependency?.sourceResourceKey;
  if (!sourceKey) return "the input is not backed by a portable resource";
  const separator = sourceKey.indexOf(":");
  if (separator <= 0 || separator === sourceKey.length - 1) {
    return "the resource dependency key is invalid";
  }
  const kind = sourceKey.slice(0, separator);
  const resourceId = sourceKey.slice(separator + 1);
  if (request.resourceManifest?.resources.some(
    (resource) => marketplaceResourceKey(resource.kind, resource.resourceId) === sourceKey,
  )) return request;
  switch (kind) {
    case "ontology_object_type":
      return { ...request, ontologyObjectTypeIds: unique([...(request.ontologyObjectTypeIds ?? []), resourceId]) };
    case "action_type":
      return { ...request, manualActionTypeIds: unique([...(request.manualActionTypeIds ?? []), resourceId]) };
    case "toolbox":
      return { ...request, toolboxes: unique([...(request.toolboxes ?? []), resourceId]) };
    case "scenario":
      return { ...request, scenarios: unique([...(request.scenarios ?? []), resourceId]) };
    case "vertex_graph":
      return { ...request, vertexGraphs: unique([...(request.vertexGraphs ?? []), resourceId]) };
    case "code_template":
      return { ...request, codeTemplates: unique([...(request.codeTemplates ?? []), resourceId]) };
    case "data_source":
      return { ...request, dataSources: unique([...(request.dataSources ?? []), resourceId]) };
    case "media":
      return { ...request, media: unique([...(request.media ?? []), resourceId]) };
    case "document":
      return { ...request, documents: unique([...(request.documents ?? []), resourceId]) };
    case "developer_application":
      return {
        ...request,
        developerApplicationIds: unique([...(request.developerApplicationIds ?? []), resourceId]),
      };
    default:
      return `resource kind '${kind}' requires a portable package definition in the target draft`;
  }
}

function draftGroupGraph(
  groupProducts: MarketplaceProduct[],
  publishedProducts: MarketplaceProduct[],
): {
  nodes: MarketplaceProductDraftGroup["nodes"];
  edges: MarketplaceProductDraftGroupEdge[];
  issues: string[];
  warnings: string[];
} {
  const groupIds = new Set(groupProducts.map((product) => product.productId));
  const nodes = new Map<string, MarketplaceProductDraftGroup["nodes"][number]>();
  const edges = new Map<string, MarketplaceProductDraftGroupEdge>();
  const issues: string[] = [];
  const warnings: string[] = [];
  for (const product of groupProducts) {
    nodes.set(product.productId, {
      productId: product.productId,
      productName: product.name,
      version: product.version,
      storeId: product.storeId,
      scope: "group",
    });
    for (const link of product.linkedProducts ?? []) {
      const upstream = groupProducts.find((candidate) => candidate.productId === link.upstreamProductId)
        ?? publishedProducts.find((candidate) => candidate.productId === link.upstreamProductId);
      if (!upstream) continue;
      const scope = groupIds.has(upstream.productId) ? "group" : "published";
      if (scope === "published") {
        nodes.set(`published:${upstream.productId}`, {
          productId: upstream.productId,
          productName: upstream.name,
          version: upstream.version,
          storeId: upstream.storeId,
          scope,
        });
      }
      setGraphEdge(edges, product.productId, link, scope, "ready");
    }
  }

  for (const currentDownstream of publishedProducts) {
    const downstreamDraft = groupProducts.find(
      (candidate) => candidate.productId === currentDownstream.productId,
    );
    for (const existingLink of currentDownstream.linkedProducts ?? []) {
      if (!groupIds.has(existingLink.upstreamProductId)) continue;
      const upstreamDraft = groupProducts.find(
        (candidate) => candidate.productId === existingLink.upstreamProductId,
      )!;
      if (downstreamDraft) {
        const retainedInputIds = linkInputIds(existingLink).filter((inputId) =>
          downstreamDraft.inputs.some((input) => input.id === inputId)
        );
        if (!retainedInputIds.length) continue;
        const replacement = (downstreamDraft.linkedProducts ?? []).find(
          (link) => link.upstreamProductId === upstreamDraft.productId,
        );
        if (replacement && linkSupportedByProduct(replacement, upstreamDraft)) continue;
        setGraphEdge(edges, downstreamDraft.productId, existingLink, "group", "broken");
        issues.push(
          `Draft '${downstreamDraft.name}' still requires outputs removed from '${upstreamDraft.name}'.`,
        );
        continue;
      }
      const status = linkSupportedByProduct(existingLink, upstreamDraft) ? "ready" : "broken";
      nodes.set(`published:${currentDownstream.productId}`, {
        productId: currentDownstream.productId,
        productName: currentDownstream.name,
        version: currentDownstream.version,
        storeId: currentDownstream.storeId,
        scope: "published",
      });
      setGraphEdge(edges, currentDownstream.productId, existingLink, "published", status);
      if (status === "broken") {
        warnings.push(
          `Published downstream product '${currentDownstream.name}' may lose outputs supplied by '${upstreamDraft.name}'; add it to this draft group or restore the outputs.`,
        );
      }
    }
  }
  return {
    nodes: [...nodes.values()].sort((left, right) =>
      (left.scope === right.scope ? 0 : left.scope === "group" ? -1 : 1)
        || left.productName.localeCompare(right.productName)
    ),
    edges: [...edges.values()].sort((left, right) =>
      left.downstreamProductId.localeCompare(right.downstreamProductId)
        || left.upstreamProductId.localeCompare(right.upstreamProductId)
    ),
    issues: unique(issues),
    warnings: unique(warnings),
  };
}

function duplicateGroupOutputIssues(products: MarketplaceProduct[]): string[] {
  const ownerByResourceKey = new Map<string, MarketplaceProduct>();
  const issues: string[] = [];
  for (const product of products) {
    for (const resource of marketplaceProductResourceManifest(product).resources) {
      const key = marketplaceResourceKey(resource.kind, resource.resourceId);
      const owner = ownerByResourceKey.get(key);
      if (owner && owner.productId !== product.productId) {
        issues.push(
          `Output '${key}' is packaged by both '${owner.name}' and '${product.name}'; each group output must have one owning draft.`,
        );
      } else {
        ownerByResourceKey.set(key, product);
      }
    }
  }
  return unique(issues);
}

function setGraphEdge(
  edges: Map<string, MarketplaceProductDraftGroupEdge>,
  downstreamProductId: string,
  link: MarketplaceLinkedProduct,
  scope: MarketplaceProductDraftGroupEdge["scope"],
  status: MarketplaceProductDraftGroupEdge["status"],
): void {
  const key = `${scope}\u0000${downstreamProductId}\u0000${link.upstreamProductId}`;
  const candidate: MarketplaceProductDraftGroupEdge = {
    downstreamProductId,
    upstreamProductId: link.upstreamProductId,
    upstreamStoreId: link.upstreamStoreId,
    scope,
    status,
    inputIds: linkInputIds(link),
    objectMappingCount: link.mappings.length,
    resourceMappingCount: link.resourceMappings?.length ?? 0,
  };
  const previous = edges.get(key);
  if (!previous || previous.status === "ready" && status === "broken") edges.set(key, candidate);
}

function validateRequestedMoves(
  request: MarketplaceProductDraftGroupRequest,
  products: MarketplaceProduct[],
  issues: Set<string>,
): void {
  for (const move of request.inputMoves ?? []) {
    const downstream = products.find((product) => product.productId === move.downstreamProductId);
    const link = downstream?.linkedProducts?.find((candidate) =>
      candidate.upstreamProductId === move.upstreamProductId
      && linkInputIds(candidate).includes(move.inputId)
    );
    if (!link) {
      issues.add(
        `Input '${move.inputId}' on '${move.downstreamProductId}' is not fulfilled by draft '${move.upstreamProductId}'.`,
      );
    }
  }
}

function topologicalPublishOrder(
  productIds: string[],
  edges: MarketplaceProductDraftGroupEdge[],
  issues: Set<string>,
): string[] {
  const orderIndex = new Map(productIds.map((productId, index) => [productId, index]));
  const dependencies = new Map(productIds.map((productId) => [productId, new Set<string>()]));
  for (const edge of edges) {
    if (edge.scope === "group" && edge.status === "ready") {
      dependencies.get(edge.downstreamProductId)?.add(edge.upstreamProductId);
    }
  }
  const ordered: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (productId: string): void => {
    if (visited.has(productId)) return;
    if (visiting.has(productId)) {
      issues.add(`Marketplace product draft group contains a dependency cycle at '${productId}'.`);
      return;
    }
    visiting.add(productId);
    for (const dependency of [...(dependencies.get(productId) ?? [])].sort(
      (left, right) => (orderIndex.get(left) ?? 0) - (orderIndex.get(right) ?? 0),
    )) visit(dependency);
    visiting.delete(productId);
    visited.add(productId);
    ordered.push(productId);
  };
  for (const productId of productIds) visit(productId);
  return ordered;
}

function linkSupportedByProduct(link: MarketplaceLinkedProduct, upstream: MarketplaceProduct): boolean {
  const objectTypeIds = new Set(
    upstream.content.ontologyObjects.map((item) => item.definition.id),
  );
  const resourceKeys = new Set(
    marketplaceProductResourceManifest(upstream).resources.map((resource) =>
      marketplaceResourceKey(resource.kind, resource.resourceId)
    ),
  );
  return link.mappings.every((mapping) =>
    objectTypeIds.has(mapping.upstreamObjectTypeId)
  ) && (link.resourceMappings ?? []).every((mapping) =>
    resourceKeys.has(mapping.upstreamResourceKey)
  );
}

function linkInputIds(link: MarketplaceLinkedProduct): string[] {
  return unique([
    ...link.mappings.map((mapping) => mapping.inputId),
    ...(link.resourceMappings ?? []).map((mapping) => mapping.inputId),
  ]);
}

function marketplaceDraftGroupPayload(value: unknown): MarketplaceProductDraftGroupPayload | null {
  if (!isRecord(value) || !isRecord(value.marketplaceDraftGroup) || !isRecord(value.marketplaceProduct)) {
    return null;
  }
  const group = value.marketplaceDraftGroup as unknown as MarketplaceProductDraftGroup;
  const product = value.marketplaceProduct as unknown as MarketplaceProduct;
  if (
    group.schemaVersion !== 1
    || typeof group.groupId !== "string"
    || !Array.isArray(group.productIds)
    || !Array.isArray(group.publishOrder)
    || typeof product.productId !== "string"
  ) return null;
  return value as unknown as MarketplaceProductDraftGroupPayload;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export type { MarketplaceProductDraftGroupDraftResponse };
