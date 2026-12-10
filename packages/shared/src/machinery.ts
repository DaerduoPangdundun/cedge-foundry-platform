import type { MarketplaceInstallation } from "./marketplace.js";
export type {MachineryObjectEditHistoryRequest, MachineryObjectEditHistoryResponse, MachineryObjectEditHistoryRow} from "./domains/machinery/machinery_object_edit_history.js";
export type {MachineryObjectStateInterval, MachineryObjectStateProjection} from "./domains/machinery/machinery_object_state_projection.js";

export { MACHINERY_RESOURCE_TYPE } from "./domains/machinery/machinery_resource.js";
export type { MachineryResourceType } from "./domains/machinery/machinery_resource.js";
import type { PageEnvelope } from "./pagination.js";
export const MACHINERY_DEFINITION_FILE_NAME =
  "machinery-definition.json" as const;
export const MACHINERY_PROCESS_OUTPUT_PORT_PREFIX = "process:" as const;
export const MACHINERY_ROOT_PROCESS_INPUT_PORT_PREFIX = "root:" as const;
export const MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT = 1_000_000 as const;
/**
 * Interactive browser work is intentionally bounded. Larger populations must
 * use the server-side Machinery runtime aggregations instead of materializing
 * every Object/Process Log row in the client.
 */
export const MACHINERY_BROWSER_INPUT_LIMIT = 100_000 as const;

export function machineryRootProcessInputPortId(processObjectId: string): string {
  const normalized = processObjectId.trim();
  if (!normalized) throw new Error("Machinery root input requires a process Object identifier.");
  return `${MACHINERY_ROOT_PROCESS_INPUT_PORT_PREFIX}${normalized}`;
}

export function machineryProcessObjectIdFromRootInputPort(portId: string): string | null {
  if (!portId.startsWith(MACHINERY_ROOT_PROCESS_INPUT_PORT_PREFIX)) return null;
  const processObjectId = portId.slice(MACHINERY_ROOT_PROCESS_INPUT_PORT_PREFIX.length).trim();
  return processObjectId || null;
}

export function machineryRootProcessIdentity(
  processObjectId: string,
  processId: string,
): string {
  const normalizedObjectId = processObjectId.trim();
  const normalizedProcessId = processId.trim();
  if (!normalizedObjectId || !normalizedProcessId) {
    throw new Error("Machinery root identity requires process Object and process identifiers.");
  }
  return `${normalizedObjectId}\u0000${normalizedProcessId}`;
}

export function machineryProcessOutputPortId(processObjectId: string): string {
  const normalized = processObjectId.trim();
  if (!normalized) throw new Error("Machinery process output requires a process Object identifier.");
  return `${MACHINERY_PROCESS_OUTPUT_PORT_PREFIX}${normalized}`;
}

export function machineryProcessObjectIdFromOutputPort(portId: string): string | null {
  if (!portId.startsWith(MACHINERY_PROCESS_OUTPUT_PORT_PREFIX)) return null;
  const processObjectId = portId.slice(MACHINERY_PROCESS_OUTPUT_PORT_PREFIX.length).trim();
  return processObjectId || null;
}

/**
 * Return process objects represented by explicitly bound output ports.
 * Machinery outputs are optional per process, so callers must not infer a
 * binding merely because a process object exists in the definition.
 */
export function machineryProcessObjectIdsFromOutputPorts(
  portIds: Iterable<string>,
): string[] {
  const processObjectIds = new Set<string>();
  for (const portId of portIds) {
    const processObjectId = machineryProcessObjectIdFromOutputPort(portId);
    if (processObjectId) processObjectIds.add(processObjectId);
  }
  return [...processObjectIds];
}

export type MachineryPosition = {
  x: number;
  y: number;
};

export type MachineryGraphSelection =
  | { kind: "state"; id: string }
  | { kind: "transition"; id: string }
  | { kind: "container"; id: string }
  | null;

export type MachineryProcessObject = {
  id: string;
  label: string;
  objectTypeId: string;
  statePropertyId: string;
  statePropertyEnumRid?: string;
};

