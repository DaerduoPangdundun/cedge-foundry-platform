export { VERTEX_GRAPH_RESOURCE_TYPE } from "./vertex_resource.js";
export const VERTEX_GRAPH_CONTENT_KIND = "vertex_graph_document";
export const VERTEX_GRAPH_CONTENT_VERSION = 1 as const;
export const VERTEX_GRAPH_MAX_LAYERS = 40;
export const VERTEX_GRAPH_MAX_RELATIONSHIPS = 120;
export const VERTEX_GRAPH_MAX_REVISIONS = 50;
export const VERTEX_GRAPH_MAX_TRAVERSALS = 20;
export const VERTEX_GRAPH_MAX_TRAVERSAL_STEPS = 8;
export const VERTEX_GRAPH_MAX_TIME_COMPARISONS = 4;
export const VERTEX_GRAPH_MAX_SCENARIO_PARAMETERS = 40;
export const VERTEX_GRAPH_MAX_SCENARIO_METRICS = 20;
export const VERTEX_GRAPH_MAX_SCENARIO_ACTIONS = 12;
export const VERTEX_GRAPH_MAX_SCENARIO_OBJECTIVES = 12;
export const VERTEX_GRAPH_MAX_SCENARIO_CANDIDATES = 20;

export const VERTEX_GRAPH_LAYOUTS = [
  "auto",
  "circular",
  "hierarchy-left-right",
  "hierarchy-top-bottom",
  "grid",
  "radial",
  "cluster",
  "cartesian"
] as const;

export type VertexGraphLayout = typeof VERTEX_GRAPH_LAYOUTS[number];
export type VertexGraphNodeDisplay = "node" | "object-card";
export type VertexGraphColorMode = "object-type" | "property";
export type VertexGraphLineShape = "straight" | "curved" | "orthogonal";
export type VertexGraphDirection = "outgoing" | "incoming";

/**
 * A persisted layer contains only governed resource references. Object IDs and
 * property values are deliberately absent: they are rehydrated from the Saved
 * ObjectSet under the current principal's access at read time.
 */
export interface VertexGraphLayer {
  id: string;
  name: string;
  objectTypeId: string;
  savedObjectSetId: string;
  display: VertexGraphNodeDisplay;
  colorMode: VertexGraphColorMode;
  color: string;
  colorPropertyId?: string;
  subtitlePropertyId?: string;
  badgePropertyIds: string[];
}

/** Declarative topology between governed layers; never a copied edge list. */
export interface VertexGraphRelationship {
  id: string;
  sourceLayerId: string;
  targetLayerId: string;
  linkTypeId: string;
  direction: VertexGraphDirection;
  lineShape: VertexGraphLineShape;
  color: string;
  labelVisible: boolean;
  traversalDefinitionId?: string;
  traversalStepId?: string;
}

export interface VertexGraphTraversalStep {
  id: string;
  linkTypeId: string;
  direction: VertexGraphDirection;
  sourceObjectTypeId: string;
  targetObjectTypeId: string;
}

export interface VertexGraphTraversalDefinition {
  id: string;
  name: string;
  sourceLayerId: string;
  steps: VertexGraphTraversalStep[];
}

export interface VertexGraphTimeComparison {
  id: string;
  label: string;
  from: string;
  to: string;
  cursor?: string;
  scenarioRunId?: string;
}

export interface VertexGraphTimeSelection {
  enabled: boolean;
  from?: string;
  to?: string;
  cursor?: string;
  filterFrom?: string;
  filterTo?: string;
  playbackSpeed?: number;
  comparisons: VertexGraphTimeComparison[];
}

export type VertexGraphScenarioParameter =
  | string
  | number
  | boolean
  | null
  | VertexGraphScenarioParameter[]
  | { [key: string]: VertexGraphScenarioParameter };

export type VertexGraphScenarioRunParameter = string | number | boolean | null;

export interface VertexGraphScenarioActionStep {
  id: string;
  actionTypeId: string;
  label: string;
  targetLayerId: string;
  parameters: Record<string, VertexGraphScenarioParameter>;
  dependsOnStepIds: string[];
}

export interface VertexGraphScenarioObjective {
  id: string;
  metricKey: string;
  direction: "maximize" | "minimize" | "target";
  targetValue?: number;
  weight: number;
}

/** A candidate stores run identity and overrides, never simulated object state. */
export interface VertexGraphScenarioCandidate {
  id: string;
  label: string;
  runId: string;
  createdAt: string;
  parameters: Record<string, VertexGraphScenarioRunParameter>;
  actionStepIds: string[];
}

