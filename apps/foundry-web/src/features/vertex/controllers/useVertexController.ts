import type { ActionTypeDefinition, ActionTypeValidationResponse } from "#shared/actions";
import type { PlatformObjectRecord } from "#shared/objects";
import type { SimulationCapabilitiesResponse, SimulationMetric, SimulationProposalEvidenceResponse, SimulationRun, SimulationScenario, SimulationShadowComparisonResponse, SimulationTickPreviewResponse } from "#shared/simulation";
import {
  VERTEX_GRAPH_RESOURCE_TYPE,
  appendVertexGraphRevision,
  createVertexGraphDocument,
  parseVertexGraphDocumentEnvelope,
  type VertexGraphDocumentEnvelope,
  type VertexGraphLayer,
  type VertexGraphScenarioObjective,
  type VertexGraphState,
  type VertexGraphScenarioParameter,
  type VertexGraphScenarioRunParameter
} from "#shared/vertex";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileExplorerRecord, OntologyRegistryResponse, PlatformProjectResourceRecord, Selection } from "../../../shared/types";
import { fileProjectCanWriteResources } from "../../../shared/project-records";
import { localizedText } from "../../../shared/localized-text";
import {
  createVertexGraph,
  cloneVertexObjectSet,
  getVertexGraph,
  listVertexGraphs,
  loadVertexObjectSet,
  saveVertexObjectSet,
  traverseVertexLink,
  updateVertexGraph
} from "../client/vertexClient";
import { mapVertexRuntimeQueries } from "../client/vertexRuntimeQueryScheduler";
import { buildVertexEdges, layoutVertexNodes, type VertexRuntimeEdge, type VertexRuntimeNode } from "../domain/vertexGraphModel";
import { replaceVertexGraphRoute, vertexGraphIdFromLocation } from "../routing/vertexRoute";
import { useVertexScenarioRuntime } from "./useVertexScenarioRuntime";
import { useVertexTemporalFrames } from "./useVertexTemporalFrames";
import { useVertexRelationshipRuntime } from "./useVertexRelationshipRuntime";
import type { VertexScenarioCandidateRanking } from "../domain/vertexScenarioModel";
import { useI18n } from "../../../i18n/context";

export interface VertexController {
  projectId: string;
  canWrite: boolean;
  loading: boolean;
  saving: boolean;
  notice: string;
  resources: PlatformProjectResourceRecord[];
  activeResource: PlatformProjectResourceRecord | null;
  document: VertexGraphDocumentEnvelope | null;
  graph: VertexGraphState | null;
  recordsByLayer: Map<string, PlatformObjectRecord[]>;
  nodes: VertexRuntimeNode[];
  edges: VertexRuntimeEdge[];
  selectedNode: VertexRuntimeNode | null;
  scenarios: SimulationScenario[];
  scenarioRuns: SimulationRun[];
  scenarioMetrics: SimulationMetric[];
  scenarioActionTypes: ActionTypeDefinition[];
  scenarioActionValidations: ActionTypeValidationResponse[];
  scenarioCapabilities: SimulationCapabilitiesResponse | null;
  scenarioProposalEvidence: SimulationProposalEvidenceResponse | null;
  scenarioComparison: SimulationShadowComparisonResponse | null;
  scenarioRankings: VertexScenarioCandidateRanking[];
  scenarioTickPreview: SimulationTickPreviewResponse | null;
  scenarioLoading: boolean;
  temporalLoading: boolean;
  temporalActiveAt: string | null;
  createGraph(name: string, template?: PlatformProjectResourceRecord): Promise<void>;
  createTemplate(): Promise<void>;
  openGraph(resource: PlatformProjectResourceRecord): Promise<void>;
  closeGraph(): void;
  updateGraph(updater: (graph: VertexGraphState) => VertexGraphState): void;
  saveGraph(message?: string): Promise<void>;
  addLayer(objectTypeId: string, name: string): Promise<void>;
  removeLayer(layerId: string): void;
  addRelationship(linkTypeId: string): Promise<void>;
  runTraversal(name: string, sourceLayerId: string, linkTypeIds: string[]): Promise<void>;
  selectNode(node: VertexRuntimeNode | null): void;
  revertRevision(revision: number): void;
  refresh(): Promise<void>;
  shareGraph(): Promise<void>;
  runScenario(): Promise<void>;
  selectScenario(scenarioId: string): void;
  setScenarioParameter(name: string, value: VertexGraphScenarioRunParameter): void;
  addScenarioAction(actionTypeId: string): void;
  removeScenarioAction(stepId: string): void;
  setScenarioActionTarget(stepId: string, layerId: string): void;
  setScenarioActionParameter(stepId: string, name: string, value: VertexGraphScenarioParameter): void;
  addScenarioObjective(metricKey: string): void;
  updateScenarioObjective(objectiveId: string, patch: Partial<VertexGraphScenarioObjective>): void;
  removeScenarioObjective(objectiveId: string): void;
  selectScenarioRun(runId: string): void;
  setScenarioBaseline(runId: string): void;
  previewScenarioTick(): Promise<void>;
  advanceScenarioTick(): Promise<void>;
  compareScenarioRuns(): Promise<void>;
  rankScenarioCandidates(): Promise<void>;
}