type MachineryProcessContainerBase = {
  id: string;
  label: string;
  processObjectId: string;
};

export type MachineryProcessContainer = MachineryProcessContainerBase & (
  | {
      parentContainerId?: never;
      parentLink?: never;
    }
  | {
      parentContainerId: string;
      /** Direction is expressed from the parent process object to this subprocess object. */
      parentLink: {
        linkTypeId: string;
        direction: "outgoing" | "incoming";
      };
      /** Parent-state boundary used when the widget collapses this subprocess. */
      implicitTransition?: {
        inputStateIds: string[];
        outputStateIds: string[];
      };
    }
);

export type MachineryState = {
  id: string;
  containerId: string;
  label: string;
  value: string;
  position: MachineryPosition;
  initial?: boolean;
  terminal?: boolean;
};

export type MachineryTransitionKind = "action" | "automation";

/**
 * Governed effects that an Automate transition can execute.  Machinery only
 * authors the process relationship; the referenced Action, Logic, Function,
 * or notification remains owned by its platform application.
 */
export type MachineryAutomationEffect =
  | {
      id: string;
      kind: "action";
      actionTypeRid: string;
      description?: string;
    }
  | {
      id: string;
      kind: "logic";
      logicId: string;
      version?: string;
      description?: string;
    }
  | {
      id: string;
      kind: "function";
      functionId: string;
      version?: string;
      description?: string;
    }
  | {
      id: string;
      kind: "notification";
      target: string;
      subject?: string;
      body?: string;
      description?: string;
    };

export type MachineryTransition = {
  id: string;
  containerId: string;
  label: string;
  kind: MachineryTransitionKind;
  inputStateIds: string[];
  outputStateIds: string[];
  position: MachineryPosition;
  actionTypeRid?: string;
  automation?: {
    trigger: "object-change" | "schedule" | "webhook";
    effects?: MachineryAutomationEffect[];
    effectExecution?: "parallel" | "sequential";
    queueEvents?: boolean;
  };
  /** Runtime-only projection of a collapsed subprocess; never authored as an Action. */
  implicitSubprocessContainerId?: string;
};

export type MachineryProcessLogBinding = {
  id: string;
  processObjectId: string;
  logObjectTypeId: string;
  fields: {
    logId: string;
    processId: string;
    oldState: string;
    newState: string;
    timestamp: string;
    latest?: string;
    /** Duration leading into this row's state transition (associated with oldState). */
    durationMillis?: string;
    /** Duration of the new-state interval; distinct from the incoming transition duration above. */
    stateDurationMillis?: string;
    /** When mapped, only true admits a process to whole-lifetime metrics and paths. */
    historyComplete?: string;
    /** Separates observed segments so absent history never becomes an inferred transition duration. */
    historySegmentId?: string;
    path?: string;
    actionTypeRid?: string;
    owningRid?: string;
  };
};

export * from "./domains/machinery/machinery_retained_history.js";

export type MachineryProcessLogSource = "external_changelog" | "object_edit_history";
export type MachineryProcessLogSetupMode = "managed" | "custom";

export type MachineryProcessLogSetupPreflightRequest = {
  processObjectTypeId: string;
  statePropertyId: string;
  mode: MachineryProcessLogSetupMode;
  source: MachineryProcessLogSource;
  logObjectTypeId?: string;
  sourceDatasetResourceId?: string;
  changelogFields?: {
    processId: string;
    state: string;
    timestamp: string;
    isDeleted?: string;
  };
};

export type MachineryChangelogDatasetColumn = {
  id: string;
  label: string;
  type: "string" | "timestamp" | "boolean" | "unknown";
};

export type MachineryChangelogDatasetSource = {
  resourceId: string;
  name: string;
  resourceType: string;
  columns: MachineryChangelogDatasetColumn[];
};

/**
 * Availability of the platform-managed Object edit-history source.
 *
 * The Ontology Object edit-history flag is an Object capability. The platform
 * adapter exposes that journal through a governed native Pipeline and indexed
 * Process Log Object, so setup still verifies the published artifacts before
 * connecting the source.
 */
