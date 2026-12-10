export const ASSET_GRAPH_OPERATIONS = {projection: "platform.asset-graph.projection.inspect.v1", query: "platform.asset-graph.nodes.query.v1",
  node: "platform.asset-graph.node.inspect.v1", lineage: "platform.asset-graph.lineage.v1", impact: "platform.asset-graph.impact.v1"} as const;
export type AssetGraphOperationAction = keyof typeof ASSET_GRAPH_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 2048}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export const shape = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", additionalProperties: false, properties, required});
export function assetGraphInput(action: AssetGraphOperationAction) {
  const properties: Record<string, unknown> = {projectionRevision: sha, snapshotMode: {enum: ["live", "latest_persisted"]}};
  if (["node", "lineage", "impact"].includes(action)) properties.nodeId = id;
  if (action === "query") {properties.q = {type: "string", maxLength: 300}; properties.nodeKinds = {type: "array", maxItems: 22, uniqueItems: true, items: id};}
  if (["query", "lineage", "impact"].includes(action)) {properties.limit = {type: "integer", minimum: 1, maximum: 50}; properties.cursor = {type: "string", maxLength: 8192};}
  if (action === "lineage" || action === "impact") {properties.depth = {type: "integer", minimum: 1, maximum: 16}; properties.direction = {enum: ["upstream", "downstream", "both"]};}
  return shape(properties, ["node", "lineage", "impact"].includes(action) ? ["nodeId"] : []);
}
export function assetGraphOutput(action: AssetGraphOperationAction) {
  const count = {type: "integer", minimum: 0}, node = shape({id, kind: id, sourceId: id, label: {type: "string", maxLength: 10000}, status: id}, ["id", "kind", "sourceId", "label"]);
  const edge = shape({id, from: id, to: id, kind: id}, ["id", "from", "to", "kind"]), list = (items: unknown, maxItems: number) => ({type: "array", items, maxItems});
  const page = shape({limit: count, nextCursor: {type: ["string", "null"], maxLength: 8192}});
  const value = action === "projection" ? shape({nodes: count, edges: count}) : action === "node" ? node
    : shape({items: list(action === "impact" ? shape({node, distance: count, severity: {enum: ["high", "medium", "low"]}}) : action === "lineage" ? shape({node, depth: count}) : node, 50),
      edges: list(edge, 2000), page, ...(action === "query" ? {} : {root: node})});
  return shape({authorityFingerprint: sha, projectionRevision: sha, coverage: shape({complete: {type: "boolean"}, supportedKinds: list(id, 22), unsupportedKinds: list(id, 22), limitations: list(id, 16)}), value});
}