function selectedVertexResource(selection: Selection): PlatformProjectResourceRecord | null {
  if (!selection) return null;
  const payload = selection.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const resource = payload as Partial<PlatformProjectResourceRecord>;
  return resource.resourceType === VERTEX_GRAPH_RESOURCE_TYPE && resource.resourceId && resource.projectId
    ? resource as PlatformProjectResourceRecord
    : null;
}

function graphDocument(resource: PlatformProjectResourceRecord): VertexGraphDocumentEnvelope | null {
  return parseVertexGraphDocumentEnvelope(resource.metadata?.content);
}

function graphId(): string {
  return `vertex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function useVertexController({
  ontology,
  projectContext,
  selection
}: {
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
}): VertexController {
  const i18n = useI18n();
  const projectId = projectContext?.kind === "project" ? projectContext.id : "";
  const canWrite = fileProjectCanWriteResources(projectContext);
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [activeResource, setActiveResource] = useState<PlatformProjectResourceRecord | null>(null);
  const [document, setDocument] = useState<VertexGraphDocumentEnvelope | null>(null);
  const [recordsByLayer, setRecordsByLayer] = useState<Map<string, PlatformObjectRecord[]>>(new Map());
  const [liveRecordsByLayer, setLiveRecordsByLayer] = useState<Map<string, PlatformObjectRecord[]>>(new Map());
  const [linkedIds, setLinkedIds] = useState<Map<string, Set<string>>>(new Map());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const refreshAbortRef = useRef<AbortController | null>(null);
  const graph = document?.graph ?? null;

  const refresh = useCallback(async () => {
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    if (!projectId) {
      setResources([]);
      return;
    }
    setLoading(true);
    try {
      const graphs = await listVertexGraphs(projectId, controller.signal);
      if (controller.signal.aborted) return;
      setResources(graphs);
      setNotice("");
    } catch (error) {
      if (controller.signal.aborted) return;
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.resourcesLoadFailed"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [i18n, projectId]);

  useEffect(() => {
    void refresh();
    return () => { refreshAbortRef.current?.abort(); };
  }, [refresh]);

  const hydrate = useCallback(async (resource: PlatformProjectResourceRecord, nextDocument: VertexGraphDocumentEnvelope) => {
    const layerResults = await mapVertexRuntimeQueries(nextDocument.graph.layers, async (layer) => {
      try {
        const response = await loadVertexObjectSet(resource.projectId, resource.resourceId, layer.savedObjectSetId);
        return [layer.id, response.records] as const;
      } catch {
        return [layer.id, [] as PlatformObjectRecord[]] as const;
      }
    });
    const nextRecords = new Map<string, PlatformObjectRecord[]>(layerResults);
    setLiveRecordsByLayer(nextRecords);
    setRecordsByLayer(nextRecords);
    const relationRequests = nextDocument.graph.relationships.flatMap((relationship) => {
      const layerRecords = nextRecords.get(relationship.sourceLayerId) ?? [];
      return layerRecords.slice(0, 30).map((record) => ({ relationship, record }));
    });
    const relationResults = await mapVertexRuntimeQueries(relationRequests, async ({ relationship, record }) => {
      try {
        const response = await traverseVertexLink({
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          objectTypeId: record.objectTypeId,
          objectId: record.objectId,
          linkTypeId: relationship.linkTypeId,
          direction: relationship.direction
        });
        return [`${relationship.id}:${record.objectId}`, new Set(response.objectIds)] as const;
      } catch {
        return [`${relationship.id}:${record.objectId}`, new Set<string>()] as const;
      }
    });
    setLinkedIds(new Map(relationResults));
  }, []);

  const openGraph = useCallback(async (resource: PlatformProjectResourceRecord) => {
    setLoading(true);
    try {
      const response = await getVertexGraph(resource.projectId, resource.resourceId);
      const parsed = graphDocument(response.resource);
      if (!parsed) throw new Error(i18n.t("vertex.invalidDocument"));
      setActiveResource(response.resource);
      setDocument(parsed);
      replaceVertexGraphRoute(response.resource.resourceId);
      setSelectedNodeId(null);
      await hydrate(response.resource, parsed);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.openFailed"));
    } finally {
      setLoading(false);
    }
  }, [hydrate, i18n]);

  useEffect(() => {
    const resource = selectedVertexResource(selection);
    if (resource && resource.resourceId !== activeResource?.resourceId) void openGraph(resource);
  }, [activeResource?.resourceId, openGraph, selection]);

  useEffect(() => {
    const requested = vertexGraphIdFromLocation();
    if (!requested || activeResource || !resources.length) return;
    const resource = resources.find((candidate) => candidate.resourceId === requested);
    if (resource) void openGraph(resource);
  }, [activeResource, openGraph, resources]);

  const createGraph = useCallback(async (name: string, template?: PlatformProjectResourceRecord, tags: string[] = []) => {
    if (!projectId || !canWrite) return;
    setSaving(true);
    try {
      const templateDocument = template ? graphDocument(template) : null;
      const base = createVertexGraphDocument(graphId(), name);
      let content = appendVertexGraphRevision(base, base.graph, { message: i18n.t("vertex.revisionCreated") });
      let response = await createVertexGraph(projectId, name, content, tags);
      if (template && templateDocument) {
        const objectSetIds = new Map<string, string>();
        const clonedLayers: VertexGraphLayer[] = [];
        for (const layer of templateDocument.graph.layers) {
          const source = await loadVertexObjectSet(template.projectId, template.resourceId, layer.savedObjectSetId);
          const sourceDerivation = source.objectSet.derivation?.kind === "link_targets" ? source.objectSet.derivation : null;
          const cloned = await cloneVertexObjectSet({
            projectId,
            resourceId: response.resource.resourceId,
            source: source.objectSet,
            ...(sourceDerivation ? { sourceObjectSetId: objectSetIds.get(sourceDerivation.sourceObjectSetId) } : {})
          });
          objectSetIds.set(layer.savedObjectSetId, cloned.objectSet.objectSetId);
          clonedLayers.push({ ...layer, savedObjectSetId: cloned.objectSet.objectSetId });
        }
        const clonedGraph: VertexGraphState = {
          ...templateDocument.graph,
          graphId: base.graph.graphId,
          title: name,
          layers: clonedLayers
        };
        content = appendVertexGraphRevision(content, clonedGraph, { message: i18n.t("vertex.revisionFromTemplate") });
        response = await updateVertexGraph(response.resource, content, name);
      }
      setResources((current) => [response.resource, ...current]);
      setActiveResource(response.resource);
      setDocument(content);
      replaceVertexGraphRoute(response.resource.resourceId);
      setRecordsByLayer(new Map());
      setLiveRecordsByLayer(new Map());
      setLinkedIds(new Map());
      if (templateDocument) await hydrate(response.resource, content);
      setNotice(i18n.t("vertex.created"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.createFailed"));
    } finally {
      setSaving(false);
    }
  }, [canWrite, hydrate, i18n, projectId]);

  const saveGraph = useCallback(async (message?: string) => {
    if (!activeResource || !document || !canWrite) return;
    setSaving(true);
    try {
      const content = appendVertexGraphRevision(document, document.graph, { message: message ?? i18n.t("vertex.revisionSaved") });
      const response = await updateVertexGraph(activeResource, content);
      setActiveResource(response.resource);
      setDocument(content);
      setResources((current) => current.map((resource) => resource.resourceId === response.resource.resourceId ? response.resource : resource));
      setNotice(i18n.t("vertex.versionSaved"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.saveFailed"));
    } finally {
      setSaving(false);
    }
  }, [activeResource, canWrite, document, i18n]);

  const updateGraph = useCallback((updater: (graph: VertexGraphState) => VertexGraphState) => {
    setDocument((current) => current ? { ...current, graph: updater(current.graph) } : current);
  }, []);

  const temporal = useVertexTemporalFrames({
    activeResource,
    graph,
    liveRecordsByLayer,
    setRecordsByLayer,
    setNotice
  });
  const scenarioRuntime = useVertexScenarioRuntime({
    projectId,
    activeResource,
    graph,
    canWrite,
    updateGraph,
    setNotice
  });

  const addLayer = useCallback(async (objectTypeId: string, name: string) => {
    if (!activeResource || !document || !canWrite) return;
    setSaving(true);
    try {
      const saved = await saveVertexObjectSet({ projectId, resourceId: activeResource.resourceId, name: `${name} ${i18n.t("vertex.layerNameSuffix")}`, objectTypeId });
      const layer: VertexGraphLayer = {
        id: `layer-${Date.now().toString(36)}`,
        name,
        objectTypeId,
        savedObjectSetId: saved.objectSet.objectSetId,
        display: "node",
        colorMode: "object-type",
        color: ontology?.objectTypes.find((type) => type.id === objectTypeId)?.iconColor ?? "#2d72d2",
        badgePropertyIds: []
      };
      setDocument((current) => current ? { ...current, graph: { ...current.graph, layers: [...current.graph.layers, layer] } } : current);
      setLiveRecordsByLayer((current) => new Map(current).set(layer.id, saved.records));
      setRecordsByLayer((current) => new Map(current).set(layer.id, saved.records));
      setNotice(i18n.t("vertex.objectsAdded", { count: saved.records.length }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.layerAddFailed"));
    } finally {
      setSaving(false);
    }
  }, [activeResource, canWrite, document, i18n, ontology?.objectTypes, projectId]);

  const removeLayer = useCallback((layerId: string) => {
    updateGraph((current) => {
      const traversalIds = new Set(current.relationships
        .filter((relationship) => relationship.sourceLayerId === layerId || relationship.targetLayerId === layerId)
        .map((relationship) => relationship.traversalDefinitionId)
        .filter((id): id is string => Boolean(id)));
      return {
        ...current,
        layers: current.layers.filter((layer) => layer.id !== layerId),
        relationships: current.relationships.filter((relationship) => relationship.sourceLayerId !== layerId && relationship.targetLayerId !== layerId),
        traversals: current.traversals.filter((traversal) => traversal.sourceLayerId !== layerId && !traversalIds.has(traversal.id)),
        filters: current.filters.filter((filter) => filter.layerId !== layerId)
      };
    });
    setLiveRecordsByLayer((current) => { const next = new Map(current); next.delete(layerId); return next; });
    setRecordsByLayer((current) => { const next = new Map(current); next.delete(layerId); return next; });
  }, [updateGraph]);

  const { addRelationship, runTraversal } = useVertexRelationshipRuntime({
    activeResource,
    canWrite,
    document,
    ontology,
    projectId,
    recordsByLayer,
    selectedNodeId,
    setDocument,
    setLinkedIds,
    setLiveRecordsByLayer,
    setNotice,
    setRecordsByLayer,
    setSaving
  });

  const nodes = useMemo(() => graph ? layoutVertexNodes(graph, recordsByLayer, 1200, 720) : [], [graph, recordsByLayer]);
  const edges = useMemo(() => graph ? buildVertexEdges(graph, nodes, linkedIds) : [], [graph, linkedIds, nodes]);
  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? null;

  return {
    projectId,
    canWrite,
    loading,
    saving,
    notice,
    resources,
    activeResource,
    document,
    graph,
    recordsByLayer,
    nodes,
    edges,
    selectedNode,
    scenarios: scenarioRuntime.scenarios,
    scenarioRuns: scenarioRuntime.runs,
    scenarioMetrics: scenarioRuntime.metrics,
    scenarioActionTypes: scenarioRuntime.actionTypes,
    scenarioActionValidations: scenarioRuntime.actionValidations,
    scenarioCapabilities: scenarioRuntime.capabilities,
    scenarioProposalEvidence: scenarioRuntime.proposalEvidence,
    scenarioComparison: scenarioRuntime.comparison,
    scenarioRankings: scenarioRuntime.rankings,
    scenarioTickPreview: scenarioRuntime.tickPreview,
    scenarioLoading: scenarioRuntime.loading,
    temporalLoading: temporal.loading,
    temporalActiveAt: temporal.activeAt,
    createGraph,
    async createTemplate() {
      if (!activeResource || !graph) return;
      await createGraph(`${graph.title} template`, activeResource, ["vertex-template"]);
    },
    openGraph,
    closeGraph() {
      replaceVertexGraphRoute();
      setActiveResource(null);
      setDocument(null);
      setLiveRecordsByLayer(new Map());
      setRecordsByLayer(new Map());
      setSelectedNodeId(null);
    },
    updateGraph,
    saveGraph,
    addLayer,
    removeLayer,
    addRelationship,
    runTraversal,
    selectNode(node) { setSelectedNodeId(node?.id ?? null); },
    revertRevision(revision) {
      const target = document?.revisions.find((candidate) => candidate.revision === revision);
      if (target) setDocument((current) => current ? { ...current, graph: { ...target.graph } } : current);
    },
    refresh,
    async shareGraph() {
      if (!activeResource || typeof window === "undefined") return;
      replaceVertexGraphRoute(activeResource.resourceId);
      await navigator.clipboard?.writeText(window.location.href);
      setNotice(i18n.t("vertex.linkCopied"));
    },
    runScenario: scenarioRuntime.run,
    selectScenario: scenarioRuntime.selectScenario,
    setScenarioParameter: scenarioRuntime.setParameter,
    addScenarioAction: scenarioRuntime.addActionStep,
    removeScenarioAction: scenarioRuntime.removeActionStep,
    setScenarioActionTarget: scenarioRuntime.setActionTarget,
    setScenarioActionParameter: scenarioRuntime.setActionParameter,
    addScenarioObjective: scenarioRuntime.addObjective,
    updateScenarioObjective: scenarioRuntime.updateObjective,
    removeScenarioObjective: scenarioRuntime.removeObjective,
    selectScenarioRun: scenarioRuntime.selectRun,
    setScenarioBaseline: scenarioRuntime.setBaselineRun,
    previewScenarioTick: scenarioRuntime.previewTick,
    advanceScenarioTick: scenarioRuntime.advanceTick,
    compareScenarioRuns: scenarioRuntime.compare,
    rankScenarioCandidates: scenarioRuntime.rankCandidates
  };
}