export type MachineryPlatformEditHistoryCapability = {
  status: "available" | "adapter_unavailable";
  reason: string;
};

export type MachineryProcessLogSetupOptionsResponse = {
  ok: true;
  kind: "machinery_process_log_setup_options";
  generatedAt: string;
  projectId: string;
  changelogDatasets: MachineryChangelogDatasetSource[];
  platformEditHistory: MachineryPlatformEditHistoryCapability;
};

export type MachineryProcessLogSetupArtifactStatus =
  | "ready"
  | "pending"
  | "missing"
  | "incompatible"
  | "not_required";

export type MachineryProcessLogSetupPreflightResponse = {
  ok: boolean;
  kind: "machinery_process_log_setup_preflight";
  generatedAt: string;
  projectId: string;
  status: "ready" | "installation_required" | "blocked";
  mode: MachineryProcessLogSetupMode;
  source: MachineryProcessLogSource;
  processObjectTypeId: string;
  statePropertyId: string;
  binding?: Omit<MachineryProcessLogBinding, "id" | "processObjectId">;
  artifacts: {
    processObject: MachineryProcessLogSetupArtifactStatus;
    processLogObject: MachineryProcessLogSetupArtifactStatus;
    ontologyLink: MachineryProcessLogSetupArtifactStatus;
    pipeline: MachineryProcessLogSetupArtifactStatus;
  };
  editHistoryEnabled: boolean;
  platformEditHistory: MachineryPlatformEditHistoryCapability;
  issues: string[];
};

export type MachineryProcessLogSetupInstallRequest = MachineryProcessLogSetupPreflightRequest;

export type MachineryProcessLogSetupInstallResponse = {
  ok: boolean;
  kind: "machinery_process_log_setup_installation";
  generatedAt: string;
  projectId: string;
  status: "awaiting_review" | "installed";
  logObjectTypeId: string;
  binding: Omit<MachineryProcessLogBinding, "id" | "processObjectId">;
  installation: MarketplaceInstallation;
  initialization?: MachineryProcessLogSetupInitializationResponse;
};

export type MachineryProcessLogSetupInitializationStatus = "ready" | "pending_index";

export type MachineryProcessLogSetupInitializationResponse = {
  ok: boolean;
  kind: "machinery_process_log_setup_initialization";
  generatedAt: string;
  projectId: string;
  status: MachineryProcessLogSetupInitializationStatus;
  logObjectTypeId: string;
  pipelineResourceId: string;
  outputId: string;
  sourceDatasetResourceId: string;
  build: "already_succeeded" | "built";
  schedule: "existing" | "created";
  objectIndex: "ready" | "indexing" | "stale" | "unavailable";
  binding: Omit<MachineryProcessLogBinding, "id" | "processObjectId">;
};

export type MachineryMiningSettings = {
  source: "process" | "log" | "both";
  include: "states" | "transitions" | "both";
  thresholdMode: "cumulative";
  threshold: number;
  excludedElementIds: string[];
};

/** Latest enumerable state observed directly on a governed process object. */
export type MachineryProcessObservation = {
  processObjectId: string;
  processId: string;
  /** Root-process object whose ObjectSet admitted this process instance. */
  rootProcessId: string;
  state: string;
};

export type MachineryMetricView = {
  id: string;
  label: string;
  nodeMetric:
    | "historical-count"
    | "current-count"
    | "historical-duration"
    | "current-duration";
  edgeMetric?: "transition-count" | "median-duration";
  sankeyEdges?: boolean;
  format?: {
    style: "automatic" | "number" | "duration";
    decimals: 0 | 1 | 2;
    compact?: boolean;
  };
  conditionalColoring?: MachineryMetricColorRule[];
};

export type MachineryMetricColorRule = {
  id: string;
  operator: "gt" | "gte" | "lt" | "lte" | "eq";
  threshold: number;
  color: "blue" | "green" | "orange" | "red" | "violet";
};

