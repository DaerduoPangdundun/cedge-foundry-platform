import {
  MACHINERY_DEFINITION_FILE_NAME,
  MACHINERY_BROWSER_INPUT_LIMIT,
  MACHINERY_RESOURCE_TYPE,
  isMachineryDefinitionEnvelope,
  machineryRootProcessIdentity,
  type MachineryChangelogEvent,
  type MachineryDefinitionEnvelope,
  type MachineryGraphSelection,
  type MachineryProcessDefinition,
  type MachineryProcessObservation,
  type MachineryRuntimeAnalysisResponse,
  type MachineryRuntimeMiningRequest,
  type MachineryRuntimeMiningResponse,
  type MachineryRuntimeExploreResponse,
  type MachineryRuntimePreflightResponse,
  type MachineryRuntimeProcessOutputResponse,
} from "#shared/machinery";
import type {
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileWriteResponse,
  PlatformProjectResourceResponse,
} from "#shared/projects";
import type {
  PlatformObjectFilterExpression,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformSavedObjectSetListResponse,
} from "#shared/objects";
import { apiFetch, apiGet, apiPost } from "../../../shared/api";
import { validateMachineryDefinition } from "../domain/MachineryProcessModel";

export function createMachineryResource(
  projectId: string,
  name: string,
  definition: MachineryProcessDefinition,
): Promise<PlatformProjectResourceResponse> {
  assertValidMachineryDefinition(definition);
  const envelope = machineryDefinitionEnvelope(definition);
  const files = [jsonFile(MACHINERY_DEFINITION_FILE_NAME, envelope)];
  return apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources`,
    {
      name,
      kind: "workspace",
      resourceType: MACHINERY_RESOURCE_TYPE,
      icon: "flows",
      status: "draft",
      section: "machinery",
      fileCount: files.length,
      fileNames: files.map((file) => file.fileName),
      files,
      metadata: {
        source: "machinery",
        contract: "machinery_process_definition",
      },
    },
  );
}

export type MachineryWorkspaceData = {
  definition: MachineryProcessDefinition;
  events: MachineryChangelogEvent[];
  processObservations: MachineryProcessObservation[];
  scopedProcessRecords: MachineryScopedProcessRecord[];
  dataClass: "licensed" | "public" | "synthetic" | "mixed" | "unknown";
};

export type MachineryScopedProcessRecord = {
  processObjectId: string;
  rootProcessId: string;
  record: PlatformObjectRecord;
};

export type MachineryWorkspaceLoadOptions = {
  signal?: AbortSignal;
  /**
   * Whether to materialise Process Log rows for the local draft projection.
   * Saved Machinery Mine/Analyze/Monitor views use governed server runtime
   * aggregations, so the application can skip this browser-sized read.
   * Defaults to true for the explicit workspace loader contract and tests.
   */
  loadLogData?: boolean;
  /** Workshop ObjectSet membership for each root process Object. Omit for full populations. */
  rootProcessObjectIdsByProcessObject?: Readonly<Record<string, readonly string[]>>;
};

export async function loadMachineryProjectResource(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal,
): Promise<PlatformProjectResourceResponse["resource"]> {
  const response = await apiGet<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
    { signal },
  );
  if (response.resource.resourceType !== MACHINERY_RESOURCE_TYPE) {
    throw new Error(`Resource ${resourceId} is not a Machinery process.`);
  }
  return response.resource;
}

/**
 * Root ObjectSets are runtime inputs to a standalone Machinery process, not
 * part of the saved graph definition. Keep the chooser backed by the
 * project-scoped Saved ObjectSet catalog so Analyze/Monitor never fabricate a
 * population from an ungoverned client-side list.
 */
export async function listMachinerySavedObjectSets(
  projectId: string,
  signal?: AbortSignal,
): Promise<PlatformSavedObjectSetListResponse["objectSets"]> {
  const response = await apiGet<PlatformSavedObjectSetListResponse>(
    `/api/object-sets/saved?projectId=${encodeURIComponent(projectId)}&limit=100`,
    { signal },
  );
  if (!response.ok || response.kind !== "saved_object_sets") {
    throw new Error("Saved ObjectSet catalog returned an invalid response.");
  }
  return response.objectSets;
}

export function preflightMachineryRuntime(
  projectId: string,
  resourceId: string,
  rootObjectSetIdsByProcessObject: Readonly<Record<string, string>>,
  signal?: AbortSignal,
): Promise<MachineryRuntimePreflightResponse> {
  const rootInputs = Object.entries(rootObjectSetIdsByProcessObject)
    .map(([processObjectId, objectSetId]) => ({
      processObjectId: processObjectId.trim(),
      objectSetId: objectSetId.trim(),
    }))
    .filter((input) => input.processObjectId && input.objectSetId)
    .sort((left, right) => left.processObjectId.localeCompare(right.processObjectId));
  return apiPost<MachineryRuntimePreflightResponse>(
    `/api/machinery/runtime/preflight?projectId=${encodeURIComponent(projectId)}&resourceId=${encodeURIComponent(resourceId)}&resourceType=${encodeURIComponent(MACHINERY_RESOURCE_TYPE)}`,
    { rootInputs },
    { signal },
  );
}

export function analyzeMachineryRuntime(
  projectId: string,
  resourceId: string,
  rootObjectSetIdsByProcessObject: Readonly<Record<string, string>>,
  options: { conformanceFiltering?: boolean; signal?: AbortSignal } = {},
): Promise<MachineryRuntimeAnalysisResponse> {
  const rootInputs = Object.entries(rootObjectSetIdsByProcessObject)
    .map(([processObjectId, objectSetId]) => ({
      processObjectId: processObjectId.trim(),
      objectSetId: objectSetId.trim(),
    }))
    .filter((input) => input.processObjectId && input.objectSetId)
    .sort((left, right) => left.processObjectId.localeCompare(right.processObjectId));
  return apiPost<MachineryRuntimeAnalysisResponse>(
    `/api/machinery/runtime/analyze?projectId=${encodeURIComponent(projectId)}&resourceId=${encodeURIComponent(resourceId)}&resourceType=${encodeURIComponent(MACHINERY_RESOURCE_TYPE)}`,
    {
      rootInputs,
      ...(options.conformanceFiltering !== undefined
        ? { conformanceFiltering: options.conformanceFiltering }
        : {}),
    },
    { signal: options.signal },
  );
}

export function mineMachineryRuntime(
  projectId: string,
  resourceId: string,
  options: MachineryRuntimeMiningRequest & { signal?: AbortSignal } = {},
): Promise<MachineryRuntimeMiningResponse> {
  return apiPost<MachineryRuntimeMiningResponse>(
    `/api/machinery/runtime/mine?projectId=${encodeURIComponent(projectId)}&resourceId=${encodeURIComponent(resourceId)}&resourceType=${encodeURIComponent(MACHINERY_RESOURCE_TYPE)}`,
    options.mining ? { mining: options.mining } : {},
    { signal: options.signal },
  );
}

export function exploreMachineryRuntime(
  projectId: string,
  resourceId: string,
  rootObjectSetIdsByProcessObject: Readonly<Record<string, string>>,
  focusedProcessObjectId: string,
  options: {
    graphSelection?: Exclude<MachineryGraphSelection, null>;
    conformanceFiltering?: boolean;
    durationBucketCount?: number;
    signal?: AbortSignal;
  } = {},
): Promise<MachineryRuntimeExploreResponse> {
  const rootInputs = Object.entries(rootObjectSetIdsByProcessObject)
    .map(([processObjectId, objectSetId]) => ({
      processObjectId: processObjectId.trim(),
      objectSetId: objectSetId.trim(),
    }))
    .filter((input) => input.processObjectId && input.objectSetId)
    .sort((left, right) => left.processObjectId.localeCompare(right.processObjectId));
  return apiPost<MachineryRuntimeExploreResponse>(
    `/api/machinery/runtime/explore?projectId=${encodeURIComponent(projectId)}&resourceId=${encodeURIComponent(resourceId)}&resourceType=${encodeURIComponent(MACHINERY_RESOURCE_TYPE)}`,
    {
      rootInputs,
      focusedProcessObjectId,
      ...(options.graphSelection ? { graphSelection: options.graphSelection } : {}),
      ...(options.conformanceFiltering !== undefined
        ? { conformanceFiltering: options.conformanceFiltering }
        : {}),
      ...(options.durationBucketCount !== undefined
        ? { durationBucketCount: options.durationBucketCount }
        : {}),
    },
    { signal: options.signal },
  );
}

export function queryMachineryRuntimeProcessOutput(
  projectId: string,
  resourceId: string,
  rootObjectSetIdsByProcessObject: Readonly<Record<string, string>>,
  processObjectId: string,
  options: {
    conformanceFiltering?: boolean;
    includeDeviationsInOutput?: boolean;
    nodeSelection?: "current" | "ever";
    edgeSelection?: "last" | "ever";
    graphSelection?: Exclude<MachineryGraphSelection, null>;
    focusedProcessObjectId?: string;
    selectedPaths?: string[][];
    selectedDurationRanges?: Array<{ minInclusive: number; maxExclusive?: number }>;
    limit?: number;
    cursor?: string;
    signal?: AbortSignal;
  } = {},
): Promise<MachineryRuntimeProcessOutputResponse> {
  const rootInputs = Object.entries(rootObjectSetIdsByProcessObject)
    .map(([rootProcessObjectId, objectSetId]) => ({
      processObjectId: rootProcessObjectId.trim(),
      objectSetId: objectSetId.trim(),
    }))
    .filter((input) => input.processObjectId && input.objectSetId)
    .sort((left, right) => left.processObjectId.localeCompare(right.processObjectId));
  return apiPost<MachineryRuntimeProcessOutputResponse>(
    `/api/machinery/runtime/output?projectId=${encodeURIComponent(projectId)}&resourceId=${encodeURIComponent(resourceId)}&resourceType=${encodeURIComponent(MACHINERY_RESOURCE_TYPE)}`,
    {
      rootInputs,
      processObjectId,
      ...(options.conformanceFiltering !== undefined
        ? { conformanceFiltering: options.conformanceFiltering }
        : {}),
      ...(options.includeDeviationsInOutput !== undefined
        ? { includeDeviationsInOutput: options.includeDeviationsInOutput }
        : {}),
      ...(options.nodeSelection ? { nodeSelection: options.nodeSelection } : {}),
      ...(options.edgeSelection ? { edgeSelection: options.edgeSelection } : {}),
      ...(options.graphSelection ? { graphSelection: options.graphSelection } : {}),
      ...(options.focusedProcessObjectId ? { focusedProcessObjectId: options.focusedProcessObjectId } : {}),
      ...(options.selectedPaths?.length ? { selectedPaths: options.selectedPaths } : {}),
      ...(options.selectedDurationRanges?.length
        ? { selectedDurationRanges: options.selectedDurationRanges }
        : {}),
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
      ...(options.cursor ? { cursor: options.cursor } : {}),
    },
    { signal: options.signal },
  );
}

export async function loadMachineryWorkspace(
  projectId: string,
  resourceId: string,
  options: MachineryWorkspaceLoadOptions = {},
): Promise<MachineryWorkspaceData | null> {
  const { signal, loadLogData = true } = options;
  const definition = await loadMachineryDefinition(projectId, resourceId, signal);
  if (!definition) return null;
  const requiresProcessScope = definition.mining.source !== "log"
    || definition.containers.some((container) => Boolean(container.parentContainerId))
    || options.rootProcessObjectIdsByProcessObject !== undefined;
  const processScope = requiresProcessScope
    ? await loadMachineryProcessScope(
        projectId,
        definition,
        options.rootProcessObjectIdsByProcessObject,
        signal,
      )
    : null;
  const boundProcess = definition.mining.source === "log"
    ? emptyBoundProcessInput(processScope?.dataClass)
    : boundProcessInput(definition, processScope!);
  const boundLog = loadLogData && definition.mining.source !== "process" && definition.logBindings.length
    ? await loadMachineryBoundLog(projectId, definition, processScope, signal)
    : emptyBoundInput();
  if (definition.mining.source !== "process" && !definition.logBindings.length)
    throw new Error("Machinery log mining requires at least one process-log binding.");
  return {
    definition,
    events: boundLog.events,
    processObservations: boundProcess.observations,
    scopedProcessRecords: processScope
      ? scopedProcessRecords(processScope)
      : [],
    dataClass: mergeDataClasses(boundLog.dataClass, boundProcess.dataClass),
  };
}

export async function loadMachineryDefinition(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal,
): Promise<MachineryProcessDefinition | null> {
  const result = await apiGet<PlatformProjectResourceFileListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files?limit=200`,
    { signal },
  );
  const definitionFile = latestFile(result.items, MACHINERY_DEFINITION_FILE_NAME);
  if (!definitionFile) return null;
  const definitionValue = await loadJsonFile(
    projectId,
    resourceId,
    definitionFile.fileId,
    signal,
  );
  if (!isMachineryDefinitionEnvelope(definitionValue)) {
    throw new Error("The Machinery resource contains an unsupported definition.");
  }
  assertValidMachineryDefinition(definitionValue.definition);
  return definitionValue.definition;
}

