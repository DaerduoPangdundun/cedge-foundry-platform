import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphState,
  WorkflowLineagePresentationFrame,
  WorkflowLineageSettings,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import { WORKFLOW_LINEAGE_MIN_ZOOM } from "#shared/workflow-lineage";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import {
  workflowLineageScopePayload,
  workflowLineageStorageRuntimeId,
  type WorkflowLineageStorageScope
} from "../persistence/workflow_lineage_scope.js";
import type { PlatformWorkflowLineageSettingsRecord } from "../persistence/platform_workflow_lineage_persistence.js";

const WORKFLOW_LINEAGE_AREA = "workflow-lineage";
const WORKFLOW_LINEAGE_SETTINGS_VERSION = 1;
const MAX_WORKFLOW_NAME_LENGTH = 120;
const MAX_GRAPH_NODE_COUNT = 500;
const MAX_GRAPH_TEXT_NODE_COUNT = 100;
const MAX_GRAPH_TEXT_LENGTH = 8_000;
const MAX_PRESENTATION_FRAME_COUNT = 50;
const MAX_CUSTOM_COLOR_GROUP_COUNT = 24;
const graphColorModes = new Set([
  "nodeType",
  "custom",
  "ontologyStatus",
  "ontologyPermission",
  "resourcePermission",
  "actionRule",
  "usage",
  "outOfDateFunctions",
  "applicationViews",
  "automationExpiration",
  "lastModified",
  "folder",
  "project",
  "functionsRepository",
  "status",
  "branch",
  "modelRequests",
  "tokenUsage"
]);
const graphDependencyScopes = new Set(["all", "direct", "upstream", "downstream"]);
const graphResourceFilters = new Set(["all", "objects", "actions", "issues", "branch"]);

export class WorkflowLineageSettingsError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function workflowLineageNamespace(): string {
  return persistenceNamespace();
}

function requireWorkflowLineagePersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new WorkflowLineageSettingsError("PostgreSQL persistence is required for workflow lineage settings", 503);
  }
  return persistence;
}

function normalizeStoredSettings(value: unknown, fallbackName: string): WorkflowLineageSettings | null {
  if (!value || typeof value !== "object") return null;
  const settings = value as Partial<PlatformWorkflowLineageSettingsRecord>;
  if (settings.version !== WORKFLOW_LINEAGE_SETTINGS_VERSION && settings.version !== undefined) return null;
  const workflowName = typeof settings.workflowName === "string" && settings.workflowName.trim()
    ? settings.workflowName.trim()
    : fallbackName;
  const updatedAt = typeof settings.updatedAt === "string" && settings.updatedAt.trim()
    ? settings.updatedAt
    : new Date(0).toISOString();
  let graph: WorkflowLineageGraphState | undefined;
  try {
    graph = settings.graph === undefined ? undefined : normalizeWorkflowLineageGraphState(settings.graph);
  } catch {
    graph = undefined;
  }
  return {
    ...(graph ? { graph } : {}),
    settingsRevision: typeof settings.settingsRevision === "number"
      && Number.isSafeInteger(settings.settingsRevision) && settings.settingsRevision >= 0
      ? settings.settingsRevision : 0,
    graphRevision: settings.graphRevision ?? (graph ? updatedAt : "0"),
    nameRevision: settings.nameRevision ?? updatedAt,
    workflowName,
    updatedAt,
    updatedBy: typeof settings.updatedBy === "string" && settings.updatedBy.trim() ? settings.updatedBy : undefined
  };
}