export type MachineryAnalysisSettings = {
  metricViews: MachineryMetricView[];
  activeMetricViewId: string;
  conformanceFiltering: boolean;
  showTransitionNodes: boolean;
  showSubprocesses: boolean;
  showDeviations: boolean;
  includeDeviationsInOutput: boolean;
  nodeSelection: "current" | "ever";
  edgeSelection: "last" | "ever";
};

export type MachineryWidgetSettings = MachineryAnalysisSettings & {
  analysisPanel: "paths" | "duration" | "hidden";
};

export function isMachineryWidgetSettings(
  value: unknown,
): value is MachineryWidgetSettings {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<MachineryWidgetSettings>;
  if (!Array.isArray(candidate.metricViews) || !candidate.metricViews.length) return false;
  if (!candidate.metricViews.every(isMachineryMetricView)) return false;
  if (new Set(candidate.metricViews.map((view) => view.id)).size !== candidate.metricViews.length) {
    return false;
  }
  return (
    typeof candidate.activeMetricViewId === "string"
    && candidate.metricViews.some((view) => view.id === candidate.activeMetricViewId)
    && typeof candidate.conformanceFiltering === "boolean"
    && typeof candidate.showTransitionNodes === "boolean"
    && typeof candidate.showSubprocesses === "boolean"
    && typeof candidate.showDeviations === "boolean"
    && typeof candidate.includeDeviationsInOutput === "boolean"
    && (candidate.nodeSelection === "current" || candidate.nodeSelection === "ever")
    && (candidate.edgeSelection === "last" || candidate.edgeSelection === "ever")
    && (candidate.analysisPanel === "paths" || candidate.analysisPanel === "duration" || candidate.analysisPanel === "hidden")
  );
}

function isMachineryMetricView(value: unknown): value is MachineryMetricView {
  if (!value || typeof value !== "object") return false;
  const view = value as Partial<MachineryMetricView>;
  const raw = value as Record<string, unknown>;
  const formatValue = raw.format;
  const format = formatValue && typeof formatValue === "object"
    ? formatValue as Partial<NonNullable<MachineryMetricView["format"]>>
    : undefined;
  const validFormat = formatValue === undefined || Boolean(format) && (
    ["automatic", "number", "duration"].includes(format!.style as string)
    && [0, 1, 2].includes(format!.decimals as number)
    && (format!.compact === undefined || typeof format!.compact === "boolean")
  );
  return (
    typeof view.id === "string"
    && Boolean(view.id.trim())
    && typeof view.label === "string"
    && Boolean(view.label.trim())
    && ["historical-count", "current-count", "historical-duration", "current-duration"].includes(view.nodeMetric as string)
    && (view.edgeMetric === undefined || ["transition-count", "median-duration"].includes(view.edgeMetric))
    && (view.sankeyEdges === undefined || typeof view.sankeyEdges === "boolean")
    && validFormat
    && (view.conditionalColoring === undefined || (
      Array.isArray(view.conditionalColoring)
      && view.conditionalColoring.every(isMachineryMetricColorRule)
      && new Set(view.conditionalColoring.map((rule) => rule.id)).size === view.conditionalColoring.length
    ))
  );
}

function isMachineryMetricColorRule(value: unknown): value is MachineryMetricColorRule {
  if (!value || typeof value !== "object") return false;
  const rule = value as Partial<MachineryMetricColorRule>;
  return (
    typeof rule.id === "string"
    && Boolean(rule.id.trim())
    && ["gt", "gte", "lt", "lte", "eq"].includes(rule.operator as string)
    && Number.isFinite(rule.threshold)
    && ["blue", "green", "orange", "red", "violet"].includes(rule.color as string)
  );
}

export type MachineryLayoutSettings = {
  autoLayout: boolean;
  orientation: "left-to-right";
  focusedContainerId?: string;
};

export type MachineryProcessDefinition = {
  processId: string;
  name: string;
  description: string;
  revision: number;
  processObjects: MachineryProcessObject[];
  containers: MachineryProcessContainer[];
  states: MachineryState[];
  transitions: MachineryTransition[];
  logBindings: MachineryProcessLogBinding[];
  mining: MachineryMiningSettings;
  analysis: MachineryAnalysisSettings;
  layout: MachineryLayoutSettings;
};