export function saveMachineryDefinition(
  projectId: string,
  resourceId: string,
  definition: MachineryProcessDefinition,
): Promise<PlatformProjectResourceFileWriteResponse> {
  assertValidMachineryDefinition(definition);
  const envelope = machineryDefinitionEnvelope(definition);
  return apiPost<PlatformProjectResourceFileWriteResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files`,
    {
      files: [
        {
          fileName: MACHINERY_DEFINITION_FILE_NAME,
          mimeType: "application/json",
          contentBase64: encodeUtf8Base64(JSON.stringify(envelope, null, 2)),
        },
      ],
    },
  );
}

export function saveMachineryWorkspace(
  projectId: string,
  resourceId: string,
  definition: MachineryProcessDefinition,
  rootObjectSetIds?: Readonly<Record<string, string>>,
): Promise<PlatformProjectResourceFileWriteResponse> {
  assertValidMachineryDefinition(definition);
  const files = [
    jsonFile(
      MACHINERY_DEFINITION_FILE_NAME,
      machineryDefinitionEnvelope(definition),
    ),
  ];
  if (rootObjectSetIds !== undefined) {
    files.push(jsonFile("machinery-runtime-inputs.json", {
      kind: "machinery_runtime_inputs", rootObjectSetIds,
    }));
  }
  return apiPost<PlatformProjectResourceFileWriteResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files`,
    { files },
  );
}

