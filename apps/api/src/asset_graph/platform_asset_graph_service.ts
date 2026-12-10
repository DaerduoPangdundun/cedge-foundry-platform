import type {
  PlatformAssetGraphLineageResponse,
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphResponse,
  PlatformAssetGraphSchemaResponse,
  PlatformAssetGraphValidationResult,
  PlatformAssetImpactResponse
} from "#shared/asset-graph";
import {
  assetGraphPrimitiveRead,
  buildPlatformAssetGraph,
  loadPlatformAssetGraphForQuery,
  materializePlatformAssetGraph,
  withAssetGraphPersistence,
  withAssetGraphActiveView,
  withAssetGraphKernelRead
} from "./platform_asset_graph.js";
import {
  analyzePlatformAssetImpact,
  applyPlatformAssetGraphVisibility,
  platformAssetGraphSchema,
  queryPlatformAssetGraph,
  tracePlatformAssetGraphLineage,
  validatePlatformAssetGraph
} from "../platform/assets/platform_asset_ontology.js";
import { persistenceNamespace } from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import type {
  PlatformAssetGraphService,
  PlatformAssetGraphServiceRequest,
  PlatformAssetGraphScopedImpactRequest,
  PlatformAssetGraphScopedLineageRequest,
  PlatformAssetGraphScopedQueryRequest,
  PlatformAssetGraphSnapshotResult,
  PlatformAssetGraphValidationServiceRequest
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import { platformTenantScope, type PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type {AssetGraphProjectionRequest} from "./platform_asset_graph_read_contract.js";
import {readPlatformAssetGraphProjectProjection} from "./platform_asset_graph_project_projection.js";
import {assetGraphLegacyProjectionRequest, publicLegacyAssetGraphResult} from "./platform_asset_graph_legacy_projection.js";

type PlatformRuntimeProvider = PlatformRuntime | (() => PlatformRuntime);

export function createPlatformAssetGraphService(runtime: PlatformRuntimeProvider): PlatformAssetGraphService {
  return new RuntimePlatformAssetGraphService(runtime);
}

class RuntimePlatformAssetGraphService implements PlatformAssetGraphService {
  constructor(private readonly runtimeProvider: PlatformRuntimeProvider) {}

  readProjection(request: AssetGraphProjectionRequest) {
    return readPlatformAssetGraphProjectProjection(this.runtime().services, request);
  }

  hasPersistedAssetGraph(): boolean {
    return Boolean(this.runtime().services.persistence?.assetGraph);
  }

  schema(): PlatformAssetGraphSchemaResponse {
    return platformAssetGraphSchema();
  }

  async materialize(request: PlatformAssetGraphServiceRequest): Promise<PlatformAssetGraphResponse> {
    if (request.projectScope?.projectId) return (await this.readProjection(assetGraphLegacyProjectionRequest(request))).graph;
    const graph = await materializePlatformAssetGraph(this.runtime(), {
      locale: request.locale,
      limit: request.limit,
      projectScope: request.projectScope,
      objectSetAccess: assetGraphObjectSetAccess(request),
      persist: request.persist
    });
    return applyPlatformAssetGraphVisibility(graph, request.visibility);
  }

  async latestSnapshot(
    request: Pick<PlatformAssetGraphServiceRequest, "projectScope" | "visibility">
  ): Promise<PlatformAssetGraphSnapshotResult> {
    if (request.projectScope?.projectId) {
      return {
        ok: false,
        status: 404,
        body: { error: "project scoped asset graph snapshot not found" }
      };
    }
    const runtime = this.runtime();
    const persistence = runtime.services.persistence;
    await persistence?.ready();
    const persisted = persistence?.assetGraph
      ? await persistence.assetGraph.readLatestSnapshot(
          persistenceNamespace(runtime.id),
          platformTenantScope(request.projectScope)
        )
      : null;
    if (!persisted) {
      return {
        ok: false,
        status: 404,
        body: { error: "latest asset graph snapshot not found" }
      };
    }

    const persistenceProvenance = {
      state: "persisted" as const,
      backend: persistence?.status().backend ?? "memory",
      snapshotId: persisted.snapshotId,
      persistedAt: persisted.persistedAt,
      nodes: persisted.nodes,
      edges: persisted.edges
    };
    const primitiveRead = await assetGraphPrimitiveRead(runtime, request.projectScope);
    const persistedGraph = withAssetGraphPersistence(persisted.graph, persistenceProvenance);
    const graph = applyPlatformAssetGraphVisibility(
      withAssetGraphKernelRead(
        withAssetGraphActiveView(persistedGraph, primitiveRead.activeView),
        primitiveRead.kernelRead
      ),
      request.visibility
    );
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        kind: "platform_asset_graph_snapshot",
        generatedAt: new Date().toISOString(),
        snapshotId: persisted.snapshotId,
        persistedAt: persisted.persistedAt,
        runtimeId: persisted.runtimeId,
        nodes: graph.nodes.length,
        edges: graph.edges.length,
        graph
      }
    };
  }

  async validate(request: PlatformAssetGraphValidationServiceRequest): Promise<PlatformAssetGraphValidationResult> {
    if (request.projectScope?.projectId) return validatePlatformAssetGraph((await this.readProjection(assetGraphLegacyProjectionRequest(request, request.scope))).graph);
    const graph = request.scope
      ? await loadPlatformAssetGraphForQuery(this.runtime(), {
          locale: request.locale,
          limit: request.limit,
          projectScope: request.projectScope,
          objectSetAccess: assetGraphObjectSetAccess(request),
          scope: request.scope
        })
      : await buildPlatformAssetGraph(this.runtime(), {
          locale: request.locale,
          limit: request.limit,
          projectScope: request.projectScope,
          objectSetAccess: assetGraphObjectSetAccess(request)
        });
    return validatePlatformAssetGraph(applyPlatformAssetGraphVisibility(graph, request.visibility));
  }

  async query(
    request: PlatformAssetGraphScopedQueryRequest,
    locale?: string
  ): Promise<PlatformAssetGraphQueryResponse> {
    if (request.projectScope?.projectId) return publicLegacyAssetGraphResult(queryPlatformAssetGraph(
      (await this.readProjection(assetGraphLegacyProjectionRequest(request, request.scope))).graph, {...request, visibility: {mode: "full"}}));
    const graph = await loadPlatformAssetGraphForQuery(this.runtime(), {
      locale,
      limit: request.limit,
      projectScope: request.projectScope,
      objectSetAccess: assetGraphObjectSetAccess(request),
      scope: request.scope
    });
    return queryPlatformAssetGraph(graph, request);
  }

  async lineage(
    request: PlatformAssetGraphScopedLineageRequest,
    locale?: string
  ): Promise<PlatformAssetGraphLineageResponse> {
    if (request.projectScope?.projectId) return publicLegacyAssetGraphResult(tracePlatformAssetGraphLineage(
      (await this.readProjection(assetGraphLegacyProjectionRequest(request, request.scope))).graph, {...request, visibility: {mode: "full"}}));
    const graph = await loadPlatformAssetGraphForQuery(this.runtime(), {
      locale,
      limit: request.limit,
      projectScope: request.projectScope,
      objectSetAccess: assetGraphObjectSetAccess(request),
      scope: request.scope
    });
    return tracePlatformAssetGraphLineage(graph, request);
  }

  async impact(
    request: PlatformAssetGraphScopedImpactRequest,
    locale?: string
  ): Promise<PlatformAssetImpactResponse> {
    if (request.projectScope?.projectId) return publicLegacyAssetGraphResult(analyzePlatformAssetImpact(
      (await this.readProjection(assetGraphLegacyProjectionRequest(request, request.scope))).graph, {...request, visibility: {mode: "full"}}));
    const graph = await loadPlatformAssetGraphForQuery(this.runtime(), {
      locale,
      limit: request.limit,
      projectScope: request.projectScope,
      objectSetAccess: assetGraphObjectSetAccess(request),
      scope: request.scope
    });
    return analyzePlatformAssetImpact(graph, request);
  }

  private runtime(): PlatformRuntime {
    return typeof this.runtimeProvider === "function" ? this.runtimeProvider() : this.runtimeProvider;
  }
}

function assetGraphObjectSetAccess(
  request: Pick<PlatformAssetGraphServiceRequest, "projectScope" | "visibility">
): PlatformObjectSetAccessRequest & PlatformTenantScope {
  const scope = request.projectScope;
  return {
    mode: "read",
    ...(scope?.projectId ? { projectId: scope.projectId } : {}),
    ...(scope?.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope?.resourceType ? { resourceType: scope.resourceType } : {}),
    ...(scope?.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope?.spaceId ? { spaceId: scope.spaceId } : {}),
    ...(request.visibility?.principal ? { principal: request.visibility.principal } : {})
  };
}