/** Governed process-log row before ordering and enrichment. */
export type MachineryChangelogEvent = {
  eventId: string;
  processObjectId: string;
  processId: string;
  rootProcessId: string;
  oldState?: string;
  state: string;
  timestamp: string;
  isDeleted?: boolean;
  latest?: boolean;
  transitionDurationMillis?: number;
  stateDurationMillis?: number;
  historyComplete?: boolean;
  historySegmentId?: string;
  path?: string[];
  actionTypeRid?: string;
  owningRid?: string;
};

/** Canonical event used by mining and monitoring after ordering and enrichment. */
export type MachineryProcessLogEvent = {
  eventId: string;
  processObjectId: string;
  processId: string;
  rootProcessId: string;
  oldState?: string;
  newState: string;
  timestamp: string;
  latest: boolean;
  /** Time spent in newState until the following transition. */
  stateDurationMillis?: number;
  /** Time spent moving from oldState into newState. */
  transitionDurationMillis?: number;
  historyComplete?: boolean;
  historySegmentId?: string;
  path: string[];
  actionTypeRid?: string;
  owningRid?: string;
};

export type MachineryDefinitionEnvelope = {
  kind: "machinery_process_definition";
  savedAt: string;
  definition: MachineryProcessDefinition;
};

export type MachineryRuntimeRootInput = {
  processObjectId: string;
  objectSetId: string;
};

export type MachineryRuntimePreflightRequest = {
  rootInputs: MachineryRuntimeRootInput[];
};

export type MachineryRuntimeLogBindingCount = {
  bindingId: string;
  logObjectTypeId: string;
  objectCount: number;
};

export type MachineryConformanceAvailability = {
  enabled: boolean;
  reason: "available" | "log_object_limit_exceeded";
  logObjectLimit: typeof MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT;
  logObjectCount: number;
  bindingCounts: MachineryRuntimeLogBindingCount[];
};

export type MachineryRuntimeRootInputSummary = MachineryRuntimeRootInput & {
  objectTypeId: string;
  objectCount: number;
  membershipVersion: string;
};

export type MachineryRuntimePreflightResponse = {
  ok: true;
  kind: "machinery_runtime_preflight";
  generatedAt: string;
  projectId: string;
  machineryResourceId: string;
  definitionRevision: number;
  rootInputs: MachineryRuntimeRootInputSummary[];
  conformance: MachineryConformanceAvailability;
};

export type MachineryRuntimeStateMetric = {
  processObjectId: string;
  state: string;
  historicalCount: number;
  currentCount: number;
  historicalDurationMillis: number | null;
  currentDurationMillis: number | null;
};

export type MachineryRuntimeTransitionMetric = {
  processObjectId: string;
  oldState: string;
  newState: string;
  count: number;
  medianDurationMillis: number | null;
};

/**
 * Runtime evidence for an Action transition.  Action RIDs are the stable
 * identity for transitions that can move state across process containers, so
 * they cannot be represented by an old/new state pair alone.
 */
export type MachineryRuntimeActionMetric = {
  processObjectId: string;
  actionTypeRid: string;
  count: number;
  medianDurationMillis: number | null;
};

export type MachineryRuntimeAnalysisRequest = MachineryRuntimePreflightRequest & {
  conformanceFiltering?: boolean;
};

/**
 * Server-side process-mining request. Mining intentionally has no root
 * ObjectSet input: the Machinery mining mode discovers a model from the
 * complete, governed Process/Process Log Object types connected to the
 * resource. Draft edits still use the browser projection until they are
 * saved, while a saved resource can be mined without materialising its log in
 * the browser.
 */
export type MachineryRuntimeMiningRequest = {
  mining?: MachineryMiningSettings;
};

export type MachineryRuntimeMiningState = {
  id: string;
  processObjectId: string;
  value: string;
  count: number;
  percentage: number;
  status: "defined" | "discovered";
};

