import type {
  PlatformAssetEdgeKind,
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphResponse,
  PlatformAssetGraphSource,
  PlatformAssetKind
} from "#shared/asset-graph";
import type { LocalizedText } from "#shared/ontology";
import {
  platformDatasetKernelAssetGraphStorageMetadata as assetGraphStorageMetadata,
  platformDatasetKernelReadModelFromAssetGraphNodes
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_ASSET_ONTOLOGY_SCHEMA_VERSION,
  summarizePlatformAssetGraph,
  validatePlatformAssetGraph
} from "../platform/assets/platform_asset_ontology.js";

type NodeInput = Omit<PlatformAssetGraphNode, "id">;
type EdgeInput = Omit<PlatformAssetGraphEdge, "id">;

function nowIso(): string {
  return new Date().toISOString();
}

function localized(value: LocalizedText | string | undefined, locale = "en-US"): string | undefined {
  if (typeof value === "string") return value;
  if (!value) return undefined;
  return value.translations?.[locale] ?? value.default;
}

function assetId(kind: PlatformAssetKind, sourceId: string): string {
  return `${kind}:${sourceId}`;
}

function nodeRoute(kind: PlatformAssetKind, sourceId: string): string | undefined {
  const encoded = encodeURIComponent(sourceId);
  switch (kind) {
    case "ontology_object_type":
      return `/api/ontology/object-types/${encoded}`;
    case "ontology_link_type":
      return "/api/ontology/links";
    case "action_type":
      return `/api/action-types/${encoded}`;
    case "tool":
      return `/api/tools/${encoded}`;
    case "toolbox":
      return `/api/toolboxes/${encoded}/tools`;
    case "data_connection_source":
      return `/api/data-connection/sources/${encoded}/schema`;
    case "data_connection_source_health_record":
      return "/api/data-connection/health-records";
    case "data_connection_source_instance":
      return "/api/data-connection/source-instances";
    case "data_connection_sync_snapshot":
      return "/api/data-connection/snapshots";
    case "object_provider":
      return "/api/objects/providers";
    case "platform_application":
      return `/api/apps/${encoded}`;
    case "saved_object_set":
      return `/api/object-sets/saved/${encoded}`;
    default:
      return undefined;
  }
}

export function boundedAssetGraphLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value ?? 200) : 200, 500));
}

export class PlatformAssetGraphBuilder {
  private readonly nodes = new Map<string, PlatformAssetGraphNode>();
  private readonly edges = new Map<string, PlatformAssetGraphEdge>();

  constructor(private readonly locale: string) {}

  addNode(input: NodeInput): string {
    const id = assetId(input.kind, input.sourceId);
    const current = this.nodes.get(id);
    if (!current) {
      this.nodes.set(id, {
        id,
        ...input,
        route: input.route ?? nodeRoute(input.kind, input.sourceId)
      });
      return id;
    }
    this.nodes.set(id, {
      ...current,
      label: current.label || input.label,
      description: current.description ?? input.description,
      status: current.status ?? input.status,
      icon: current.icon ?? input.icon,
      // A fully materialized registry node must replace the API fallback that
      // may have been installed earlier by an edge-created placeholder.
      route: input.route ?? current.route ?? nodeRoute(input.kind, input.sourceId),
      metadata: {
        ...(current.metadata ?? {}),
        ...(input.metadata ?? {})
      },
      kernel: input.kernel ?? current.kernel
    });
    return id;
  }

  ensureNode(kind: PlatformAssetKind, sourceId: string, source: PlatformAssetGraphSource): string {
    return this.addNode({
      kind,
      sourceId,
      label: sourceId,
      source
    });
  }

  addEdge(input: EdgeInput): void {
    if (input.from === input.to) return;
    const id = `${input.kind}:${input.from}->${input.to}:${input.label ?? ""}`;
    if (this.edges.has(id)) return;
    this.edges.set(id, { id, ...input });
  }

  connect(
    from: string,
    toKind: PlatformAssetKind,
    toSourceId: string | undefined,
    kind: PlatformAssetEdgeKind,
    source: PlatformAssetGraphSource,
    label?: string,
    required = true
  ): void {
    if (!toSourceId) return;
    const to = this.ensureNode(toKind, toSourceId, source);
    this.addEdge({ from, to, kind, source, ...(label ? { label } : {}), required });
  }

  response(runtimeId: string, diagnostics: string[]): PlatformAssetGraphResponse {
    const nodes = Array.from(this.nodes.values()).sort((left, right) =>
      left.kind.localeCompare(right.kind) || left.label.localeCompare(right.label)
    );
    const edges = Array.from(this.edges.values()).sort((left, right) =>
      left.kind.localeCompare(right.kind) || left.from.localeCompare(right.from) || left.to.localeCompare(right.to)
    );
    const generatedAt = nowIso();
    const kernel = platformDatasetKernelReadModelFromAssetGraphNodes(nodes, { generatedAt });
    const response: PlatformAssetGraphResponse = {
      ok: true,
      kind: "platform_asset_graph",
      schemaVersion: PLATFORM_ASSET_ONTOLOGY_SCHEMA_VERSION,
      generatedAt,
      nodes,
      edges,
      summary: summarizePlatformAssetGraph(nodes, edges),
      ...(kernel ? { kernel } : {}),
      storage: assetGraphStorageMetadata({
        source: "asset_graph_materialized_graph",
        generatedAt
      }),
      provenance: {
        source: "platform.asset-graph",
        runtimeId,
        diagnostics
      }
    };
    return {
      ...response,
      validation: validatePlatformAssetGraph(response)
    };
  }

  text(value: LocalizedText | string | undefined): string | undefined {
    return localized(value, this.locale);
  }
}