export function normalizeWorkflowLineageGraphState(value: unknown): WorkflowLineageGraphState {
  if (!value || typeof value !== "object") {
    throw new WorkflowLineageSettingsError("graph must be an object");
  }
  const graph = value as Partial<WorkflowLineageGraphState>;
  if (graph.version !== 1 && graph.version !== 2 && graph.version !== 3 && graph.version !== 4) {
    throw new WorkflowLineageSettingsError("graph.version must be 1, 2, 3, or 4");
  }
  if (!graphColorModes.has(String(graph.colorMode))) {
    throw new WorkflowLineageSettingsError("graph.colorMode is invalid");
  }
  if (!graphDependencyScopes.has(String(graph.dependencyScope))) {
    throw new WorkflowLineageSettingsError("graph.dependencyScope is invalid");
  }
  if (!graphResourceFilters.has(String(graph.filter))) {
    throw new WorkflowLineageSettingsError("graph.filter is invalid");
  }
  const viewport = normalizeGraphViewport(graph.viewport, "graph.viewport");
  const nodePositions = normalizeGraphNodePositions(graph.nodePositions, "graph.nodePositions");
  if (!Array.isArray(graph.selectedNodeIds) || graph.selectedNodeIds.length > MAX_GRAPH_NODE_COUNT) {
    throw new WorkflowLineageSettingsError(`graph.selectedNodeIds supports at most ${MAX_GRAPH_NODE_COUNT} nodes`);
  }
  const selectedNodeIds = Array.from(new Set(graph.selectedNodeIds.map((nodeId) => {
    if (typeof nodeId !== "string" || !nodeId.trim()) {
      throw new WorkflowLineageSettingsError("graph.selectedNodeIds contains an invalid node id");
    }
    return nodeId.trim();
  })));
  const hiddenNodeIds = normalizeGraphNodeIds(graph.hiddenNodeIds ?? [], "graph.hiddenNodeIds");
  const memberNodeIds = graph.version === 4
    ? normalizeGraphNodeIds(graph.memberNodeIds ?? [], "graph.memberNodeIds")
    : undefined;
  for (const field of ["leftCollapsed", "previewCollapsed", "rightCollapsed"] as const) {
    if (typeof graph[field] !== "boolean") throw new WorkflowLineageSettingsError(`graph.${field} must be a boolean`);
  }
  const textNodes = normalizeGraphTextNodes(graph.textNodes ?? [], "graph.textNodes");
  const customColorGroups = normalizeCustomColorGroups(graph.customColorGroups ?? [], "graph.customColorGroups");
  if (!Array.isArray(graph.presentationFrames ?? [])) {
    throw new WorkflowLineageSettingsError("graph.presentationFrames must be an array");
  }
  if ((graph.presentationFrames ?? []).length > MAX_PRESENTATION_FRAME_COUNT) {
    throw new WorkflowLineageSettingsError(`graph.presentationFrames supports at most ${MAX_PRESENTATION_FRAME_COUNT} frames`);
  }
  const presentationFrames = (graph.presentationFrames ?? []).map((frame, index) =>
    normalizePresentationFrame(frame, `graph.presentationFrames[${index}]`)
  );
  const frameIds = new Set(presentationFrames.map((frame) => frame.id));
  const activePresentationFrameId = typeof graph.activePresentationFrameId === "string"
    && frameIds.has(graph.activePresentationFrameId)
    ? graph.activePresentationFrameId
    : undefined;
  return {
    version: 4,
    colorMode: graph.colorMode as WorkflowLineageGraphState["colorMode"],
    ...(customColorGroups.length ? { customColorGroups } : {}),
    dependencyScope: graph.dependencyScope as WorkflowLineageGraphState["dependencyScope"],
    filter: graph.filter as WorkflowLineageGraphState["filter"],
    leftCollapsed: Boolean(graph.leftCollapsed),
    nodePositions,
    previewCollapsed: Boolean(graph.previewCollapsed),
    rightCollapsed: Boolean(graph.rightCollapsed),
    selectedNodeIds,
    ...(memberNodeIds ? { memberNodeIds } : {}),
    hiddenNodeIds,
    viewport,
    textNodes,
    presentationFrames,
    ...(activePresentationFrameId ? { activePresentationFrameId } : {})
  };
}

function normalizeGraphNodeIds(value: unknown, path: string): string[] {
  if (!Array.isArray(value) || value.length > MAX_GRAPH_NODE_COUNT) {
    throw new WorkflowLineageSettingsError(`${path} supports at most ${MAX_GRAPH_NODE_COUNT} nodes`);
  }
  return Array.from(new Set(value.map((nodeId) => {
    if (typeof nodeId !== "string" || !nodeId.trim()) {
      throw new WorkflowLineageSettingsError(`${path} contains an invalid node id`);
    }
    return nodeId.trim();
  })));
}

function normalizeCustomColorGroups(value: unknown, path: string): WorkflowLineageCustomColorGroup[] {
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_COLOR_GROUP_COUNT) {
    throw new WorkflowLineageSettingsError(`${path} supports at most ${MAX_CUSTOM_COLOR_GROUP_COUNT} groups`);
  }
  const seenIds = new Set<string>();
  const assignedNodeIds = new Set<string>();
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object") {
      throw new WorkflowLineageSettingsError(`${path}[${index}] is invalid`);
    }
    const group = candidate as Partial<WorkflowLineageCustomColorGroup>;
    const id = typeof group.id === "string" ? group.id.trim() : "";
    const name = typeof group.name === "string" ? group.name.trim() : "";
    const color = typeof group.color === "string" ? group.color.trim().toLowerCase() : "";
    if (!id || seenIds.has(id)) throw new WorkflowLineageSettingsError(`${path}[${index}].id is invalid`);
    if (!name || name.length > 80) throw new WorkflowLineageSettingsError(`${path}[${index}].name is invalid`);
    if (!/^#[0-9a-f]{6}$/.test(color)) throw new WorkflowLineageSettingsError(`${path}[${index}].color is invalid`);
    const nodeIds = normalizeGraphNodeIds(group.nodeIds ?? [], `${path}[${index}].nodeIds`);
    if (nodeIds.some((nodeId) => assignedNodeIds.has(nodeId))) {
      throw new WorkflowLineageSettingsError(`${path} assigns a node to multiple groups`);
    }
    seenIds.add(id);
    nodeIds.forEach((nodeId) => assignedNodeIds.add(nodeId));
    return { id, name, color, nodeIds };
  });
}