export type MachineryRuntimeMiningTransition = {
  id: string;
  processObjectId: string;
  fromState: string;
  toState: string;
  count: number;
  percentage: number;
  status: "defined" | "discovered";
  actionTypeRid?: string;
};

export type MachineryRuntimeMiningResponse = {
  ok: true;
  kind: "machinery_runtime_mining";
  generatedAt: string;
  projectId: string;
  machineryResourceId: string;
  definitionRevision: number;
  mining: MachineryMiningSettings;
  states: MachineryRuntimeMiningState[];
  transitions: MachineryRuntimeMiningTransition[];
  unobservedStateIds: string[];
  unobservedTransitionIds: string[];
};

export type MachineryRuntimeAnalysisResponse = {
  ok: true;
  kind: "machinery_runtime_analysis";
  generatedAt: string;
  projectId: string;
  machineryResourceId: string;
  definitionRevision: number;
  rootInputs: MachineryRuntimeRootInputSummary[];
  conformance: MachineryConformanceAvailability;
  /** Median elapsed time for completed root processes in the governed input. */
  medianCycleMillis: number | null;
  stateMetrics: MachineryRuntimeStateMetric[];
  transitionMetrics: MachineryRuntimeTransitionMetric[];
  actionMetrics: MachineryRuntimeActionMetric[];
};

export type MachineryRuntimeExploreRequest = MachineryRuntimePreflightRequest & {
  focusedProcessObjectId: string;
  graphSelection?: Exclude<MachineryGraphSelection, null>;
  conformanceFiltering?: boolean;
  durationBucketCount?: number;
};

export type MachineryRuntimePathBucket = {
  id: string;
  states: string[];
  count: number;
  percentage: number;
};

export type MachineryRuntimeDurationBucket = {
  label: string;
  minMillis: number;
  maxExclusive?: number;
  count: number;
};

export type MachineryRuntimeExploreCapability = {
  available: boolean;
  reason?: "no_log_binding" | "missing_path" | "missing_is_latest" | "missing_duration";
};

export type MachineryRuntimeExploreResponse = {
  ok: true;
  kind: "machinery_runtime_explore";
  generatedAt: string;
  projectId: string;
  machineryResourceId: string;
  definitionRevision: number;
  focusedProcessObjectId: string;
  conformance: MachineryConformanceAvailability;
  processCount: number;
  capabilities: {
    paths: MachineryRuntimeExploreCapability;
    duration: MachineryRuntimeExploreCapability;
  };
  /** Exact output count for the active graph selection; omitted without one. */
  graphSelectionCount?: number;
  conformingCount?: number;
  deviatingCount?: number;
  unknownCount?: number;
  paths: MachineryRuntimePathBucket[];
  duration: MachineryRuntimeDurationBucket[];
};

/** A page from the single dynamic ObjectSet output owned by one process. */
export type MachineryRuntimeProcessOutputRequest = MachineryRuntimePreflightRequest & {
  processObjectId: string;
  conformanceFiltering?: boolean;
  includeDeviationsInOutput?: boolean;
  /** Workshop-level output semantics. Omitted only when the resource default is intended. */
  nodeSelection?: "current" | "ever";
  edgeSelection?: "last" | "ever";
  graphSelection?: Exclude<MachineryGraphSelection, null>;
  focusedProcessObjectId?: string;
  selectedPaths?: string[][];
  selectedDurationRanges?: Array<{
    minInclusive: number;
    maxExclusive?: number;
  }>;
  limit?: number;
  cursor?: string;
};

export type MachineryRuntimeProcessOutputResponse = PageEnvelope<import("./objects.js").PlatformObjectRecord, string> & {
  ok: true;
  kind: "machinery_runtime_process_output";
  generatedAt: string;
  projectId: string;
  machineryResourceId: string;
  definitionRevision: number;
  processObjectId: string;
  outputPortId: string;
  objectTypeId: string;
  query: Omit<MachineryRuntimeProcessOutputRequest, "limit" | "cursor">;
  total: number;
  totalMode: "exact";
  cursor?: string;
};

