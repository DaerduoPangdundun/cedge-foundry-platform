import type {
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorObjectRef,
  DataConnectionSource
} from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";

export interface DataConnectionDiscoverSourcesRequest extends DataConnectionProjectScope {
  sourceId?: string;
  sourceTypeId?: string;
  query?: string;
  limit?: number;
  requestedBy?: string;
}

export async function discoverDataConnectionSourcesFromConnectors(
  adapters: DataConnectionConnectorAdapter[],
  request: DataConnectionDiscoverSourcesRequest = {}
): Promise<DataConnectionConnectorDiscoverSourcesResponse> {
  const limit = boundedLimit(request.limit);
  const sourceTypeId = request.sourceTypeId?.trim();
  const query = request.query?.trim();
  const sources: DataConnectionConnectorObjectRef[] = [];
  const diagnostics: DataConnectionConnectorDiscoverSourcesResponse["diagnostics"] = [];
  const hasInstanceAdapter = Boolean(request.sourceId && adapters.some((adapter) => adapter.sourceIds?.includes(request.sourceId!)));

  for (const adapter of adapters) {
    if (sourceTypeId && adapter.manifest.sourceTypeId !== sourceTypeId) continue;
    if (hasInstanceAdapter && !adapter.sourceIds?.includes(request.sourceId!)) continue;
    if (!adapter.discoverSources) continue;
    const response = await adapter.discoverSources({
      operation: "discoverSources",
      connectorId: adapter.manifest.id,
      sourceTypeId: adapter.manifest.sourceTypeId,
      ...(request.sourceId ? { sourceId: request.sourceId } : {}),
      ...(query ? { query } : {}),
      limit,
      ...(request.organizationId ? { organizationId: request.organizationId } : {}),
      ...(request.spaceId ? { spaceId: request.spaceId } : {}),
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    });
    diagnostics.push(...response.diagnostics);
    if (!response.ok) continue;
    for (const source of response.sources) {
      if (matchesQuery(source, query)) sources.push(source);
      if (sources.length >= limit) break;
    }
    if (sources.length >= limit) break;
  }

  return {
    ok: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: "data-connection.discovery",
    sourceTypeId: sourceTypeId || "all",
    operation: "discoverSources",
    diagnostics,
    sources
  };
}

export function discoveredSourceObjectRef(source: DataConnectionSource): DataConnectionConnectorObjectRef {
  return {
    objectRef: source.id,
    name: source.name,
    type: source.kind,
    description: source.description,
    metadata: {
      system: source.system,
      owner: source.owner,
      status: source.status,
      runtime: source.runtime,
      authMode: source.authMode
    }
  };
}

function boundedLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value ?? 50) : 50, 200));
}

function matchesQuery(source: DataConnectionConnectorObjectRef, query: string | undefined): boolean {
  if (!query) return true;
  const normalized = query.toLowerCase();
  return [
    source.objectRef,
    source.name,
    source.type,
    source.path,
    source.description,
    ...Object.values(source.metadata ?? {})
  ].some((value) => value?.toLowerCase().includes(normalized));
}
