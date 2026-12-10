import type {PlatformOperationDefinition, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import type {PlatformAssetGraphNode} from "#shared/asset-graph";
import type {PlatformAssetGraphService} from "../../core/runtime/platform_runtime_services.js";
import {readPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority as projectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../platform/operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../platform/operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../platform/operations/platform_operation_cursor.js";
import {tracePlatformAssetGraphLineage, analyzePlatformAssetImpact} from "../../platform/assets/platform_asset_graph_lineage.js";
import {ASSET_GRAPH_OPERATIONS, assetGraphInput, assetGraphOutput, type AssetGraphOperationAction} from "./asset_graph_operation_contract.js";
export {ASSET_GRAPH_OPERATIONS} from "./asset_graph_operation_contract.js";
export type AssetGraphOperationServices = PlatformOperationAuthorityServices & {assetGraph(): PlatformAssetGraphService | undefined};
const denied = (status = 403): never => {throw new PlatformOperationError("asset_graph_unavailable", "Current project asset graph or its source authority is unavailable.", status);};
async function guarded<T>(read: () => Promise<T>): Promise<T> {try {return await read();} catch (error) {if (error instanceof PlatformOperationError) throw error; return denied(Number((error as {status?: number})?.status) || 503);}}
const publicNode = ({id, kind, sourceId, label, status}: PlatformAssetGraphNode) => ({id, kind, sourceId, label, ...(status ? {status} : {})});
export function assetGraphOperationContributions(services: AssetGraphOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "asset-graph", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const authorize = (context: PlatformOperationContext) => projectAuthority(services, context, {mode: "read", requireActiveResource: true,
    allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"]});
  async function read(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const authority = await authorize(context), consumer = readPlatformModelAccessContext(context.access), domain = services.assetGraph();
    if (!domain?.readProjection || !consumer) return denied(503);
    const projection = await domain.readProjection({organizationId: context.organizationId, spaceId: context.spaceId, projectId: authority.project!.projectId,
      ...(authority.resource ? {resourceId: authority.resource.resourceId, resourceType: authority.resource.resourceType} : {}),
      consumer: {...consumer, principal: intersectPlatformPrincipal(consumer.principal, authority.principal)},
      selection: {scope: input.snapshotMode === "latest_persisted" ? "latest_persisted" : "live", ...(input.projectionRevision ? {expectedRevision: String(input.projectionRevision)} : {})}});
    return {authority, projection};
  }
  async function grant(target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (target.kind !== "project" || context.access.resourceId) return denied();
    const current = await read({}, context), snapshot = {provider: "platform.asset-graph.project.v1", revision: current.projection.revision,
      values: {projectionRevision: current.projection.revision, snapshotMode: "live"}};
    if (requested && hash(snapshot) !== hash(requested)) return denied(409); return snapshot;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(ASSET_GRAPH_OPERATIONS) as AssetGraphOperationAction[]).map(action => {
    const sdk: NonNullable<PlatformOperationDefinition["sdk"]> = {target: "project", authority: {provider: "platform.asset-graph.project.v1"}, requestPins: {projectionRevision: "projectionRevision", snapshotMode: "snapshotMode"}};
    return {definition: {operationId: ASSET_GRAPH_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: ASSET_GRAPH_OPERATIONS[action], version: "1.0.0", owner,
      title: `Project asset graph ${action}`, description: "Read the current authorized project graph, trace dependencies and inspect business impact. Unsupported owner kinds remain outside this projection.",
      scope: "project", effect: "read", execution: "sync", requiredPermissions: [], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"],
      surfaces: ["http", "mcp", "agent", "workflow", "application"], resultAccess: "custom", sdk, inputSchema: assetGraphInput(action), outputSchema: assetGraphOutput(action)},
      isReady: () => Boolean(services.assetGraph()?.readProjection && services.auth() && services.projects()),
      authorize: (_input, context) => guarded(async () => {await authorize(context);}),
      authorizeTarget: (target, context) => guarded(async () => {await grant(target, undefined, context);}),
      resolveSdkGrant: (target, requested, context) => guarded(() => grant(target, requested, context)),
      execute: (input, context) => guarded(async () => {
        const {authority, projection} = await read(input, context), graph = projection.graph;
        const root = input.nodeId ? graph.nodes.find(node => node.id === input.nodeId) : undefined;
        if (input.nodeId && !root) return denied(404);
        let value: Record<string, unknown>;
        if (action === "projection") value = {nodes: graph.nodes.length, edges: graph.edges.length};
        else if (action === "node") value = publicNode(root!);
        else {
          const {cursor: _cursor, ...filters} = input, limit = Number(input.limit ?? 25), binding = hash({action, input: filters, authority: authority.fingerprint, revision: projection.revision});
          const offset = input.cursor ? Number(cursors.decode(binding, String(input.cursor))) : 0;
          if (!Number.isSafeInteger(offset) || offset < 0) return denied(400);
          let rows: Record<string, unknown>[], related: typeof graph.edges;
          if (action === "query") {
            const q = String(input.q ?? "").toLowerCase(), kinds = input.nodeKinds as string[] | undefined;
            rows = graph.nodes.filter(node => (!kinds?.length || kinds.includes(node.kind)) && (!q || `${node.id} ${node.label}`.toLowerCase().includes(q))).map(publicNode); related = graph.edges;
          } else {
            const query = {nodeId: String(input.nodeId), direction: input.direction as "upstream" | "downstream" | "both" | undefined, depth: Number(input.depth ?? 4), limit: 500, visibility: {mode: "full" as const}};
            if (action === "lineage") {const native = tracePlatformAssetGraphLineage(graph, query); rows = native.lineage.map(item => ({node: publicNode(item.node), depth: item.depth})); related = native.edges;}
            else {const native = analyzePlatformAssetImpact(graph, query); rows = native.impacted.map(item => ({node: publicNode(item.node), distance: item.distance, severity: item.severity})); related = native.edges;}
          }
          const items = rows.slice(offset, offset + limit), selected = new Set(items.map(item => String((item.node as {id: string} | undefined)?.id ?? item.id)));
          if (root) selected.add(root.id);
          value = {items, edges: related.filter(edge => selected.has(edge.from) && selected.has(edge.to)).map(({id, from, to, kind}) => ({id, from, to, kind})),
            page: {limit, nextCursor: offset + limit < rows.length ? cursors.encode(binding, String(offset + limit)) : null}, ...(root ? {root: publicNode(root)} : {})};
        }
        const fresh = await read(input, context);
        if (fresh.authority.fingerprint !== authority.fingerprint || fresh.projection.revision !== projection.revision) return denied(409);
        return {authorityFingerprint: authority.fingerprint, projectionRevision: projection.revision, coverage: projection.coverage, value};
      }),
      authorizeResult: (input, output, context) => guarded(async () => {
        const current = await read(input, context), previous = output as {authorityFingerprint?: string; projectionRevision?: string};
        if (previous.authorityFingerprint !== current.authority.fingerprint || previous.projectionRevision !== current.projection.revision) return denied(409);
      })};
  });
  return {owner, operations};
}