function normalizeGraphViewport(value: unknown, path: string): { x: number; y: number; zoom: number } {
  if (!value || typeof value !== "object") throw new WorkflowLineageSettingsError(`${path} is invalid`);
  const viewport = value as { x?: unknown; y?: unknown; zoom?: unknown };
  if (![viewport.x, viewport.y, viewport.zoom].every(Number.isFinite)) {
    throw new WorkflowLineageSettingsError(`${path} is invalid`);
  }
  const zoom = Number(viewport.zoom);
  if (zoom < WORKFLOW_LINEAGE_MIN_ZOOM || zoom > 3) throw new WorkflowLineageSettingsError(`${path}.zoom is out of range`);
  return { x: Number(viewport.x), y: Number(viewport.y), zoom };
}

function normalizeGraphNodePositions(value: unknown, path: string): Record<string, { x: number; y: number }> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkflowLineageSettingsError(`${path} must be an object`);
  }
  const entries = Object.entries(value as Record<string, { x?: unknown; y?: unknown }>);
  if (entries.length > MAX_GRAPH_NODE_COUNT) {
    throw new WorkflowLineageSettingsError(`${path} supports at most ${MAX_GRAPH_NODE_COUNT} nodes`);
  }
  return Object.fromEntries(entries.map(([nodeId, position]) => {
    if (!nodeId.trim() || !position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
      throw new WorkflowLineageSettingsError(`${path} contains an invalid position`);
    }
    return [nodeId, { x: Number(position.x), y: Number(position.y) }];
  }));
}

function normalizeGraphTextNodes(value: unknown, path: string): WorkflowLineageTextNode[] {
  if (!Array.isArray(value)) throw new WorkflowLineageSettingsError(`${path} must be an array`);
  if (value.length > MAX_GRAPH_TEXT_NODE_COUNT) {
    throw new WorkflowLineageSettingsError(`${path} supports at most ${MAX_GRAPH_TEXT_NODE_COUNT} nodes`);
  }
  const seenIds = new Set<string>();
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object") {
      throw new WorkflowLineageSettingsError(`${path}[${index}] is invalid`);
    }
    const node = candidate as Partial<WorkflowLineageTextNode>;
    const id = typeof node.id === "string" ? node.id.trim() : "";
    const markdown = typeof node.markdown === "string" ? node.markdown : "";
    if (!id || seenIds.has(id)) throw new WorkflowLineageSettingsError(`${path} contains an invalid or duplicate id`);
    if (markdown.length > MAX_GRAPH_TEXT_LENGTH) throw new WorkflowLineageSettingsError(`${path}[${index}].markdown is too long`);
    if (![node.x, node.y, node.width, node.height].every(Number.isFinite)) {
      throw new WorkflowLineageSettingsError(`${path}[${index}] contains invalid geometry`);
    }
    const width = Number(node.width);
    const height = Number(node.height);
    if (width < 180 || width > 1_200 || height < 96 || height > 1_000) {
      throw new WorkflowLineageSettingsError(`${path}[${index}] size is out of range`);
    }
    const color = typeof node.color === "string" && /^#[0-9a-f]{6}$/i.test(node.color)
      ? node.color.toLowerCase()
      : "#ffffff";
    seenIds.add(id);
    return {
      id,
      markdown,
      x: Number(node.x),
      y: Number(node.y),
      width,
      height,
      color
    };
  });
}