export async function loadMachineryRuntimeInputs(
  projectId: string, resourceId: string, signal?: AbortSignal,
): Promise<Record<string, string>> {
  const result = await apiGet<PlatformProjectResourceFileListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files?limit=200`,
    { signal },
  );
  const file = latestFile(result.items, "machinery-runtime-inputs.json");
  if (!file) return {};
  const value = await loadJsonFile(projectId, resourceId, file.fileId, signal) as {
    kind?: string; rootObjectSetIds?: Record<string, unknown>;
  } | null;
  if (value?.kind !== "machinery_runtime_inputs" || !value.rootObjectSetIds
    || Array.isArray(value.rootObjectSetIds) || typeof value.rootObjectSetIds !== "object"
    || Object.entries(value.rootObjectSetIds).some(([key, id]) => !key.trim() || typeof id !== "string" || !id.trim())) {
    throw new Error("The Machinery resource contains invalid runtime inputs.");
  }
  return value.rootObjectSetIds as Record<string, string>;
}

export function machineryChangelogFromObjectRecords(
  definition: MachineryProcessDefinition,
  records: readonly PlatformObjectRecord[],
  rootProcessIdByProcess = new Map<string, string>(),
): MachineryChangelogEvent[] {
  const bindings = new Map(
    definition.logBindings.map((binding) => [binding.logObjectTypeId, binding]),
  );
  return records
    .map((record) => {
      const binding = bindings.get(record.objectTypeId);
      if (!binding)
        throw new Error(
          `No Machinery process-log binding exists for Object type ${record.objectTypeId}.`,
        );
      const fields = binding.fields;
      const eventId = propertyText(record, fields.logId) || record.objectId;
      const processId = propertyText(record, fields.processId);
      const oldState = propertyText(record, fields.oldState);
      const state = propertyText(record, fields.newState);
      const timestamp = propertyText(record, fields.timestamp);
      const historySegmentId = fields.historySegmentId ? propertyText(record, fields.historySegmentId) : undefined;
      if (
        !eventId ||
        !processId ||
        !state ||
        !timestamp ||
        !Number.isFinite(Date.parse(timestamp)) || (fields.historySegmentId && !historySegmentId?.trim())
      ) {
        throw new Error(
          `Machinery process-log object ${record.objectId} does not satisfy its published log binding.`,
        );
      }
      const rootProcessId = machineryRootProcessId(
        definition,
        binding.processObjectId,
        processId,
        rootProcessIdByProcess,
      );
      const latest = fields.latest
        ? propertyOptionalBoolean(record, fields.latest)
        : undefined;
      const transitionDurationMillis = fields.durationMillis
        ? propertyOptionalNonNegativeNumber(record, fields.durationMillis)
        : undefined;
      const path = fields.path
        ? propertyOptionalStringArray(record, fields.path)
        : undefined;
      return {
        eventId,
        processObjectId: binding.processObjectId,
        processId,
        rootProcessId,
        ...(oldState ? { oldState } : {}),
        state,
        timestamp,
        ...(latest !== undefined
          ? { latest }
          : {}),
        ...(transitionDurationMillis !== undefined
          ? { transitionDurationMillis }
          : {}),
        ...(fields.stateDurationMillis ? { stateDurationMillis: propertyOptionalNonNegativeNumber(record, fields.stateDurationMillis) } : {}),
        ...(fields.historyComplete ? { historyComplete: propertyOptionalBoolean(record, fields.historyComplete) === true } : {}),
        ...(fields.historySegmentId ? { historySegmentId } : {}),
        ...(path !== undefined
          ? { path }
          : {}),
        ...(fields.actionTypeRid && propertyText(record, fields.actionTypeRid)
          ? { actionTypeRid: propertyText(record, fields.actionTypeRid) }
          : {}),
        ...(fields.owningRid && propertyText(record, fields.owningRid)
          ? { owningRid: propertyText(record, fields.owningRid) }
          : {}),
      };
    })
    .sort(
      (left, right) =>
        Date.parse(left.timestamp) - Date.parse(right.timestamp) ||
        left.eventId.localeCompare(right.eventId),
    );
}

export function machineryProcessObservationsFromObjectRecords(
  definition: MachineryProcessDefinition,
  records: readonly PlatformObjectRecord[],
  rootProcessIdByProcess = new Map<string, string>(),
): MachineryProcessObservation[] {
  const processObjectsByType = new Map<string, typeof definition.processObjects>();
  for (const processObject of definition.processObjects) {
    processObjectsByType.set(processObject.objectTypeId, [
      ...(processObjectsByType.get(processObject.objectTypeId) ?? []),
      processObject,
    ]);
  }
  return records.flatMap((record) =>
    (processObjectsByType.get(record.objectTypeId) ?? []).flatMap((processObject, _index, matches) => {
      if (matches.length !== 1) {
        throw new Error(
          `Object type ${record.objectTypeId} is bound to multiple Machinery processes; scoped process membership is required.`,
        );
      }
      const state = propertyText(record, processObject.statePropertyId);
      return state
        ? [{
            processObjectId: processObject.id,
            processId: record.objectId,
            rootProcessId: machineryRootProcessId(
              definition,
              processObject.id,
              record.objectId,
              rootProcessIdByProcess,
            ),
            state,
          }]
        : [];
    }),
  );
}

async function loadMachineryBoundLog(
  projectId: string,
  definition: MachineryProcessDefinition,
  processScope: MachineryProcessScope | null,
  signal?: AbortSignal,
): Promise<{
  events: MachineryChangelogEvent[];
  dataClass: MachineryWorkspaceData["dataClass"];
}> {
  if (!definition.logBindings.length)
    throw new Error(
      "Machinery log mining requires at least one process-log binding.",
    );
  const records: PlatformObjectRecord[] = [];
  for (const binding of definition.logBindings) {
    const scopedProcessIds = processScope?.objectIdsByProcessObject.get(binding.processObjectId);
    if (scopedProcessIds && !scopedProcessIds.length) continue;
    const filters = scopedProcessIds
      ? chunks(scopedProcessIds, 1_000).map((processIds): PlatformObjectFilterExpression => ({
          kind: "property",
          propertyId: binding.fields.processId,
          operator: "in",
          value: processIds,
        }))
      : [undefined];
    for (const filterExpression of filters) {
      records.push(...await loadMachineryObjectRecords(
        projectId,
        binding.logObjectTypeId,
        filterExpression,
        signal,
      ));
      if (records.length > MACHINERY_BROWSER_INPUT_LIMIT)
        throw new Error(
          "Machinery process-log input exceeds the interactive 100,000-event limit.",
        );
    }
  }
  const dataClasses = new Set(
    records
      .map((record) => propertyText(record, "dataClass"))
      .filter(isKnownDataClass),
  );
  return {
    events: machineryChangelogFromObjectRecords(
      definition,
      deduplicateObjectRecords(records),
      processScope?.rootProcessIdByProcess,
    ),
    dataClass:
      dataClasses.size === 1
        ? [...dataClasses][0]!
        : dataClasses.size > 1
          ? "mixed"
          : "unknown",
  };
}

type MachineryProcessScope = {
  records: PlatformObjectRecord[];
  recordsByProcessObject: Map<string, PlatformObjectRecord[]>;
  objectIdsByProcessObject: Map<string, string[]>;
  rootProcessIdByProcess: Map<string, string>;
  dataClass: MachineryWorkspaceData["dataClass"];
};

function scopedProcessRecords(
  scope: MachineryProcessScope,
): MachineryScopedProcessRecord[] {
  return [...scope.recordsByProcessObject].flatMap(
    ([processObjectId, records]) => records.map((record) => ({
      processObjectId,
      rootProcessId: requiredRootProcessId(
        scope.rootProcessIdByProcess,
        processObjectId,
        record.objectId,
      ),
      record,
    })),
  );
}

async function loadMachineryProcessScope(
  projectId: string,
  definition: MachineryProcessDefinition,
  rootProcessObjectIdsByProcessObject: Readonly<Record<string, readonly string[]>> | undefined,
  signal?: AbortSignal,
): Promise<MachineryProcessScope> {
  const rootContainers = definition.containers.filter(
    (container) => !container.parentContainerId,
  );
  if (!rootContainers.length)
    throw new Error("Machinery requires at least one root process container.");
  const processObjects = new Map(
    definition.processObjects.map((processObject) => [processObject.id, processObject]),
  );
  if (rootProcessObjectIdsByProcessObject) {
    const expectedRootProcessObjects = new Set(rootContainers.map(
      (container) => container.processObjectId,
    ));
    const configuredRootProcessObjects = Object.keys(rootProcessObjectIdsByProcessObject);
    const missing = [...expectedRootProcessObjects].filter(
      (processObjectId) => !Object.hasOwn(rootProcessObjectIdsByProcessObject, processObjectId),
    );
    const unknown = configuredRootProcessObjects.filter(
      (processObjectId) => !expectedRootProcessObjects.has(processObjectId),
    );
    if (missing.length || unknown.length) {
      throw new Error(
        `Machinery root ObjectSet inputs do not match the graph (missing: ${missing.join(", ") || "none"}; unknown: ${unknown.join(", ") || "none"}).`,
      );
    }
  }
  const rootEntries = await Promise.all(rootContainers.map(async (rootContainer) => {
    const rootProcessObject = processObjects.get(rootContainer.processObjectId);
    if (!rootProcessObject)
      throw new Error(`Machinery root process '${rootContainer.label}' has no governed process-object binding.`);
    const configuredIds = rootProcessObjectIdsByProcessObject?.[rootProcessObject.id];
    const normalizedRootIds = configuredIds === undefined ? undefined : uniqueStrings(configuredIds);
    const records = normalizedRootIds === undefined
      ? await loadMachineryObjectRecords(
          projectId,
          rootProcessObject.objectTypeId,
          undefined,
          signal,
        )
      : (await Promise.all(chunks(normalizedRootIds, 10_000).map((objectIds) =>
          loadMachineryObjectRecords(
            projectId,
            rootProcessObject.objectTypeId,
            { kind: "object_ids", objectIds },
            signal,
          ),
        ))).flat();
    return { rootContainer, rootProcessObject, records: deduplicateObjectRecords(records) };
  }));
  const recordsByContainer = new Map<string, PlatformObjectRecord[]>(
    rootEntries.map(({ rootContainer, records }) => [rootContainer.id, records]),
  );
  const objectIdsByProcessObject = new Map<string, string[]>(
    rootEntries.map(({ rootProcessObject, records }) => [
      rootProcessObject.id,
      uniqueStrings(records.map((record) => record.objectId)),
    ]),
  );
  const rootProcessIdByProcess = new Map<string, string>();
  for (const { rootProcessObject, records } of rootEntries) {
    for (const record of records) {
      rootProcessIdByProcess.set(
        processInstanceKey(rootProcessObject.id, record.objectId),
        machineryRootProcessIdentity(rootProcessObject.id, record.objectId),
      );
    }
  }

  const pending = definition.containers.filter((container) => container.parentContainerId);
  while (pending.length) {
    const nextIndex = pending.findIndex((container) =>
      Boolean(container.parentContainerId && recordsByContainer.has(container.parentContainerId)),
    );
    if (nextIndex < 0)
      throw new Error("Machinery subprocess containers contain an unresolved parent chain.");
    const [container] = pending.splice(nextIndex, 1);
    if (!container?.parentContainerId || !container.parentLink)
      throw new Error("Machinery subprocess requires a governed parent Object link.");
    const parentContainer = definition.containers.find(
      (candidate) => candidate.id === container.parentContainerId,
    );
    const processObject = processObjects.get(container.processObjectId);
    const parentProcessObject = parentContainer
      ? processObjects.get(parentContainer.processObjectId)
      : undefined;
    if (!parentContainer || !processObject || !parentProcessObject)
      throw new Error(`Machinery subprocess '${container.label}' has incomplete Object bindings.`);
    const parentRecords = recordsByContainer.get(parentContainer.id) ?? [];
    const parentIds = uniqueStrings(parentRecords.map((record) => record.objectId));
    const childPages = parentIds.length
      ? await Promise.all(chunks(parentIds, 1_000).map((objectIds) =>
          loadMachineryObjectRecords(
            projectId,
            processObject.objectTypeId,
            {
              kind: "linked_object",
              linkTypeId: container.parentLink.linkTypeId,
              direction: oppositeDirection(container.parentLink.direction),
              linkedObjectTypeId: parentProcessObject.objectTypeId,
              objectIds,
            },
            signal,
          ),
        ))
      : [];
    const childRecords = deduplicateObjectRecords(childPages.flat());
    const rootByParentId = new Map(
      parentRecords.map((record) => [
        record.objectId,
        requiredRootProcessId(
          rootProcessIdByProcess,
          parentProcessObject.id,
          record.objectId,
        ),
      ]),
    );
    const parentsByChildId = linkedParentsByChildId(
      container.parentLink.linkTypeId,
      container.parentLink.direction,
      parentRecords,
      childRecords,
    );
    for (const childRecord of childRecords) {
      const roots = uniqueStrings(
        (parentsByChildId.get(childRecord.objectId) ?? []).flatMap((parentId) => {
          const rootProcessId = rootByParentId.get(parentId);
          return rootProcessId ? [rootProcessId] : [];
        }),
      );
      if (roots.length !== 1) {
        throw new Error(
          `Machinery subprocess object ${processObject.objectTypeId}:${childRecord.objectId} must resolve to exactly one root process.`,
        );
      }
      rootProcessIdByProcess.set(
        processInstanceKey(processObject.id, childRecord.objectId),
        roots[0]!,
      );
    }
    recordsByContainer.set(container.id, childRecords);
    objectIdsByProcessObject.set(
      processObject.id,
      uniqueStrings(childRecords.map((record) => record.objectId)),
    );
  }

  const records = deduplicateObjectRecords([...recordsByContainer.values()].flat());
  const recordsByProcessObject = new Map<string, PlatformObjectRecord[]>();
  for (const container of definition.containers) {
    recordsByProcessObject.set(
      container.processObjectId,
      recordsByContainer.get(container.id) ?? [],
    );
  }
  if (records.length > MACHINERY_BROWSER_INPUT_LIMIT)
    throw new Error("Machinery process-object input exceeds the interactive 100,000-object limit.");
  return {
    records,
    recordsByProcessObject,
    objectIdsByProcessObject,
    rootProcessIdByProcess,
    dataClass: dataClassFromRecords(records),
  };
}

function boundProcessInput(
  definition: MachineryProcessDefinition,
  scope: MachineryProcessScope,
): {
  observations: MachineryProcessObservation[];
  dataClass: MachineryWorkspaceData["dataClass"];
} {
  return {
    observations: [...scope.recordsByProcessObject].flatMap(
      ([processObjectId, records]) => {
        const processObject = definition.processObjects.find(
          (candidate) => candidate.id === processObjectId,
        );
        if (!processObject) return [];
        return records.flatMap((record) => {
          const state = propertyText(record, processObject.statePropertyId);
          return state
            ? [{
                processObjectId,
                processId: record.objectId,
                rootProcessId: requiredRootProcessId(
                  scope.rootProcessIdByProcess,
                  processObjectId,
                  record.objectId,
                ),
                state,
              }]
            : [];
        });
      },
    ),
    dataClass: scope.dataClass,
  };
}

async function loadMachineryObjectRecords(
  projectId: string,
  objectTypeId: string,
  filterExpression: PlatformObjectFilterExpression | undefined,
  signal?: AbortSignal,
): Promise<PlatformObjectRecord[]> {
  const records: PlatformObjectRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor = "";
  do {
    const page = await apiPost<PlatformObjectQueryResponse>(
      `/api/objects/query-page?projectId=${encodeURIComponent(projectId)}`,
      {
        projectId,
        objectTypeId,
        limit: 2_000,
        ...(cursor ? { cursor } : {}),
        ...(filterExpression ? { filterExpression } : {}),
      },
      { signal },
    );
    if (page.objectTypeId && page.objectTypeId !== objectTypeId)
      throw new Error(`Machinery Object query changed Object type from ${objectTypeId} to ${page.objectTypeId}.`);
    records.push(...page.items);
    if (records.length > MACHINERY_BROWSER_INPUT_LIMIT)
      throw new Error("Machinery Object query exceeds the interactive 100,000-object limit.");
    cursor = page.page.nextCursor ?? "";
    if (cursor && seenCursors.has(cursor))
      throw new Error("Machinery Object query cursor did not advance.");
    if (cursor) seenCursors.add(cursor);
    if (page.page.nextCursor !== null && !cursor)
      throw new Error("Machinery Object query was truncated without a continuation cursor.");
  } while (cursor);
  return records;
}

function linkedParentsByChildId(
  linkTypeId: string,
  parentDirection: "outgoing" | "incoming",
  parentRecords: readonly PlatformObjectRecord[],
  childRecords: readonly PlatformObjectRecord[],
): Map<string, string[]> {
  const parentsByChild = new Map<string, string[]>();
  if (parentDirection === "outgoing") {
    for (const parent of parentRecords) {
      for (const childId of parent.links?.[linkTypeId] ?? []) {
        parentsByChild.set(childId, [
          ...(parentsByChild.get(childId) ?? []),
          parent.objectId,
        ]);
      }
    }
  } else {
    for (const child of childRecords) {
      parentsByChild.set(
        child.objectId,
        uniqueStrings(child.links?.[linkTypeId] ?? []),
      );
    }
  }
  return parentsByChild;
}

function emptyBoundInput(): {
  events: MachineryChangelogEvent[];
  dataClass: MachineryWorkspaceData["dataClass"];
} {
  return { events: [], dataClass: "unknown" };
}

function emptyBoundProcessInput(
  dataClass: MachineryWorkspaceData["dataClass"] = "unknown",
): {
  observations: MachineryProcessObservation[];
  dataClass: MachineryWorkspaceData["dataClass"];
} {
  return { observations: [], dataClass };
}

function dataClassFromRecords(
  records: readonly PlatformObjectRecord[],
): MachineryWorkspaceData["dataClass"] {
  const values = new Set(
    records.map((record) => propertyText(record, "dataClass")).filter(isKnownDataClass),
  );
  return values.size === 1 ? [...values][0]! : values.size > 1 ? "mixed" : "unknown";
}

function mergeDataClasses(
  left: MachineryWorkspaceData["dataClass"],
  right: MachineryWorkspaceData["dataClass"],
): MachineryWorkspaceData["dataClass"] {
  const known = new Set([left, right].filter((value) => value !== "unknown"));
  return known.size === 1 ? [...known][0]! : known.size > 1 ? "mixed" : "unknown";
}

function machineryRootProcessId(
  definition: MachineryProcessDefinition,
  processObjectId: string,
  processId: string,
  rootProcessIdByProcess: ReadonlyMap<string, string>,
): string {
  const resolved = rootProcessIdByProcess.get(
    processInstanceKey(processObjectId, processId),
  );
  if (resolved) return resolved;
  const container = definition.containers.find(
    (candidate) => candidate.processObjectId === processObjectId,
  );
  if (container && !container.parentContainerId) {
    return machineryRootProcessIdentity(processObjectId, processId);
  }
  throw new Error(
    `Machinery subprocess ${processObjectId}:${processId} is outside the governed root ObjectSet.`,
  );
}

function requiredRootProcessId(
  rootProcessIdByProcess: ReadonlyMap<string, string>,
  processObjectId: string,
  processId: string,
): string {
  const rootProcessId = rootProcessIdByProcess.get(
    processInstanceKey(processObjectId, processId),
  );
  if (!rootProcessId)
    throw new Error(`Machinery process ${processObjectId}:${processId} has no root-process membership.`);
  return rootProcessId;
}

function processInstanceKey(processObjectId: string, processId: string): string {
  return `${processObjectId}\u0000${processId}`;
}

function oppositeDirection(
  direction: "outgoing" | "incoming",
): "outgoing" | "incoming" {
  return direction === "outgoing" ? "incoming" : "outgoing";
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    output.push(values.slice(index, index + size));
  }
  return output;
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function deduplicateObjectRecords(
  records: readonly PlatformObjectRecord[],
): PlatformObjectRecord[] {
  return [...new Map(records.map((record) => [
    `${record.objectTypeId}\u0000${record.objectId}`,
    record,
  ])).values()];
}

function propertyText(
  record: PlatformObjectRecord,
  propertyId: string,
): string {
  const value = record.properties[propertyId];
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
    ? String(value).trim()
    : "";
}

function propertyOptionalBoolean(
  record: PlatformObjectRecord,
  propertyId: string,
): boolean | undefined {
  const value = record.properties[propertyId];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") {
    throw new Error(`Machinery property ${propertyId} on ${record.objectTypeId}:${record.objectId} must be boolean.`);
  }
  return value;
}

function propertyOptionalNonNegativeNumber(
  record: PlatformObjectRecord,
  propertyId: string,
): number | undefined {
  const value = record.properties[propertyId];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Machinery property ${propertyId} on ${record.objectTypeId}:${record.objectId} must be a non-negative number.`);
  }
  return value;
}