export function isMachineryDefinitionEnvelope(
  value: unknown,
): value is MachineryDefinitionEnvelope {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<MachineryDefinitionEnvelope>;
  return (
    candidate.kind === "machinery_process_definition" &&
    isMachineryProcessDefinition(candidate.definition)
  );
}

export function isMachineryProcessDefinition(
  value: unknown,
): value is MachineryProcessDefinition {
  if (!isRecord(value)) return false;
  const definition = value as Partial<MachineryProcessDefinition>;
  return (
    isNonEmptyString(definition.processId)
    && isNonEmptyString(definition.name)
    && typeof definition.description === "string"
    && isNonNegativeInteger(definition.revision)
    && Array.isArray(definition.processObjects)
    && definition.processObjects.length > 0
    && definition.processObjects.every(isMachineryProcessObject)
    && Array.isArray(definition.containers)
    && definition.containers.length > 0
    && definition.containers.every(isMachineryProcessContainer)
    && Array.isArray(definition.states)
    && definition.states.every(isMachineryState)
    && Array.isArray(definition.transitions)
    && definition.transitions.every(isMachineryTransition)
    && Array.isArray(definition.logBindings)
    && definition.logBindings.every(isMachineryProcessLogBinding)
    && isMachineryMiningSettings(definition.mining)
    && isMachineryAnalysisSettings(definition.analysis)
    && isMachineryLayoutSettings(definition.layout)
  );
}

function isMachineryProcessObject(value: unknown): value is MachineryProcessObject {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.label)
    && isNonEmptyString(value.objectTypeId)
    && isNonEmptyString(value.statePropertyId)
    && (value.statePropertyEnumRid === undefined || isNonEmptyString(value.statePropertyEnumRid));
}

function isMachineryProcessContainer(value: unknown): value is MachineryProcessContainer {
  if (!isRecord(value)) return false;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.label) || !isNonEmptyString(value.processObjectId)) {
    return false;
  }
  const hasParent = value.parentContainerId !== undefined;
  if (!hasParent) return value.parentLink === undefined && value.implicitTransition === undefined;
  if (!isNonEmptyString(value.parentContainerId) || !isRecord(value.parentLink)) return false;
  if (!isNonEmptyString(value.parentLink.linkTypeId)
    || (value.parentLink.direction !== "outgoing" && value.parentLink.direction !== "incoming")) {
    return false;
  }
  return value.implicitTransition === undefined || (
    isRecord(value.implicitTransition)
    && isStringArray(value.implicitTransition.inputStateIds)
    && isStringArray(value.implicitTransition.outputStateIds)
  );
}

function isMachineryState(value: unknown): value is MachineryState {
  return isRecord(value)
    && isNonEmptyString(value.id)
    && isNonEmptyString(value.containerId)
    && isNonEmptyString(value.label)
    && isNonEmptyString(value.value)
    && isMachineryPosition(value.position)
    && (value.initial === undefined || typeof value.initial === "boolean")
    && (value.terminal === undefined || typeof value.terminal === "boolean");
}

function isMachineryTransition(value: unknown): value is MachineryTransition {
  if (!isRecord(value)) return false;
  const hasActionTypeRid = value.actionTypeRid !== undefined;
  const hasAutomation = value.automation !== undefined;
  // Actions and automations are distinct Machinery graph contracts. An
  // Action Type RID is the identity of a platform Action; an automation owns
  // its trigger instead. Reject mixed payloads at the shared boundary so an
  // invalid definition cannot be loaded by the API or the widget runtime.
  if (value.kind === "action" && hasAutomation) return false;
  if (value.kind === "automation" && (!hasAutomation || hasActionTypeRid)) return false;
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.containerId)
    && isNonEmptyString(value.label)
    && (value.kind === "action" || value.kind === "automation")
    && isStringArray(value.inputStateIds)
    && isStringArray(value.outputStateIds)
    && isMachineryPosition(value.position)
    && (!hasActionTypeRid || isNonEmptyString(value.actionTypeRid))
    && (value.implicitSubprocessContainerId === undefined || isNonEmptyString(value.implicitSubprocessContainerId))
    && (value.automation === undefined || (
      isRecord(value.automation)
      && ["object-change", "schedule", "webhook"].includes(String(value.automation.trigger))
      && (value.automation.effects === undefined
        || (Array.isArray(value.automation.effects)
          && value.automation.effects.every(isMachineryAutomationEffect)
          && new Set(value.automation.effects.map((effect) => effect.id)).size === value.automation.effects.length))
      && (value.automation.effectExecution === undefined
        || value.automation.effectExecution === "parallel"
        || value.automation.effectExecution === "sequential")
      && (value.automation.queueEvents === undefined || typeof value.automation.queueEvents === "boolean")
    ));
}

