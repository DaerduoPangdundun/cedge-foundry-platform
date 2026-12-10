import type {PlatformRuntimeServices} from "../core/runtime/platform_runtime_services.js";
import type {PlatformAssetGraphNode, PlatformAssetGraphEdge, PlatformAssetKind, PlatformAssetGraphSource, PlatformAssetEdgeKind} from "#shared/asset-graph";
import type {AssetGraphProjectionRequest, AssetGraphProjectProjection} from "./platform_asset_graph_read_contract.js";
import {resolveAssetGraphProjectionAuthority, assetGraphReadDigest as hash, assetGraphReadError as fail, omitDenied} from "./platform_asset_graph_projection_authority.js";
import {resolveOntologyReadMetadata} from "../ontology/sources/ontology_read_metadata.js";
import {resolveDataConnectionSourceResourceAuthority} from "../data_connection/scope/source_resource_authority.js";
import {summarizePlatformAssetGraph} from "../platform/assets/platform_asset_graph_core.js";
import {ASSET_KIND_DESCRIPTORS} from "../platform/assets/platform_asset_ontology_schema.js";
import {parseOntologyProjectDatasetDataSourceId} from "../ontology/registry/platform_ontology_dataset_sources.js";
const supported: PlatformAssetKind[] = ["ontology_object_type", "ontology_link_type", "ontology_data_source", "object_provider", "saved_object_set",
  "data_connection_source", "data_connection_source_instance", "data_connection_sync", "data_connection_sync_snapshot"];
const text = (value: {default: string} | string | undefined) => typeof value === "string" ? value : value?.default ?? "";
const bounded = <T>(rows: T[], limit = 500) => {if (rows.length >= limit) return fail("Project asset graph exceeds its bounded source budget.", 413); return rows;};