export interface VertexGraphScenarioBinding {
  scenarioId: string;
  runId?: string;
  baselineRunId?: string;
  comparisonRunIds: string[];
  parameters: Record<string, VertexGraphScenarioRunParameter>;
  metricKeys: string[];
  actionSteps: VertexGraphScenarioActionStep[];
  objectives: VertexGraphScenarioObjective[];
  candidates: VertexGraphScenarioCandidate[];
}

export interface VertexGraphFilter {
  id: string;
  layerId: string;
  propertyId: string;
  operator: "include" | "exclude";
  values: string[];
}

export interface VertexGraphState {
  graphId: string;
  title: string;
  description: string;
  layout: VertexGraphLayout;
  layers: VertexGraphLayer[];
  relationships: VertexGraphRelationship[];
  traversals: VertexGraphTraversalDefinition[];
  timeSelection: VertexGraphTimeSelection;
  scenario?: VertexGraphScenarioBinding;
  filters: VertexGraphFilter[];
  showEvents: boolean;
  showEdgeLabels: boolean;
}

export interface VertexGraphRevision {
  revision: number;
  savedAt: string;
  savedBy?: string;
  message?: string;
  graph: VertexGraphState;
}

export interface VertexGraphDocumentEnvelope {
  kind: typeof VERTEX_GRAPH_CONTENT_KIND;
  version: typeof VERTEX_GRAPH_CONTENT_VERSION;
  graph: VertexGraphState;
  revisions: VertexGraphRevision[];
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textValue(value: unknown, maximum = 512): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized && normalized.length <= maximum ? normalized : undefined;
}

function safeId(value: unknown): string | undefined {
  const normalized = textValue(value, 512);
  return normalized && /^[a-zA-Z0-9_.:/-]+$/.test(normalized) ? normalized : undefined;
}

function referenceId(value: unknown): string | undefined {
  const normalized = textValue(value, 512);
  return normalized && !/[\u0000-\u001f\u007f]/.test(normalized) ? normalized : undefined;
}

function safeColor(value: unknown, fallback: string): string {
  const normalized = textValue(value, 32);
  return normalized && /^(#[0-9a-fA-F]{6}|var\(--[a-zA-Z0-9-]+\))$/.test(normalized)
    ? normalized
    : fallback;
}

function referenceList(value: unknown, maximumItems: number): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value
    .map((item) => referenceId(item))
    .filter((item): item is string => Boolean(item))))
    .slice(0, maximumItems);
}

export function vertexGraphScenarioParameterValue(
  value: unknown,
  depth = 0
): VertexGraphScenarioParameter | undefined {
  if (depth > 6) return undefined;
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    const values = value.slice(0, 100).map((item) => vertexGraphScenarioParameterValue(item, depth + 1));
    return values.every((item) => item !== undefined)
      ? values as VertexGraphScenarioParameter[]
      : undefined;
  }
  const record = recordValue(value);
  if (!record) return undefined;
  const entries = Object.entries(record).slice(0, 100).map(([key, item]) => {
    const safeKey = referenceId(key);
    const safeValue = vertexGraphScenarioParameterValue(item, depth + 1);
    return safeKey && safeValue !== undefined ? [safeKey, safeValue] as const : null;
  });
  return entries.every((entry) => entry !== null)
    ? Object.fromEntries(entries as Array<readonly [string, VertexGraphScenarioParameter]>)
    : undefined;
}

export function vertexGraphScenarioRunParameterValue(value: unknown): VertexGraphScenarioRunParameter | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function scenarioActionParameters(value: unknown): Record<string, VertexGraphScenarioParameter> {
  const record = recordValue(value);
  if (!record) return {};
  return Object.fromEntries(Object.entries(record)
    .map(([key, item]) => [referenceId(key), vertexGraphScenarioParameterValue(item)] as const)
    .filter((entry): entry is readonly [string, VertexGraphScenarioParameter] => Boolean(entry[0]) && entry[1] !== undefined)
    .slice(0, VERTEX_GRAPH_MAX_SCENARIO_PARAMETERS));
}

