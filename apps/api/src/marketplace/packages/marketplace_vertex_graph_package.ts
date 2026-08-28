import type {
  MarketplaceProductContent,
  MarketplaceVertexGraphPackage,
  MarketplaceVertexObjectSetPackage
} from "#shared/marketplace";
import type { PlatformObjectQueryRequest } from "#shared/objects";
import {
  parseVertexGraphDocumentEnvelope,
  type VertexGraphState
} from "#shared/vertex";

const MAX_VERTEX_GRAPH_OBJECT_SETS = 64;

export function marketplaceVertexGraphPackages(
  content: MarketplaceProductContent
): MarketplaceVertexGraphPackage[] {
  return content.vertexGraphPackages ?? [];
}

export function marketplaceVertexGraphPackageIssues(
  packaged: MarketplaceVertexGraphPackage
): string[] {
  const issues: string[] = [];
  const graphId = textValue(packaged.graphId);
  const title = textValue(packaged.title);
  const document = parseVertexGraphDocumentEnvelope(packaged.document);
  if (!graphId) issues.push("graphId is required");
  if (!title) issues.push("title is required");
  if (!document) {
    issues.push("document must use the current Vertex graph contract");
    return issues;
  }
  if (graphId && document.graph.graphId !== graphId) {
    issues.push("document graphId must match package graphId");
  }
  if (!Array.isArray(packaged.objectSets) || packaged.objectSets.length === 0) {
    issues.push("at least one portable ObjectSet definition is required");
    return issues;
  }
  if (packaged.objectSets.length > MAX_VERTEX_GRAPH_OBJECT_SETS) {
    issues.push(`objectSets exceeds the ${MAX_VERTEX_GRAPH_OBJECT_SETS}-definition package limit`);
  }

  const objectSets = new Map<string, MarketplaceVertexObjectSetPackage>();
  for (const objectSet of packaged.objectSets) {
    const objectSetId = textValue(objectSet.objectSetId);
    if (!objectSetId) {
      issues.push("ObjectSet objectSetId is required");
      continue;
    }
    if (objectSets.has(objectSetId)) {
      issues.push(`ObjectSet '${objectSetId}' is duplicated`);
      continue;
    }
    objectSets.set(objectSetId, objectSet);
    issues.push(...marketplaceVertexObjectSetPackageIssues(objectSet).map((issue) =>
      `ObjectSet '${objectSetId}': ${issue}`
    ));
  }

  for (const graph of [document.graph, ...document.revisions.map((revision) => revision.graph)]) {
    validateGraphObjectSetReferences(graph, objectSets, issues);
  }
  validateDerivationGraph(objectSets, issues);
  return unique(issues);
}

export function marketplaceVertexObjectSetPackageIssues(
  packaged: MarketplaceVertexObjectSetPackage
): string[] {
  const issues: string[] = [];
  if (!textValue(packaged.objectSetId)) issues.push("objectSetId is required");
  if (!textValue(packaged.name)) issues.push("name is required");
  if (!packaged.query || typeof packaged.query !== "object" || Array.isArray(packaged.query)) {
    issues.push("query is required");
    return issues;
  }
  if (!textValue(packaged.query.objectTypeId)) {
    issues.push("query.objectTypeId is required");
  }
  for (const key of [
    "projectId",
    "resourceId",
    "resourceType",
    "scope",
    "securityContextDigest",
    "limit",
    "cursor",
    "objectIdsLimit",
    "objectIdsCursor",
    "timeSeriesBuckets"
  ] as const) {
    if (packaged.query[key] !== undefined) {
      issues.push(`query.${key} is target-owned and cannot be packaged`);
    }
  }
  if (packaged.derivation) {
    issues.push("derivation is not portable until the atomic installer supports governed link-target materialization");
  }
  return issues;
}

export function portableMarketplaceVertexObjectSetQuery(
  query: PlatformObjectQueryRequest
): PlatformObjectQueryRequest {
  return {
    ...(textValue(query.objectTypeId) ? { objectTypeId: textValue(query.objectTypeId) } : {}),
    ...(textValue(query.query) ? { query: textValue(query.query) } : {}),
    ...(query.filters ? { filters: structuredClone(query.filters) } : {}),
    ...(query.filterExpression ? { filterExpression: structuredClone(query.filterExpression) } : {})
  };
}

function validateGraphObjectSetReferences(
  graph: VertexGraphState,
  objectSets: ReadonlyMap<string, MarketplaceVertexObjectSetPackage>,
  issues: string[]
): void {
  for (const layer of graph.layers) {
    const objectSet = objectSets.get(layer.savedObjectSetId);
    if (!objectSet) {
      issues.push(`Graph layer '${layer.id}' references missing ObjectSet '${layer.savedObjectSetId}'`);
      continue;
    }
    if (objectSet.query.objectTypeId !== layer.objectTypeId) {
      issues.push(
        `Graph layer '${layer.id}' object type '${layer.objectTypeId}' does not match ObjectSet '${layer.savedObjectSetId}'`
      );
    }
  }
}

function validateDerivationGraph(
  objectSets: ReadonlyMap<string, MarketplaceVertexObjectSetPackage>,
  issues: string[]
): void {
  for (const [objectSetId, objectSet] of objectSets) {
    const sourceId = objectSet.derivation?.sourceObjectSetId;
    if (sourceId && !objectSets.has(sourceId)) {
      issues.push(`ObjectSet '${objectSetId}' derives from missing package ObjectSet '${sourceId}'`);
    }
  }
  for (const startId of objectSets.keys()) {
    const visited = new Set<string>();
    let current: string | undefined = startId;
    while (current) {
      if (visited.has(current)) {
        issues.push(`ObjectSet derivation cycle includes '${current}'`);
        break;
      }
      visited.add(current);
      current = objectSets.get(current)?.derivation?.sourceObjectSetId;
    }
  }
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