/** Enumerate authorized native business sources. The tenant-wide snapshot and runtime inventory are never used as an authority or a candidate graph. */
async function currentProjection(services: PlatformRuntimeServices, request: AssetGraphProjectionRequest): Promise<AssetGraphProjectProjection> {
  const current = await resolveAssetGraphProjectionAuthority(services, request), nodes = new Map<string, PlatformAssetGraphNode>(), edges = new Map<string, PlatformAssetGraphEdge>(), witnesses: unknown[] = [];
  const id = (kind: PlatformAssetKind, sourceId: string) => `${kind}:${sourceId}`;
  const add = (kind: PlatformAssetKind, sourceId: string, label: string, source: PlatformAssetGraphSource, status?: string) => {
    if (nodes.size >= 500) return fail("Project asset graph exceeds its node budget.", 413);
    const nodeId = id(kind, sourceId); nodes.set(nodeId, {id: nodeId, kind, sourceId, label, source, ...(status ? {status} : {})}); return nodeId;
  };
  const edge = (from: string, kind: PlatformAssetEdgeKind, targetKind: PlatformAssetKind, target: string | undefined, source: PlatformAssetGraphSource) => {
    if (!target) return; const to = id(targetKind, target); if (!nodes.has(from) || !nodes.has(to) || from === to) return;
    const key = `${kind}:${from}->${to}`; if (edges.size >= 2000) return fail("Project asset graph exceeds its edge budget.", 413);
    edges.set(key, {id: key, from, to, kind, source});
  };
  const scope = {...current.access, projectId: request.projectId, ...(request.resourceId ? {resourceId: request.resourceId, resourceType: request.resourceType} : {})};
  if (services.dataConnection) {
    const dcScope = {...scope, sourceAccessMode: "read" as const}, registry = await services.dataConnection.registry(dcScope), allowed = new Set<string>();
    for (const source of bounded(registry.sources)) {
      const authority = await resolveDataConnectionSourceResourceAuthority({source, scope: dcScope, projects: current.projects, projectAccess: current.access});
      if (!authority) continue; allowed.add(source.id); witnesses.push({sourceId: source.id, revision: authority.revision});
      add("data_connection_source", source.id, source.name, "data-connection.registry", source.status);
    }
    for (const instance of bounded(registry.sourceInstances ?? [])) if (allowed.has(instance.sourceId)) {
      const node = add("data_connection_source_instance", instance.instanceId, instance.sourceName, "data-connection.registry", instance.status);
      edge(node, "depends_on", "data_connection_source", instance.sourceId, "data-connection.registry");
    }
    const syncs = bounded(registry.syncs).filter(sync => allowed.has(sync.sourceId)), syncIds = new Set(syncs.map(sync => sync.id));
    for (const sync of syncs) {
      const node = add("data_connection_sync", sync.id, sync.name, "data-connection.registry", sync.status);
      edge(node, "depends_on", "data_connection_source", sync.sourceId, "data-connection.registry");
    }
    const snapshots = await services.dataConnection.listSyncSnapshots?.(500, dcScope);
    for (const snapshot of bounded(snapshots?.items ?? [])) if (allowed.has(snapshot.sourceId) && syncIds.has(snapshot.syncId)) {
      const node = add("data_connection_sync_snapshot", snapshot.snapshotId, snapshot.syncName, "data-connection.registry");
      edge(node, "depends_on", "data_connection_source", snapshot.sourceId, "data-connection.registry"); edge(node, "depends_on", "data_connection_sync", snapshot.syncId, "data-connection.registry");
      witnesses.push({snapshotId: snapshot.snapshotId, syncId: snapshot.syncId});
    }
  }
  if (services.ontology && services.objects) {
    const metadata = await resolveOntologyReadMetadata(services.objects, services.ontology, current.objectAccess, {projects: current.projects, projectAccess: current.access});
    bounded([...metadata.types.values()]); bounded(metadata.links);
    const sourceIds = new Set([...metadata.types.values()].flatMap(type => type.dataSources));
    for (const source of metadata.registry.dataSources.filter(source => sourceIds.has(source.id))) {
      const binding = parseOntologyProjectDatasetDataSourceId(source.id); if (!binding) continue;
      const resource = (await current.projects.getResource!(binding.projectId, binding.resourceId, current.access)).resource;
      witnesses.push({sourceId: source.id, resource}); add("ontology_data_source", source.id, text(source.label) || source.id, "ontology.registry", source.status);
    }
    for (const type of metadata.types.values()) {
      const node = add("ontology_object_type", type.id, text(type.label) || type.id, "ontology.registry", "ready"); witnesses.push({type});
      for (const sourceId of type.dataSources) edge(node, "backs", "ontology_data_source", sourceId, "ontology.registry");
    }
    for (const link of metadata.links) {
      const node = add("ontology_link_type", link.id, text(link.label) || link.id, "ontology.registry", "ready"); witnesses.push({link});
      edge(node, "connects", "ontology_object_type", link.from, "ontology.registry"); edge(node, "connects", "ontology_object_type", link.to, "ontology.registry");
    }
    const providers = await services.objects.providers?.(current.objectAccess, current.objectAccess);
    for (const provider of bounded(providers?.providers ?? [])) if (metadata.types.has(provider.objectTypeId) && sourceIds.has(provider.dataSourceId)) {
      const node = add("object_provider", provider.id, provider.id, "objects.providers", provider.mode); witnesses.push({provider});
      edge(node, "depends_on", "ontology_object_type", provider.objectTypeId, "objects.providers"); edge(node, "backs", "ontology_data_source", provider.dataSourceId, "objects.providers");
      edge(node, "depends_on", "data_connection_source", provider.lineage?.dataConnectionSourceId, "objects.providers");
      for (const syncId of provider.lineage?.syncIds ?? []) edge(node, "depends_on", "data_connection_sync", syncId, "objects.providers");
    }
    const sets = await services.objects.listSavedObjectSets?.(500, current.objectAccess);
    if (sets?.access?.ok === false) return fail();
    for (const set of bounded(sets?.objectSets ?? [])) {
      if (set.projectId !== request.projectId || request.resourceId && set.resourceId !== request.resourceId) continue;
      const actual = await omitDenied(() => services.objects!.getSavedObjectSet!(set.objectSetId, current.objectAccess, {objectIdsLimit: 1}));
      const record = actual?.objectSet, type = record?.objectTypeId ?? record?.query.objectTypeId;
      if (!record || actual?.access?.ok === false || record.projectId !== request.projectId || !type || !metadata.types.has(type)) continue;
      if (record.lineage?.dataSourceIds.some(sourceId => !sourceIds.has(sourceId))) continue;
      const node = add("saved_object_set", record.objectSetId, record.name, "objects.saved-object-sets", "saved");
      witnesses.push({objectSetId: record.objectSetId, membershipVersion: record.membershipVersion, updatedAt: record.updatedAt, query: record.query, lineage: record.lineage});
      edge(node, "binds", "ontology_object_type", type, "objects.saved-object-sets");
      for (const providerId of record.lineage?.providerIds ?? []) edge(node, "depends_on", "object_provider", providerId, "objects.saved-object-sets");
    }
  }
  const orderedNodes = [...nodes.values()].sort((a,b) => a.id.localeCompare(b.id)), orderedEdges = [...edges.values()].sort((a,b) => a.id.localeCompare(b.id));
  const coverage = {complete: false, supportedKinds: supported, unsupportedKinds: ASSET_KIND_DESCRIPTORS.map(value => value.kind).filter(kind => !supported.includes(kind)),
    limitations: ["ontology_project_datasets_only", "owner_publications_not_exposed", "control_plane_not_exposed", "project_persisted_snapshots_not_exposed"]};
  const revision = hash({projectId: request.projectId, nodes: orderedNodes, edges: orderedEdges, witnesses});
  return {projectId: request.projectId, revision, coverage, graph: {ok: true, kind: "platform_asset_graph", generatedAt: new Date().toISOString(), nodes: orderedNodes, edges: orderedEdges,
    summary: summarizePlatformAssetGraph(orderedNodes, orderedEdges), provenance: {source: "platform.asset-graph", runtimeId: `project:${request.projectId}`, diagnostics: []}}};
}

export async function readPlatformAssetGraphProjectProjection(services: PlatformRuntimeServices, request: AssetGraphProjectionRequest): Promise<AssetGraphProjectProjection> {
  if (request.selection?.scope === "latest_persisted") return fail("A tenant snapshot is not a verified project projection. Request the live project projection.", 409);
  const first = await currentProjection(services, request), fresh = await currentProjection(services, request);
  if (first.revision !== fresh.revision || request.selection?.expectedRevision && request.selection.expectedRevision !== fresh.revision)
    return fail("Project asset sources changed; refresh the projection.", 409);
  return fresh;
}