function scenarioRunParameters(value: unknown): Record<string, VertexGraphScenarioRunParameter> {
  const record = recordValue(value);
  if (!record) return {};
  return Object.fromEntries(Object.entries(record)
    .map(([key, item]) => [referenceId(key), (
      item === null || typeof item === "string" || typeof item === "boolean"
        ? item
        : typeof item === "number" && Number.isFinite(item) ? item : undefined
    )] as const)
    .filter((entry): entry is readonly [string, VertexGraphScenarioRunParameter] => Boolean(entry[0]) && entry[1] !== undefined)
    .slice(0, VERTEX_GRAPH_MAX_SCENARIO_PARAMETERS));
}

function positiveFiniteNumber(value: unknown, fallback: number): number {
  const candidate = Number(value);
  return Number.isFinite(candidate) && candidate > 0 ? candidate : fallback;
}

function parseScenarioActionSteps(value: unknown, layerIds: ReadonlySet<string>): VertexGraphScenarioActionStep[] {
  if (!Array.isArray(value)) return [];
  const parsed = value.map((candidate): VertexGraphScenarioActionStep | null => {
    const record = recordValue(candidate);
    const id = safeId(record?.id);
    const actionTypeId = referenceId(record?.actionTypeId);
    const targetLayerId = safeId(record?.targetLayerId);
    if (!id || !actionTypeId || !targetLayerId || !layerIds.has(targetLayerId)) return null;
    return {
      id,
      actionTypeId,
      label: textValue(record?.label, 180) ?? actionTypeId,
      targetLayerId,
      parameters: scenarioActionParameters(record?.parameters),
      dependsOnStepIds: referenceList(record?.dependsOnStepIds, VERTEX_GRAPH_MAX_SCENARIO_ACTIONS)
        .filter((dependencyId) => dependencyId !== id)
    };
  }).filter((step): step is VertexGraphScenarioActionStep => Boolean(step));
  const unique = Array.from(new Map(parsed.map((step) => [step.id, step])).values())
    .slice(0, VERTEX_GRAPH_MAX_SCENARIO_ACTIONS);
  const stepIds = new Set(unique.map((step) => step.id));
  return unique.map((step) => ({
    ...step,
    dependsOnStepIds: step.dependsOnStepIds.filter((dependencyId) => stepIds.has(dependencyId))
  }));
}

function parseScenarioObjectives(value: unknown): VertexGraphScenarioObjective[] {
  if (!Array.isArray(value)) return [];
  const parsed = value.map((candidate): VertexGraphScenarioObjective | null => {
    const record = recordValue(candidate);
    const id = safeId(record?.id);
    const metricKey = referenceId(record?.metricKey);
    if (!id || !metricKey) return null;
    const direction = record?.direction === "minimize" || record?.direction === "target"
      ? record.direction
      : "maximize";
    const targetValue = Number(record?.targetValue);
    return {
      id,
      metricKey,
      direction,
      ...(direction === "target" && Number.isFinite(targetValue) ? { targetValue } : {}),
      weight: Math.min(100, positiveFiniteNumber(record?.weight, 1))
    };
  }).filter((objective): objective is VertexGraphScenarioObjective => Boolean(objective));
  return Array.from(new Map(parsed.map((objective) => [objective.id, objective])).values())
    .slice(0, VERTEX_GRAPH_MAX_SCENARIO_OBJECTIVES);
}

function parseScenarioCandidates(value: unknown, actionStepIds: ReadonlySet<string>): VertexGraphScenarioCandidate[] {
  if (!Array.isArray(value)) return [];
  const parsed = value.map((candidate): VertexGraphScenarioCandidate | null => {
    const record = recordValue(candidate);
    const id = safeId(record?.id);
    const runId = referenceId(record?.runId);
    const createdAt = isoDate(record?.createdAt);
    if (!id || !runId || !createdAt) return null;
    return {
      id,
      label: textValue(record?.label, 180) ?? runId,
      runId,
      createdAt,
      parameters: scenarioRunParameters(record?.parameters),
      actionStepIds: referenceList(record?.actionStepIds, VERTEX_GRAPH_MAX_SCENARIO_ACTIONS)
        .filter((stepId) => actionStepIds.has(stepId))
    };
  }).filter((candidate): candidate is VertexGraphScenarioCandidate => Boolean(candidate));
  return Array.from(new Map(parsed.map((candidate) => [candidate.id, candidate])).values())
    .slice(-VERTEX_GRAPH_MAX_SCENARIO_CANDIDATES);
}

function isoDate(value: unknown): string | undefined {
  const normalized = textValue(value, 64);
  return normalized && Number.isFinite(Date.parse(normalized)) ? new Date(normalized).toISOString() : undefined;
}