function isMachineryAutomationEffect(value: unknown): value is MachineryAutomationEffect {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !isNonEmptyString(value.kind)) return false;
  if (value.description !== undefined && typeof value.description !== "string") return false;
  if (value.kind === "action") {
    return isNonEmptyString(value.actionTypeRid);
  }
  if (value.kind === "logic") {
    return isNonEmptyString(value.logicId)
      && (value.version === undefined || isNonEmptyString(value.version));
  }
  if (value.kind === "function") {
    return isNonEmptyString(value.functionId)
      && (value.version === undefined || isNonEmptyString(value.version));
  }
  if (value.kind === "notification") {
    return isNonEmptyString(value.target)
      && (value.subject === undefined || typeof value.subject === "string")
      && (value.body === undefined || typeof value.body === "string");
  }
  return false;
}

function isMachineryProcessLogBinding(value: unknown): value is MachineryProcessLogBinding {
  if (!isRecord(value) || !isRecord(value.fields)) return false;
  const fields = value.fields;
  const requiredFields = ["logId", "processId", "oldState", "newState", "timestamp"] as const;
  const optionalFields = ["latest", "durationMillis", "stateDurationMillis", "historyComplete", "historySegmentId", "path", "actionTypeRid", "owningRid"] as const;
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.processObjectId)
    && isNonEmptyString(value.logObjectTypeId)
    && requiredFields.every((field) => isNonEmptyString(fields[field]))
    && optionalFields.every((field) => fields[field] === undefined || isNonEmptyString(fields[field]));
}

function isMachineryMiningSettings(value: unknown): value is MachineryMiningSettings {
  return isRecord(value)
    && ["process", "log", "both"].includes(String(value.source))
    && ["states", "transitions", "both"].includes(String(value.include))
    && value.thresholdMode === "cumulative"
    && typeof value.threshold === "number"
    && Number.isFinite(value.threshold)
    && value.threshold >= 0
    && value.threshold <= 100
    && isStringArray(value.excludedElementIds);
}

function isMachineryAnalysisSettings(value: unknown): value is MachineryAnalysisSettings {
  if (!isRecord(value) || !Array.isArray(value.metricViews) || !value.metricViews.length) return false;
  return value.metricViews.every(isMachineryMetricView)
    && new Set(value.metricViews.map((view) => view.id)).size === value.metricViews.length
    && isNonEmptyString(value.activeMetricViewId)
    && value.metricViews.some((view) => view.id === value.activeMetricViewId)
    && typeof value.conformanceFiltering === "boolean"
    && typeof value.showTransitionNodes === "boolean"
    && typeof value.showSubprocesses === "boolean"
    && typeof value.showDeviations === "boolean"
    && typeof value.includeDeviationsInOutput === "boolean"
    && (value.nodeSelection === "current" || value.nodeSelection === "ever")
    && (value.edgeSelection === "last" || value.edgeSelection === "ever");
}

function isMachineryLayoutSettings(value: unknown): value is MachineryLayoutSettings {
  return isRecord(value)
    && typeof value.autoLayout === "boolean"
    && value.orientation === "left-to-right"
    && (value.focusedContainerId === undefined || isNonEmptyString(value.focusedContainerId));
}

function isMachineryPosition(value: unknown): value is MachineryPosition {
  return isRecord(value)
    && typeof value.x === "number"
    && Number.isFinite(value.x)
    && typeof value.y === "number"
    && Number.isFinite(value.y);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString);
}