function normalizePresentationFrame(value: unknown, path: string): WorkflowLineagePresentationFrame {
  if (!value || typeof value !== "object") throw new WorkflowLineageSettingsError(`${path} is invalid`);
  const frame = value as Partial<WorkflowLineagePresentationFrame>;
  const id = typeof frame.id === "string" ? frame.id.trim() : "";
  const name = typeof frame.name === "string" ? frame.name.trim() : "";
  if (!id) throw new WorkflowLineageSettingsError(`${path}.id is required`);
  if (!name || name.length > 120) throw new WorkflowLineageSettingsError(`${path}.name is invalid`);
  if (!graphColorModes.has(String(frame.colorMode))) throw new WorkflowLineageSettingsError(`${path}.colorMode is invalid`);
  const customColorGroups = normalizeCustomColorGroups(
    frame.customColorGroups ?? [],
    `${path}.customColorGroups`
  );
  return {
    id,
    name,
    colorMode: frame.colorMode as WorkflowLineagePresentationFrame["colorMode"],
    ...(customColorGroups.length ? { customColorGroups } : {}),
    nodePositions: normalizeGraphNodePositions(frame.nodePositions, `${path}.nodePositions`),
    textNodes: normalizeGraphTextNodes(frame.textNodes ?? [], `${path}.textNodes`),
    viewport: normalizeGraphViewport(frame.viewport, `${path}.viewport`)
  };
}

export function defaultWorkflowLineageName(locale = "en-US"): string {
  return locale.toLowerCase().startsWith("zh") ? "新工作流" : "New workflow";
}

export function normalizeWorkflowLineageName(value: unknown): string {
  if (typeof value !== "string") {
    throw new WorkflowLineageSettingsError("workflowName must be a string");
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    throw new WorkflowLineageSettingsError("workflowName is required");
  }
  if (normalized.length > MAX_WORKFLOW_NAME_LENGTH) {
    throw new WorkflowLineageSettingsError(`workflowName must be ${MAX_WORKFLOW_NAME_LENGTH} characters or less`);
  }
  return normalized;
}

export async function readWorkflowLineageSettings(
  runtimeId: string,
  fallbackName: string,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageSettings> {
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const persistenceService = requireWorkflowLineagePersistence(persistence);
  const workflowLineage = requireDedicatedWorkflowLineagePersistence(persistenceService);
  try {
    const persisted = await workflowLineage.getSettings(
      workflowLineageNamespace(),
      storageRuntimeId,
      scopePayload
    );
    const normalized = normalizeStoredSettings(persisted, fallbackName);
    if (normalized) return normalized;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read workflow lineage settings");
    throw error;
  }

  return {
    workflowName: fallbackName,
    settingsRevision: 0,
    graphRevision: "0",
    nameRevision: "0",
    updatedAt: new Date(0).toISOString()
  };
}

export async function writeWorkflowLineageSettings(
  runtimeId: string,
  values: Pick<WorkflowLineageSettings, "workflowName" | "graph" | "graphRevision" | "nameRevision"> & {
    settingsRevision: number;
  },
  actor: string,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageSettings> {
  const verifiedActor = requiredWorkflowLineageActor(actor);
  const now = new Date().toISOString();
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const persistenceService = requireWorkflowLineagePersistence(persistence);
  requireDedicatedWorkflowLineagePersistence(persistenceService);
  const settings: PlatformWorkflowLineageSettingsRecord = {
    version: WORKFLOW_LINEAGE_SETTINGS_VERSION,
    runtimeId: storageRuntimeId,
    ...values,
    updatedAt: now,
    updatedBy: verifiedActor,
    ...scopePayload
  };

  try {
    await persistenceService.writeBatch([
      {
        kind: "workflow-lineage.settings.upsert",
        namespace: workflowLineageNamespace(),
        organizationId: scopePayload.organizationId,
        spaceId: scopePayload.spaceId,
        settings
      },
      {
        kind: "event.append",
        event: {
          namespace: workflowLineageNamespace(),
          area: WORKFLOW_LINEAGE_AREA,
          eventType: "workflow-lineage.workflow.renamed",
          recordId: storageRuntimeId,
          organizationId: scopePayload.organizationId,
          spaceId: scopePayload.spaceId,
          payload: {
            runtimeId,
            ...(storageRuntimeId !== runtimeId ? { storageRuntimeId } : {}),
            ...scopePayload,
            workflowName: values.workflowName,
            updatedAt: now,
            updatedBy: verifiedActor
          }
        }
      }
    ]);
    return {
      ...values,
      updatedAt: settings.updatedAt,
      updatedBy: settings.updatedBy
    };
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist workflow lineage settings");
    throw error;
  }
}

function requiredWorkflowLineageActor(actor: unknown): string {
  if (typeof actor !== "string" || !actor.trim()) {
    throw new Error("verified actor is required for workflow lineage settings");
  }
  return actor.trim();
}

function requireDedicatedWorkflowLineagePersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["workflowLineage"]> {
  if (!persistence.workflowLineage) {
    throw new WorkflowLineageSettingsError("PostgreSQL workflow lineage persistence is required", 503);
  }
  return persistence.workflowLineage;
}
