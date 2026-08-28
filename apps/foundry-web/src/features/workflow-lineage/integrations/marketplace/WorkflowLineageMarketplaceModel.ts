import type { MarketplaceProduct, MarketplaceStore } from "../../../../shared/types";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";

type MarketplaceProductContentKey =
  | "ontologyObjects"
  | "actionTypes"
  | "functions"
  | "workshopModules"
  | "toolboxes"
  | "scenarios"
  | "codeTemplates"
  | "dataSources";

export type WorkflowLineageMarketplacePackageAudit = {
  product: MarketplaceProduct;
  nodeIds: string[];
  missingResourceIds: string[];
  missingInputIds: string[];
};

export function localMarketplaceStores(stores: readonly MarketplaceStore[]): MarketplaceStore[] {
  return stores
    .filter((store) => store.kind === "local")
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function marketplaceProductsForStore(
  products: readonly MarketplaceProduct[],
  storeId: string | null
): MarketplaceProduct[] {
  if (!storeId) return [];
  return products
    .filter((product) => product.storeId === storeId)
    .sort((left, right) => left.name.localeCompare(right.name) || left.productId.localeCompare(right.productId));
}

export function marketplaceProductNodeIds(
  product: MarketplaceProduct,
  nodes: readonly WorkflowLineageNode[]
): string[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const nodeIds = new Set<string>();
  const addDirect = (id: string | undefined) => {
    if (id && nodeById.has(id)) nodeIds.add(id);
  };
  const addResource = (resourceId: string | undefined) => {
    if (!resourceId) return;
    nodes.forEach((node) => {
      if (node.resourceId === resourceId) nodeIds.add(node.id);
    });
  };

  product.content.ontologyObjects.forEach((entry) => {
    const resourceId = marketplaceDefinitionId(entry);
    if (resourceId) addDirect(`ontology-${resourceId}`);
  });
  product.content.actionTypes.forEach((entry) => {
    const resourceId = marketplaceDefinitionId(entry);
    if (resourceId) addDirect(`action-${resourceId}`);
  });
  product.content.functions?.forEach((entry) => {
    const resourceId = marketplaceDefinitionId(entry);
    if (resourceId) addDirect(`aip-${resourceId}`);
  });
  product.content.workshopModules?.forEach((moduleId) => {
    addResource(moduleId);
    addDirect(`workshop-${sanitizeNodeId(moduleId)}`);
  });
  product.content.toolboxes.forEach((resourceId) => addResource(resourceId));
  product.content.scenarios.forEach((resourceId) => addResource(resourceId));
  product.content.codeTemplates.forEach((resourceId) => addResource(resourceId));
  product.content.dataSources.forEach((resourceId) => addResource(resourceId));

  // Marketplace payloads can use the application/draft id rather than the
  // node's resourceId. Keep this lookup payload-aware without making the
  // graph builder invent synthetic nodes for unavailable resources.
  const payloadResourceIds = new Set([
    ...(product.content.workshopModules ?? []),
    ...product.content.toolboxes,
    ...product.content.scenarios,
    ...product.content.codeTemplates,
    ...product.content.dataSources
  ]);
  nodes.forEach((node) => {
    if (!node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return;
    const payload = node.payload as Record<string, unknown>;
    for (const key of ["id", "draftId", "applicationId", "producerAppId", "resourceId", "assetId"]) {
      const value = payload[key];
      if (typeof value === "string" && payloadResourceIds.has(value)) nodeIds.add(node.id);
    }
  });

  return Array.from(nodeIds);
}

export function auditMarketplaceProduct(
  product: MarketplaceProduct,
  nodes: readonly WorkflowLineageNode[]
): WorkflowLineageMarketplacePackageAudit {
  const nodeIds = marketplaceProductNodeIds(product, nodes);
  const expectedResources = marketplaceProductResourceIds(product);
  const missingResourceIds = expectedResources.filter((resourceId) => !nodeIds.some((nodeId) => {
    const node = nodes.find((candidate) => candidate.id === nodeId);
    return node ? nodeMatchesMarketplaceResource(node, resourceId) : false;
  }));
  const missingInputIds = product.inputs
    .filter((input) => input.required)
    .filter((input) => {
      const dependencyId = input.ontologyObjectDependency?.sourceObjectTypeId
        ?? input.dataSourceDependency?.sourceDataSourceId;
      if (dependencyId) return !nodes.some((node) => nodeMatchesMarketplaceResource(node, dependencyId));
      return !input.defaultValue?.trim();
    })
    .map((input) => input.id);

  return { product, nodeIds, missingResourceIds, missingInputIds };
}

export function marketplaceProductResourceIds(product: MarketplaceProduct): string[] {
  const resources = [
    ...product.content.ontologyObjects.map(marketplaceDefinitionId),
    ...product.content.actionTypes.map(marketplaceDefinitionId),
    ...(product.content.functions?.map(marketplaceDefinitionId) ?? []),
    ...(product.content.workshopModules ?? []),
    ...product.content.toolboxes,
    ...product.content.scenarios,
    ...product.content.codeTemplates,
    ...product.content.dataSources
  ];
  return Array.from(new Set(resources.filter((value): value is string => typeof value === "string" && Boolean(value))));
}

export function marketplaceProductContentCounts(product: MarketplaceProduct): Record<MarketplaceProductContentKey, number> {
  return {
    ontologyObjects: product.content.ontologyObjects.length,
    actionTypes: product.content.actionTypes.length,
    functions: product.content.functions?.length ?? 0,
    workshopModules: product.content.workshopModules?.length ?? 0,
    toolboxes: product.content.toolboxes.length,
    scenarios: product.content.scenarios.length,
    codeTemplates: product.content.codeTemplates.length,
    dataSources: product.content.dataSources.length
  };
}

function sanitizeNodeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9:_-]+/g, "-");
}

function marketplaceDefinitionId(entry: unknown): string | undefined {
  if (typeof entry === "string" && entry.trim()) return entry.trim();
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return undefined;
  const definition = (entry as { definition?: unknown }).definition;
  if (typeof definition === "string" && definition.trim()) return definition.trim();
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) return undefined;
  const id = (definition as { id?: unknown }).id;
  return typeof id === "string" && id.trim() ? id.trim() : undefined;
}

function nodeMatchesMarketplaceResource(node: WorkflowLineageNode, resourceId: string): boolean {
  if (node.resourceId === resourceId || node.id === resourceId) return true;
  if (node.id.replace(/^(ontology|action|aip|workshop)-/, "") === resourceId) return true;
  if (!node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return false;
  const payload = node.payload as Record<string, unknown>;
  return ["id", "draftId", "applicationId", "producerAppId", "resourceId", "assetId"].some((key) => payload[key] === resourceId);
}