function parseLayer(value: unknown): VertexGraphLayer | null {
  const record = recordValue(value);
  if (!record) return null;
  const id = safeId(record.id);
  const objectTypeId = referenceId(record.objectTypeId);
  const savedObjectSetId = referenceId(record.savedObjectSetId);
  if (!id || !objectTypeId || !savedObjectSetId) return null;
  const display: VertexGraphNodeDisplay = record.display === "object-card" ? "object-card" : "node";
  const colorMode: VertexGraphColorMode = record.colorMode === "property" ? "property" : "object-type";
  return {
    id,
    name: textValue(record.name, 180) ?? objectTypeId,
    objectTypeId,
    savedObjectSetId,
    display,
    colorMode,
    color: safeColor(record.color, "#2d72d2"),
    ...(colorMode === "property" && referenceId(record.colorPropertyId)
      ? { colorPropertyId: referenceId(record.colorPropertyId) }
      : {}),
    ...(referenceId(record.subtitlePropertyId) ? { subtitlePropertyId: referenceId(record.subtitlePropertyId) } : {}),
    badgePropertyIds: referenceList(record.badgePropertyIds, 4)
  };
}

function parseRelationship(value: unknown, layerIds: Set<string>): VertexGraphRelationship | null {
  const record = recordValue(value);
  if (!record) return null;
  const id = safeId(record.id);
  const sourceLayerId = safeId(record.sourceLayerId);
  const targetLayerId = safeId(record.targetLayerId);
  const linkTypeId = referenceId(record.linkTypeId);
  if (!id || !sourceLayerId || !targetLayerId || !linkTypeId
    || !layerIds.has(sourceLayerId) || !layerIds.has(targetLayerId)) return null;
  const lineShape: VertexGraphLineShape = record.lineShape === "curved" || record.lineShape === "orthogonal"
    ? record.lineShape
    : "straight";
  return {
    id,
    sourceLayerId,
    targetLayerId,
    linkTypeId,
    direction: record.direction === "incoming" ? "incoming" : "outgoing",
    lineShape,
    color: safeColor(record.color, "#738091"),
    labelVisible: record.labelVisible !== false,
    ...(safeId(record.traversalDefinitionId) ? { traversalDefinitionId: safeId(record.traversalDefinitionId) } : {}),
    ...(safeId(record.traversalStepId) ? { traversalStepId: safeId(record.traversalStepId) } : {})
  };
}

function parseTraversal(value: unknown, layerObjectTypes: ReadonlyMap<string, string>): VertexGraphTraversalDefinition | null {
  const record = recordValue(value);
  const id = safeId(record?.id);
  const sourceLayerId = safeId(record?.sourceLayerId);
  if (!record || !id || !sourceLayerId || !layerObjectTypes.has(sourceLayerId)) return null;
  const steps = (Array.isArray(record.steps) ? record.steps : [])
    .map((candidate): VertexGraphTraversalStep | null => {
      const step = recordValue(candidate);
      const stepId = safeId(step?.id);
      const linkTypeId = referenceId(step?.linkTypeId);
      const sourceObjectTypeId = referenceId(step?.sourceObjectTypeId);
      const targetObjectTypeId = referenceId(step?.targetObjectTypeId);
      if (!stepId || !linkTypeId || !sourceObjectTypeId || !targetObjectTypeId) return null;
      return {
        id: stepId,
        linkTypeId,
        direction: step?.direction === "incoming" ? "incoming" : "outgoing",
        sourceObjectTypeId,
        targetObjectTypeId
      };
    })
    .filter((step): step is VertexGraphTraversalStep => Boolean(step))
    .slice(0, VERTEX_GRAPH_MAX_TRAVERSAL_STEPS);
  if (!steps.length
    || steps[0]?.sourceObjectTypeId !== layerObjectTypes.get(sourceLayerId)
    || steps.some((step, index) => index > 0 && steps[index - 1]?.targetObjectTypeId !== step.sourceObjectTypeId)) return null;
  return { id, name: textValue(record.name, 180) ?? "Search Around", sourceLayerId, steps };
}

function parseTimeComparison(value: unknown): VertexGraphTimeComparison | null {
  const record = recordValue(value);
  const id = safeId(record?.id);
  const from = isoDate(record?.from);
  const to = isoDate(record?.to);
  if (!id || !from || !to || Date.parse(from) > Date.parse(to)) return null;
  return {
    id,
    label: textValue(record?.label, 120) ?? "Comparison",
    from,
    to,
    ...(isoDate(record?.cursor) ? { cursor: isoDate(record?.cursor) } : {}),
    ...(safeId(record?.scenarioRunId) ? { scenarioRunId: safeId(record?.scenarioRunId) } : {})
  };
}