function propertyOptionalStringArray(
  record: PlatformObjectRecord,
  propertyId: string,
): string[] | undefined {
  const value = record.properties[propertyId];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error(`Machinery path ${propertyId} on ${record.objectTypeId}:${record.objectId} must be serialized JSON.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`Machinery path ${propertyId} on ${record.objectTypeId}:${record.objectId} is not valid JSON.`);
  }
  if (!Array.isArray(parsed) || !parsed.length || !parsed.every(
    (entry) => typeof entry === "string" && Boolean(entry.trim()),
  )) {
    throw new Error(`Machinery path ${propertyId} on ${record.objectTypeId}:${record.objectId} must be a non-empty string array.`);
  }
  return parsed.map((entry) => entry.trim());
}

function isKnownDataClass(
  value: string,
): value is Exclude<MachineryWorkspaceData["dataClass"], "unknown" | "mixed"> {
  return value === "licensed" || value === "public" || value === "synthetic";
}

function machineryDefinitionEnvelope(
  definition: MachineryProcessDefinition,
): MachineryDefinitionEnvelope {
  return {
    kind: "machinery_process_definition",
    savedAt: new Date().toISOString(),
    definition,
  };
}

function assertValidMachineryDefinition(
  definition: MachineryProcessDefinition,
): void {
  const issues = validateMachineryDefinition(definition);
  if (!issues.length) return;
  throw new Error(`Machinery definition is invalid: ${issues.map(
    (issue) => issue.message,
  ).join("; ")}`);
}

function jsonFile(fileName: string, value: unknown) {
  return {
    fileName,
    mimeType: "application/json",
    contentBase64: encodeUtf8Base64(JSON.stringify(value, null, 2)),
  };
}

function latestFile(
  files: PlatformProjectResourceFileListResponse["items"],
  fileName: string,
) {
  return files
    .filter((candidate) => candidate.fileName === fileName)
    .sort(
      (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
    )[0];
}

async function loadJsonFile(
  projectId: string,
  resourceId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files/${encodeURIComponent(fileId)}`,
    { signal },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function encodeUtf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}