export function parseVertexGraphState(value: unknown): VertexGraphState | null {
  const record = recordValue(value);
  if (!record) return null;
  const graphId = safeId(record.graphId);
  if (!graphId) return null;
  const layers = (Array.isArray(record.layers) ? record.layers : [])
    .map(parseLayer)
    .filter((layer): layer is VertexGraphLayer => Boolean(layer))
    .slice(0, VERTEX_GRAPH_MAX_LAYERS);
  const uniqueLayers = Array.from(new Map(layers.map((layer) => [layer.id, layer])).values());
  const layerIds = new Set(uniqueLayers.map((layer) => layer.id));
  const layerObjectTypes = new Map(uniqueLayers.map((layer) => [layer.id, layer.objectTypeId]));
  const relationships = (Array.isArray(record.relationships) ? record.relationships : [])
    .map((relationship) => parseRelationship(relationship, layerIds))
    .filter((relationship): relationship is VertexGraphRelationship => Boolean(relationship))
    .slice(0, VERTEX_GRAPH_MAX_RELATIONSHIPS);
  const traversals = (Array.isArray(record.traversals) ? record.traversals : [])
    .map((traversal) => parseTraversal(traversal, layerObjectTypes))
    .filter((traversal): traversal is VertexGraphTraversalDefinition => Boolean(traversal))
    .slice(0, VERTEX_GRAPH_MAX_TRAVERSALS);
  const timeRecord = recordValue(record.timeSelection);
  const layout = VERTEX_GRAPH_LAYOUTS.includes(record.layout as VertexGraphLayout)
    ? record.layout as VertexGraphLayout
    : "auto";
  const scenarioRecord = recordValue(record.scenario);
  const scenarioId = safeId(scenarioRecord?.scenarioId);
  const actionSteps = parseScenarioActionSteps(scenarioRecord?.actionSteps, layerIds);
  const actionStepIds = new Set(actionSteps.map((step) => step.id));
  const objectives = parseScenarioObjectives(scenarioRecord?.objectives);
  const playbackSpeedCandidate = Number(timeRecord?.playbackSpeed);
  const playbackSpeed = [1, 2, 5, 10, 100].includes(playbackSpeedCandidate) ? playbackSpeedCandidate : 1;
  const comparisons = (Array.isArray(timeRecord?.comparisons) ? timeRecord.comparisons : [])
    .map(parseTimeComparison)
    .filter((comparison): comparison is VertexGraphTimeComparison => Boolean(comparison))
    .slice(0, VERTEX_GRAPH_MAX_TIME_COMPARISONS);
  const filterFrom = isoDate(timeRecord?.filterFrom);
  const filterTo = isoDate(timeRecord?.filterTo);
  const hasValidTimeFilter = Boolean(filterFrom && filterTo && Date.parse(filterFrom) <= Date.parse(filterTo));
  const filters: VertexGraphFilter[] = (Array.isArray(record.filters) ? record.filters : [])
    .map((value): VertexGraphFilter | null => {
      const filter = recordValue(value);
      const id = safeId(filter?.id);
      const layerId = safeId(filter?.layerId);
      const propertyId = referenceId(filter?.propertyId);
      if (!id || !layerId || !propertyId || !layerIds.has(layerId)) return null;
      const values = Array.isArray(filter?.values)
        ? filter.values.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 256)).slice(0, 50)
        : [];
      if (!values.length) return null;
      return { id, layerId, propertyId, operator: filter?.operator === "exclude" ? "exclude" : "include", values };
    })
    .filter((filter): filter is VertexGraphFilter => Boolean(filter))
    .slice(0, 100);
  return {
    graphId,
    title: textValue(record.title, 180) ?? "Untitled graph",
    description: textValue(record.description, 2_000) ?? "",
    layout,
    layers: uniqueLayers,
    relationships: Array.from(new Map(relationships.map((relationship) => [relationship.id, relationship])).values()),
    traversals: Array.from(new Map(traversals.map((traversal) => [traversal.id, traversal])).values()),
    timeSelection: {
      enabled: timeRecord?.enabled === true,
      ...(isoDate(timeRecord?.from) ? { from: isoDate(timeRecord?.from) } : {}),
      ...(isoDate(timeRecord?.to) ? { to: isoDate(timeRecord?.to) } : {}),
      ...(isoDate(timeRecord?.cursor) ? { cursor: isoDate(timeRecord?.cursor) } : {}),
      ...(hasValidTimeFilter ? { filterFrom, filterTo } : {}),
      playbackSpeed,
      comparisons
    },
    ...(scenarioId ? { scenario: {
      scenarioId,
      ...(safeId(scenarioRecord?.runId) ? { runId: safeId(scenarioRecord?.runId) } : {}),
      ...(safeId(scenarioRecord?.baselineRunId) ? { baselineRunId: safeId(scenarioRecord?.baselineRunId) } : {}),
      comparisonRunIds: referenceList(scenarioRecord?.comparisonRunIds, 8),
      parameters: scenarioRunParameters(scenarioRecord?.parameters),
      metricKeys: referenceList(scenarioRecord?.metricKeys, VERTEX_GRAPH_MAX_SCENARIO_METRICS),
      actionSteps,
      objectives,
      candidates: parseScenarioCandidates(scenarioRecord?.candidates, actionStepIds)
    } } : {}),
    filters,
    showEvents: record.showEvents !== false,
    showEdgeLabels: record.showEdgeLabels !== false
  };
}

function parseRevision(value: unknown): VertexGraphRevision | null {
  const record = recordValue(value);
  if (!record) return null;
  const revision = Number(record.revision);
  const savedAt = isoDate(record.savedAt);
  const graph = parseVertexGraphState(record.graph);
  if (!Number.isSafeInteger(revision) || revision < 1 || !savedAt || !graph) return null;
  return {
    revision,
    savedAt,
    ...(textValue(record.savedBy, 180) ? { savedBy: textValue(record.savedBy, 180) } : {}),
    ...(textValue(record.message, 500) ? { message: textValue(record.message, 500) } : {}),
    graph
  };
}

export function parseVertexGraphDocumentEnvelope(value: unknown): VertexGraphDocumentEnvelope | null {
  const record = recordValue(value);
  if (!record || record.kind !== VERTEX_GRAPH_CONTENT_KIND || record.version !== VERTEX_GRAPH_CONTENT_VERSION) return null;
  const graph = parseVertexGraphState(record.graph);
  if (!graph) return null;
  const revisions = (Array.isArray(record.revisions) ? record.revisions : [])
    .map(parseRevision)
    .filter((revision): revision is VertexGraphRevision => Boolean(revision))
    .sort((left, right) => left.revision - right.revision)
    .slice(-VERTEX_GRAPH_MAX_REVISIONS);
  return {
    kind: VERTEX_GRAPH_CONTENT_KIND,
    version: VERTEX_GRAPH_CONTENT_VERSION,
    graph,
    revisions: Array.from(new Map(revisions.map((revision) => [revision.revision, revision])).values())
  };
}

export function createVertexGraphDocument(graphId: string, title = "Untitled graph"): VertexGraphDocumentEnvelope {
  const graph: VertexGraphState = {
    graphId,
    title,
    description: "",
    layout: "auto",
    layers: [],
    relationships: [],
    traversals: [],
    timeSelection: { enabled: false, playbackSpeed: 1, comparisons: [] },
    filters: [],
    showEvents: true,
    showEdgeLabels: true
  };
  return { kind: VERTEX_GRAPH_CONTENT_KIND, version: VERTEX_GRAPH_CONTENT_VERSION, graph, revisions: [] };
}

export function appendVertexGraphRevision(
  document: VertexGraphDocumentEnvelope,
  graph: VertexGraphState,
  options: { savedAt?: string; savedBy?: string; message?: string } = {}
): VertexGraphDocumentEnvelope {
  const parsedGraph = parseVertexGraphState(graph);
  if (!parsedGraph) throw new Error("invalid Vertex graph state");
  const revision = (document.revisions.at(-1)?.revision ?? 0) + 1;
  const next: VertexGraphRevision = {
    revision,
    savedAt: options.savedAt ?? new Date().toISOString(),
    ...(options.savedBy?.trim() ? { savedBy: options.savedBy.trim() } : {}),
    ...(options.message?.trim() ? { message: options.message.trim() } : {}),
    graph: parsedGraph
  };
  return {
    kind: VERTEX_GRAPH_CONTENT_KIND,
    version: VERTEX_GRAPH_CONTENT_VERSION,
    graph: parsedGraph,
    revisions: [...document.revisions, next].slice(-VERTEX_GRAPH_MAX_REVISIONS)
  };
}
