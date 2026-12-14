import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionConnectorWriteBackResult,
  DataConnectionSchemaField,
  DataConnectionSync,
  DataConnectionSyncArtifact,
  DataConnectionSyncArtifactStreamRow,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type {
  DataConnectionConnectorRunSyncStreamArtifact,
  DataConnectionConnectorRunSyncStreamResult
} from "../../connector_runtime.js";
import {
  authConfigured,
  CODEBEAMER_CONNECTOR_ID,
  CODEBEAMER_FIELDS,
  CODEBEAMER_SOURCE_ID,
  CODEBEAMER_SYNC_ID,
  CODEBEAMER_TRACE_SYNC_ID,
  TRACEABILITY_SAMPLE_FIELDS,
  uniqueStrings
} from "./service_core.js";
import type {
  CodebeamerConnectorServiceConfig,
  CodebeamerPreviewItem,
  CodebeamerRestClient,
  CodebeamerTrackerTarget,
  JsonRecord
} from "./service_core.js";

export function testConnectionResponse(
  request: DataConnectionConnectorTestConnectionRequest,
  status: "ready" | "blocked",
  summary: string,
  diagnostics: DataConnectionConnectorDiagnostic[]
): DataConnectionConnectorTestConnectionResponse {
  return {
    ok: status === "ready",
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status,
    summary,
    diagnostics
  };
}

export function connectionSummary(config: CodebeamerConnectorServiceConfig, user: JsonRecord): string {
  if (user.connectionProbe === "projects") {
    return `Connected to ${config.baseUrl}; project discovery probe succeeded.`;
  }
  const display = stringValue(user.name) ?? stringValue(user.username) ?? stringValue(user.email) ?? "authenticated user";
  return `Connected to ${config.baseUrl}; authenticated as ${display}.`;
}

export function discoveryLimit(request: DataConnectionConnectorDiscoverSourcesRequest): number {
  return Math.max(1, Math.min(Math.floor(request.limit ?? 25), 100));
}

export function filterSources(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  sources: DataConnectionConnectorObjectRef[]
): DataConnectionConnectorObjectRef[] {
  const query = request.query?.trim().toLowerCase();
  const limit = discoveryLimit(request);
  return sources
    .filter((source) => !query || [
      source.objectRef,
      source.name,
      source.type,
      source.description,
      ...Object.values(source.metadata ?? {})
    ].some((value) => value?.toLowerCase().includes(query)))
    .slice(0, limit);
}

export function projectSources(response: JsonRecord): DataConnectionConnectorObjectRef[] {
  return extractCollection(response).map((project) => projectSource(String(idValue(project) ?? "unknown"), project));
}

export function projectSource(projectId: string, project: JsonRecord): DataConnectionConnectorObjectRef {
  const keyName = stringValue(project.keyName) ?? stringValue(project.key_name);
  return {
    objectRef: `project:${projectId}`,
    name: stringValue(project.name) ?? keyName ?? `Project ${projectId}`,
    type: "project",
    path: keyName,
    description: stringValue(project.description),
    metadata: {
      projectId,
      ...(keyName ? { keyName } : {})
    }
  };
}

export function trackerSource(trackerId: string, tracker: JsonRecord): DataConnectionConnectorObjectRef {
  const project = isRecord(tracker.project) ? tracker.project : undefined;
  return {
    objectRef: `tracker:${trackerId}`,
    name: stringValue(tracker.name) ?? `Tracker ${trackerId}`,
    type: "tracker",
    path: [
      project ? stringValue(project.name) : undefined,
      stringValue(tracker.name)
    ].filter(Boolean).join(" / "),
    description: stringValue(tracker.description),
    metadata: {
      trackerId,
      ...(project && idValue(project) ? { projectId: String(idValue(project)) } : {})
    }
  };
}

export async function projectTrackerSources(
  client: CodebeamerRestClient,
  projectId: string,
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<DataConnectionConnectorObjectRef[]> {
  try {
    return trackerSources(await client.get(`/projects/${encodeURIComponent(projectId)}/trackers`));
  } catch (error) {
    diagnostics.push(diagnostic("warning", "codebeamer.project_trackers_failed", errorMessage(error), projectId));
    return [];
  }
}

function trackerSources(response: JsonRecord): DataConnectionConnectorObjectRef[] {
  return extractCollection(response).map((tracker) => trackerSource(String(idValue(tracker) ?? "unknown"), tracker));
}

export function isCodebeamerObjectRef(objectRef: string): boolean {
  return objectRef === CODEBEAMER_SOURCE_ID || objectRef.startsWith("project:") || objectRef.startsWith("tracker:");
}

function trackerIdFromObjectRef(objectRef: string): string | undefined {
  return objectRef.startsWith("tracker:") ? objectRef.slice("tracker:".length) : undefined;
}

function projectIdFromObjectRef(objectRef: string): string | undefined {
  return objectRef.startsWith("project:") ? objectRef.slice("project:".length) : undefined;
}

export async function trackerTargetsForObjectRef(
  config: CodebeamerConnectorServiceConfig,
  client: CodebeamerRestClient,
  objectRef: string,
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<CodebeamerTrackerTarget[]> {
  const trackerId = trackerIdFromObjectRef(objectRef);
  if (trackerId) return [{ trackerId }];

  if (objectRef === CODEBEAMER_SOURCE_ID) {
    const trackerIds = configuredTrackerIds(config);
    if (trackerIds.length) return trackerIds.map((id) => ({ trackerId: id }));
  }

  const projectId = projectIdFromObjectRef(objectRef) ?? (objectRef === CODEBEAMER_SOURCE_ID ? config.projectId : undefined);
  if (!projectId) return [];

  const targets: CodebeamerTrackerTarget[] = [];
  for (const source of await projectTrackerSources(client, projectId, diagnostics)) {
    const trackerId = source.metadata?.trackerId;
    if (!trackerId) continue;
    targets.push({ trackerId, name: source.name });
  }
  return targets;
}

async function trackerTargetsForObjectRefs(
  config: CodebeamerConnectorServiceConfig,
  client: CodebeamerRestClient,
  objectRefs: string[],
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<CodebeamerTrackerTarget[]> {
  const targets: CodebeamerTrackerTarget[] = [];
  const seen = new Set<string>();
  for (const objectRef of objectRefs) {
    for (const target of await trackerTargetsForObjectRef(config, client, objectRef, diagnostics)) {
      if (seen.has(target.trackerId)) continue;
      seen.add(target.trackerId);
      targets.push(target);
    }
  }
  return targets;
}

export async function schemaFieldsForObjectRef(
  client: CodebeamerRestClient,
  config: CodebeamerConnectorServiceConfig,
  objectRef: string,
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<DataConnectionSchemaField[]> {
  const trackerId = trackerIdFromObjectRef(objectRef);
  if (trackerId) return schemaFieldsForTracker(client, trackerId, diagnostics);

  const targets = await trackerTargetsForObjectRef(config, client, objectRef, diagnostics);
  if (targets.length) return schemaFieldsForTargets(client, targets, diagnostics);

  return [...CODEBEAMER_FIELDS];
}

async function schemaFieldsForTargets(
  client: CodebeamerRestClient,
  targets: CodebeamerTrackerTarget[],
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<DataConnectionSchemaField[]> {
  const dynamicFields: DataConnectionSchemaField[] = [];
  for (const target of targets) {
    const fields = await schemaFieldsForTracker(client, target.trackerId, diagnostics);
    dynamicFields.push(...fields.slice(CODEBEAMER_FIELDS.length));
  }
  return mergeSchemaFields(CODEBEAMER_FIELDS, dynamicFields);
}

async function schemaFieldsForTracker(
  client: CodebeamerRestClient,
  trackerId: string,
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<DataConnectionSchemaField[]> {
  try {
    return mergeSchemaFields(CODEBEAMER_FIELDS, trackerSchemaFields(await client.get(`/trackers/${encodeURIComponent(trackerId)}/fields`)));
  } catch (fieldsError) {
    try {
      return mergeSchemaFields(CODEBEAMER_FIELDS, trackerSchemaFields(await client.get(`/trackers/${encodeURIComponent(trackerId)}`)));
    } catch {
      diagnostics.push(diagnostic(
        "warning",
        "codebeamer.tracker_fields_failed",
        errorMessage(fieldsError),
        trackerId
      ));
      return [...CODEBEAMER_FIELDS];
    }
  }
}

function trackerSchemaFields(response: JsonRecord): DataConnectionSchemaField[] {
  return extractCollection(response)
    .map(schemaFieldFromTrackerField)
    .filter((field): field is DataConnectionSchemaField => Boolean(field));
}

function schemaFieldFromTrackerField(field: JsonRecord): DataConnectionSchemaField | null {
  const nestedField = isRecord(field.field) ? field.field : undefined;
  const name = stringValue(field.name)
    ?? stringValue(field.label)
    ?? stringValue(field.title)
    ?? stringValue(nestedField?.name)
    ?? stringValue(nestedField?.label);
  if (!name) return null;
  const fieldId = field.fieldId ?? idValue(field) ?? idValue(nestedField ?? {}) ?? name;
  return {
    name,
    type: schemaFieldType(field),
    origin: "Codebeamer",
    linked: 2,
    nullable: true,
    sourceField: `field:${String(fieldId)}`
  };
}

function schemaFieldType(field: JsonRecord): string {
  const raw = [
    field.type,
    field.valueType,
    field.fieldType,
    isRecord(field.type) ? field.type.name : undefined
  ].map((value) => stringValue(value)).find(Boolean)?.toLowerCase() ?? "";
  if (raw.includes("date")) return "DATETIME";
  if (raw.includes("int") || raw.includes("number") || raw.includes("decimal") || raw.includes("float")) return "NUMBER";
  if (raw.includes("bool")) return "BOOLEAN";
  if (raw.includes("wiki") || raw.includes("text") || raw.includes("description")) return "TEXT";
  if (raw.includes("url") || raw.includes("uri")) return "URI";
  return "CHAR";
}

function mergeSchemaFields(
  baseFields: DataConnectionSchemaField[],
  dynamicFields: DataConnectionSchemaField[]
): DataConnectionSchemaField[] {
  const seen = new Set<string>();
  const merged: DataConnectionSchemaField[] = [];
  for (const field of [...baseFields, ...dynamicFields]) {
    const key = field.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(field);
  }
  return merged;
}

export function selectedFields(
  schema: DataConnectionSchemaField[],
  fieldNames: string[] | undefined
): Array<{ field: DataConnectionSchemaField; index: number }> {
  const requested = new Set((fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return schema
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => !requested.size || requested.has(field.name));
}

export function previewLimit(config: CodebeamerConnectorServiceConfig, request: DataConnectionConnectorPreviewRecordsRequest): number {
  const requested = typeof request.limit === "number" && Number.isFinite(request.limit) ? request.limit : config.previewLimit;
  return Math.max(1, Math.min(Math.floor(requested), 100));
}

async function previewItems(
  client: CodebeamerRestClient,
  response: JsonRecord,
  limit: number,
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<JsonRecord[]> {
  const items = Array.isArray(response.items) ? response.items.filter(isRecord) : [];
  if (items.length) return items;

  const refs = Array.isArray(response.itemRefs) ? response.itemRefs.filter(isRecord).slice(0, limit) : [];
  if (!refs.length) return extractCollection(response);

  const hydrated: JsonRecord[] = [];
  for (const ref of refs) {
    const itemId = String(idValue(ref) ?? "");
    if (!itemId) {
      hydrated.push(ref);
      continue;
    }
    try {
      hydrated.push(await client.get(`/items/${encodeURIComponent(itemId)}`));
    } catch (error) {
      diagnostics.push(diagnostic("warning", "codebeamer.item_hydrate_failed", errorMessage(error), itemId));
      hydrated.push(ref);
    }
  }
  return hydrated;
}

export async function previewItemsForTargets(
  client: CodebeamerRestClient,
  targets: CodebeamerTrackerTarget[],
  limit: number,
  diagnostics: DataConnectionConnectorDiagnostic[]
): Promise<{ items: CodebeamerPreviewItem[]; rowCount: number }> {
  const items: CodebeamerPreviewItem[] = [];
  let rowCount = 0;
  for (const target of targets) {
    if (items.length >= limit) break;
    const remaining = Math.max(1, limit - items.length);
    try {
      const response = await client.get(`/trackers/${encodeURIComponent(target.trackerId)}/items?page=1&pageSize=${remaining}`);
      const trackerItems = await previewItems(client, response, remaining, diagnostics);
      rowCount += numeric(response.total) ?? numeric(response.totalElements) ?? trackerItems.length;
      items.push(...trackerItems.slice(0, remaining).map((item) => ({
        trackerId: target.trackerId,
        item
      })));
    } catch (error) {
      diagnostics.push(diagnostic("warning", "codebeamer.tracker_items_failed", errorMessage(error), target.trackerId));
    }
  }
  return { items, rowCount: rowCount || items.length };
}

export function itemValue(
  config: CodebeamerConnectorServiceConfig,
  trackerId: string,
  item: JsonRecord,
  field: DataConnectionSchemaField
): string {
  if (field.sourceField?.startsWith("field:")) {
    return customFieldDisplayValue(item, field);
  }
  const row = itemValues(config, trackerId, item);
  const index = CODEBEAMER_FIELDS.findIndex((candidate) => candidate.name === field.name);
  return index >= 0 ? row[index] ?? "" : "";
}

function itemValues(config: CodebeamerConnectorServiceConfig, trackerId: string, item: JsonRecord): string[] {
  const tracker = isRecord(item.tracker) ? item.tracker : undefined;
  const project = isRecord(item.project) ? item.project : undefined;
  const status = isRecord(item.status) ? item.status : undefined;
  const priority = isRecord(item.priority) ? item.priority : undefined;
  const assignedTo = item.assignedTo ?? item.assignedToUser ?? item.owner;
  const id = String(idValue(item) ?? stringValue(item.uri)?.split("/").pop() ?? "");
  return [
    id,
    stringValue(project?.name) ?? stringValue(item.projectName) ?? "",
    stringValue(tracker?.name) ?? stringValue(item.trackerName) ?? `Tracker ${trackerId}`,
    stringValue(item.type) ?? stringValue(item.typeName) ?? "",
    stringValue(item.name) ?? stringValue(item.summary) ?? stringValue(item.subject) ?? "",
    stringValue(item.description) ?? stringValue(item.descriptionFormat) ?? stringValue(item.descriptionText) ?? "",
    stringValue(status?.name) ?? stringValue(item.statusName) ?? "",
    stringValue(priority?.name) ?? stringValue(item.priorityName) ?? "",
    displayValue(assignedTo),
    stringValue(item.createdAt) ?? stringValue(item.createdDate) ?? stringValue(item.submittedAt) ?? "",
    stringValue(item.modifiedAt) ?? stringValue(item.modifiedDate) ?? "",
    traceLinkValue(item),
    traceRefs(item.upstreamReferences).join(", "),
    traceRefs(item.downstreamReferences).join(", "),
    relatedTraceLinkValue(item),
    traceRelationTypes(item).join(", "),
    itemUrl(config, id)
  ];
}

function traceLinkValue(item: JsonRecord): string {
  return traceRefsForCount(item)
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join(", ");
}

function relatedTraceLinkValue(item: JsonRecord): string {
  return [
    ...traceRefs(item.references),
    ...traceRefs(item.relations),
    ...traceRefs(item.associations),
    ...customTraceRefs(item)
  ].filter((value, index, values) => value && values.indexOf(value) === index).join(", ");
}

function traceRelationTypes(item: JsonRecord): string[] {
  return [
    ...relationTypes(item.upstreamReferences),
    ...relationTypes(item.downstreamReferences),
    ...relationTypes(item.references),
    ...relationTypes(item.relations),
    ...relationTypes(item.associations),
    ...customFieldEntries(item)
      .filter((entry) => customFieldKeys(entry).some(isTraceFieldKey))
      .map(customFieldRelationName)
  ].filter((value, index, values) => value && values.indexOf(value) === index);
}

function traceRefsForCount(item: JsonRecord): string[] {
  return [
    ...traceRefs(item.upstreamReferences),
    ...traceRefs(item.downstreamReferences),
    ...traceRefs(item.references),
    ...traceRefs(item.relations),
    ...traceRefs(item.associations),
    ...customTraceRefs(item)
  ];
}

function traceRefs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === "string" || typeof entry === "number") return String(entry);
    if (!isRecord(entry)) return "";
    const target = isRecord(entry.item) ? entry.item
      : isRecord(entry.target) ? entry.target
        : isRecord(entry.to) ? entry.to
          : isRecord(entry.ref) ? entry.ref
            : entry;
    const id = idValue(target);
    const name = stringValue(target.name) ?? stringValue(target.summary) ?? stringValue(target.subject);
    return [id ? String(id) : undefined, name].filter(Boolean).join(":");
  }).filter(Boolean);
}

function traceabilityRows(entry: CodebeamerPreviewItem): string[][] {
  const item = entry.item;
  const sourceId = String(idValue(item) ?? "");
  const sourceName = stringValue(item.name) ?? stringValue(item.summary) ?? stringValue(item.subject) ?? "";
  const trackerName = stringValue(isRecord(item.tracker) ? item.tracker.name : undefined)
    ?? stringValue(item.trackerName)
    ?? `Tracker ${entry.trackerId}`;
  return [
    ...traceabilityRowsFromRefs(item.upstreamReferences, sourceId, sourceName, trackerName, "upstream"),
    ...traceabilityRowsFromRefs(item.downstreamReferences, sourceId, sourceName, trackerName, "downstream"),
    ...traceabilityRowsFromRefs(item.references, sourceId, sourceName, trackerName, "related"),
    ...traceabilityRowsFromRefs(item.relations, sourceId, sourceName, trackerName, "related"),
    ...traceabilityRowsFromRefs(item.associations, sourceId, sourceName, trackerName, "related"),
    ...customTraceRows(item, sourceId, sourceName, trackerName)
  ];
}

function traceabilityRowsFromRefs(
  value: unknown,
  sourceId: string,
  sourceName: string,
  trackerName: string,
  direction: string
): string[][] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((ref) => {
    const target = traceTarget(ref);
    if (!target.ref) return [];
    return [[
      sourceId,
      sourceName,
      trackerName,
      direction,
      traceRelationType(ref),
      target.id,
      target.name,
      target.ref
    ]];
  });
}

function customTraceRows(
  item: JsonRecord,
  sourceId: string,
  sourceName: string,
  trackerName: string
): string[][] {
  return customFieldEntries(item)
    .filter((entry) => customFieldKeys(entry).some(isTraceFieldKey))
    .flatMap((entry) => traceRefsFromCustomValue(customFieldRawValue(entry)).map((ref) => {
      const target = parseTraceRef(ref);
      return [
        sourceId,
        sourceName,
        trackerName,
        "custom",
        customFieldRelationName(entry),
        target.id,
        target.name,
        ref
      ];
    }));
}

function traceTarget(entry: unknown): { id: string; name: string; ref: string } {
  if (typeof entry === "string" || typeof entry === "number") return parseTraceRef(String(entry));
  if (!isRecord(entry)) return { id: "", name: "", ref: "" };
  const target = isRecord(entry.item) ? entry.item
    : isRecord(entry.target) ? entry.target
      : isRecord(entry.to) ? entry.to
        : isRecord(entry.ref) ? entry.ref
          : entry;
  const id = idValue(target);
  const name = stringValue(target.name) ?? stringValue(target.summary) ?? stringValue(target.subject) ?? "";
  const ref = [id ? String(id) : undefined, name].filter(Boolean).join(":");
  return { id: id ? String(id) : "", name, ref };
}

function parseTraceRef(ref: string): { id: string; name: string; ref: string } {
  const [id, ...nameParts] = ref.split(":");
  return {
    id,
    name: nameParts.join(":"),
    ref
  };
}

function traceRelationType(entry: unknown): string {
  if (!isRecord(entry)) return "";
  return relationTypes([entry])[0] ?? "";
}

function relationTypes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (!isRecord(entry)) return "";
    const relation = isRecord(entry.relation) ? entry.relation
      : isRecord(entry.type) ? entry.type
        : isRecord(entry.linkType) ? entry.linkType
          : undefined;
    return stringValue(entry.relationType)
      ?? stringValue(entry.type)
      ?? stringValue(entry.direction)
      ?? stringValue(relation?.name)
      ?? stringValue(relation?.label)
      ?? stringValue(relation?.type)
      ?? "";
  }).filter(Boolean);
}

function customFieldDisplayValue(item: JsonRecord, field: DataConnectionSchemaField): string {
  const requestedId = field.sourceField?.slice("field:".length).toLowerCase();
  const requestedName = field.name.trim().toLowerCase();
  for (const entry of customFieldEntries(item)) {
    const keys = customFieldKeys(entry);
    if (!keys.some((key) => key === requestedId || key === requestedName)) continue;
    return displayValue(customFieldRawValue(entry));
  }
  return "";
}

function customTraceRefs(item: JsonRecord): string[] {
  return customFieldEntries(item)
    .filter((entry) => customFieldKeys(entry).some(isTraceFieldKey))
    .flatMap((entry) => traceRefsFromCustomValue(customFieldRawValue(entry)));
}

function isTraceFieldKey(value: string): boolean {
  return /trace|link|reference|relation|parent|child|depend|block/.test(value);
}

function traceRefsFromCustomValue(value: unknown): string[] {
  if (Array.isArray(value)) return traceRefs(value);
  if (isRecord(value)) return traceRefs([value]);
  if (typeof value === "string" || typeof value === "number") return [String(value)];
  return [];
}

function customFieldRelationName(entry: JsonRecord): string {
  const field = isRecord(entry.field) ? entry.field : undefined;
  return stringValue(entry.name)
    ?? stringValue(entry.label)
    ?? stringValue(entry.title)
    ?? stringValue(field?.name)
    ?? stringValue(field?.label)
    ?? customFieldKeys(entry)[0]
    ?? "";
}

function customFieldEntries(item: JsonRecord): JsonRecord[] {
  const candidates = [item.fields, item.customFields, item.customFieldValues, item.values];
  return candidates.flatMap((candidate) => Array.isArray(candidate) ? candidate.filter(isRecord) : []);
}

function customFieldKeys(entry: JsonRecord): string[] {
  const field = isRecord(entry.field) ? entry.field : undefined;
  const candidates = [
    entry.id,
    entry.fieldId,
    entry.field_id,
    entry.name,
    entry.label,
    entry.title,
    field?.id,
    field?.fieldId,
    field?.name,
    field?.label,
    field?.title
  ];
  return candidates
    .map((value) => typeof value === "number" ? String(value) : stringValue(value))
    .filter((value): value is string => Boolean(value))
    .map((value) => value.trim().toLowerCase());
}

function customFieldRawValue(entry: JsonRecord): unknown {
  return entry.value ?? entry.values ?? entry.displayValue ?? entry.displayValueText ?? entry.name ?? entry.label;
}

function itemUrl(config: CodebeamerConnectorServiceConfig, itemId: string): string {
  return config.baseUrl && itemId ? `${config.baseUrl}/issue/${encodeURIComponent(itemId)}` : "";
}

export function planSyncResponse(
  config: CodebeamerConnectorServiceConfig,
  request: DataConnectionConnectorPlanSyncRequest
): DataConnectionConnectorPlanSyncResponse {
  const objectRefs = request.objectRefs.length ? request.objectRefs : defaultObjectRefs(config);
  const blockers = configBlockers(config, objectRefs);
  return {
    ok: blockers.length === 0,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "planSync",
    diagnostics: blockers.map((message) => diagnostic("warning", "codebeamer.sync_plan_blocker", message)),
    plans: [trackerItemsPlan(request, objectRefs, blockers), traceabilityPlan(request, objectRefs, blockers)]
  };
}

export async function runSyncStreamResponse(
  config: CodebeamerConnectorServiceConfig,
  client: CodebeamerRestClient,
  request: DataConnectionConnectorRunSyncRequest
): Promise<DataConnectionConnectorRunSyncStreamResult> {
  const syncIds = request.syncIds.length ? request.syncIds : [CODEBEAMER_SYNC_ID];
  const runs: DataConnectionSyncRunRecord[] = [];
  const streams: DataConnectionConnectorRunSyncStreamArtifact[] = [];
  const diagnostics: DataConnectionConnectorDiagnostic[] = [];

  for (const syncId of syncIds) {
    const startedAt = new Date().toISOString();
    const requestedObjectRefs = request.objectRefs?.length ? request.objectRefs : undefined;
    const objectRefs = requestedObjectRefs ?? defaultObjectRefs(config);
    const scope = syncScope(config, objectRefs, Boolean(requestedObjectRefs));
    const runBlockers = configBlockers(config, objectRefs);
    if (!isSupportedSyncId(syncId)) {
      runBlockers.push(`Unsupported Codebeamer sync id: ${syncId}`);
    }
    let artifacts: DataConnectionSyncArtifact[] | undefined;
    let targets: CodebeamerTrackerTarget[] = [];
    if (!runBlockers.length) {
      try {
        targets = await trackerTargetsForObjectRefs(config, client, objectRefs, diagnostics);
        if (!targets.length) {
          throw new Error("No Codebeamer tracker is available for sync execution.");
        }
        artifacts = targets.map((target) => syncArtifactDescriptor(syncId, target, config));
      } catch (error) {
        const message = errorMessage(error);
        runBlockers.push(message);
        diagnostics.push(diagnostic("error", "codebeamer.sync_run_failed", message, syncId));
      }
    }
    const run = syncRunRecord(
      config,
      request,
      syncId,
      startedAt,
      scope,
      undefined,
      runBlockers,
      runBlockers[0] ?? `Prepared bounded Codebeamer ${syncId === CODEBEAMER_TRACE_SYNC_ID ? "traceability" : "item"} page streams for ${scope}${syncWindow(config)}.`,
      artifacts
    );
    runs.push(run);
    if (!runBlockers.length && artifacts) {
      for (let index = 0; index < artifacts.length; index += 1) {
        const artifact = artifacts[index]!;
        const target = targets[index]!;
        streams.push({
          artifactId: artifact.artifactId,
          runId: run.runId,
          rows: streamCodebeamerTarget(config, client, target, syncId)
        });
      }
    }
  }

  return {
    artifacts: streams,
    response: {
      ok: runs.every((run) => run.status !== "blocked"),
      kind: "data_connection_connector_response",
      generatedAt: new Date().toISOString(),
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "runSync",
      diagnostics,
      runs
    }
  };
}

function syncArtifactDescriptor(
  syncId: string,
  target: CodebeamerTrackerTarget,
  config: CodebeamerConnectorServiceConfig
): DataConnectionSyncArtifact {
  const traceability = syncId === CODEBEAMER_TRACE_SYNC_ID;
  return {
    artifactId: `codebeamer:${syncId}:tracker:${target.trackerId}:${randomUUID()}`,
    kind: "snapshot_table",
    name: traceability
      ? `Codebeamer ${target.name ?? `tracker ${target.trackerId}`} traceability`
      : `Codebeamer ${target.name ?? `tracker ${target.trackerId}`} items`,
    entityRef: `tracker:${target.trackerId}`,
    fields: (traceability ? TRACEABILITY_SAMPLE_FIELDS : CODEBEAMER_FIELDS).map((field) => ({ ...field })),
    generatedAt: new Date().toISOString(),
    metadata: {
      connectorId: CODEBEAMER_CONNECTOR_ID,
      syncId,
      trackerId: target.trackerId,
      source: "Codebeamer REST",
      pageSize: String(syncPageSize(config)),
      maxPages: String(config.syncMaxPages),
      incompletePagePolicy: "fail_closed"
    }
  };
}

async function* streamCodebeamerTarget(
  config: CodebeamerConnectorServiceConfig,
  client: CodebeamerRestClient,
  target: CodebeamerTrackerTarget,
  syncId: string
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  const pageSize = syncPageSize(config);
  const recentPageSignatures: string[] = [];
  const recentPageSignatureSet = new Set<string>();
  for (let page = 1; page <= config.syncMaxPages; page += 1) {
    const response = await client.get(trackerItemsPath(config, target.trackerId, page, pageSize));
    const pageDiagnostics: DataConnectionConnectorDiagnostic[] = [];
    const items = await previewItems(client, response, pageSize, pageDiagnostics);
    if (pageDiagnostics.some((item) => item.severity === "error")) {
      throw new Error(pageDiagnostics.map((item) => item.message).join(" "));
    }
    const signatureHash = createHash("sha256");
    for (const item of items) {
      signatureHash.update(JSON.stringify(idValue(item) ?? item));
      signatureHash.update("\n");
    }
    const signature = signatureHash.digest("hex");
    if (items.length && recentPageSignatureSet.has(signature)) {
      throw new Error(`Codebeamer tracker ${target.trackerId} repeated page content at page ${page}.`);
    }
    if (items.length) {
      recentPageSignatures.push(signature);
      recentPageSignatureSet.add(signature);
      if (recentPageSignatures.length > 32) {
        recentPageSignatureSet.delete(recentPageSignatures.shift()!);
      }
    }
    for (const item of items) {
      if (syncId === CODEBEAMER_TRACE_SYNC_ID) {
        for (const row of traceabilityRows({ trackerId: target.trackerId, item })) {
          yield {
            row,
            rowKey: `${row[0] ?? ""}:${row[3] ?? ""}:${row[5] ?? ""}:${row[7] ?? ""}`
          };
        }
      } else {
        yield {
          row: itemValues(config, target.trackerId, item),
          rowKey: String(idValue(item) ?? "")
        };
      }
    }
    if (items.length < pageSize) return;
    if (page === config.syncMaxPages) {
      throw new Error(
        `Codebeamer tracker ${target.trackerId} reached the configured ${config.syncMaxPages}-page limit; incomplete snapshots are not published.`
      );
    }
  }
}

export async function writeBackRecordsResponse(
  config: CodebeamerConnectorServiceConfig,
  client: CodebeamerRestClient,
  request: DataConnectionConnectorWriteBackRequest
): Promise<DataConnectionConnectorWriteBackResponse> {
  const dryRun = request.dryRun ?? true;
  const diagnostics: DataConnectionConnectorDiagnostic[] = [];
  const writes: DataConnectionConnectorWriteBackResult[] = [];
  const baseBlockers = writebackConfigBlockers(config, dryRun);

  for (const record of request.records) {
    const blockers = [...baseBlockers, ...writebackRecordBlockers(request, record)];
    if (blockers.length) {
      writes.push(writebackResult(request, record, dryRun, "blocked", blockers[0] ?? "Codebeamer writeback is blocked.", blockers));
      continue;
    }
    if (dryRun) {
      writes.push(writebackResult(request, record, true, "completed", writebackDryRunDetail(request, record), []));
      continue;
    }
    let writeDispatched = false;
    try {
      const revisionBlocker = request.action === "update"
        ? await expectedRevisionBlocker(client, record)
        : undefined;
      if (revisionBlocker) {
        diagnostics.push(diagnostic("error", "codebeamer.writeback_revision_conflict", revisionBlocker.message, record.recordId));
        writes.push(writebackResult(request, record, false, "blocked", revisionBlocker.message, [revisionBlocker.message], {
          ...(revisionBlocker.currentRevision ? { currentRevision: revisionBlocker.currentRevision } : {}),
          ...(revisionBlocker.fieldConflicts?.length ? { fieldConflicts: revisionBlocker.fieldConflicts } : {})
        }));
        continue;
      }
      writeDispatched = true;
      const response = request.action === "create"
        ? await client.post(createItemPath(request), codebeamerWritebackPayload(record))
        : await client.put(updateItemPath(record), codebeamerWritebackPayload(record));
      writes.push(writebackCompletedResult(request, record, response));
    } catch (error) {
      const message = errorMessage(error);
      const code = writeDispatched ? "codebeamer.writeback_outcome_unknown" : "codebeamer.writeback_failed";
      diagnostics.push(diagnostic("error", code, message, record.recordId));
      const result = writebackResult(request, record, false, "blocked", message, [message]);
      writes.push(writeDispatched ? { ...result, outcomeUncertain: true } : result);
    }
  }

  return {
    ok: writes.length > 0 && writes.every((write) => write.status === "completed"),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "writeBackRecords",
    diagnostics,
    action: request.action,
    dryRun,
    writes
  };
}

function syncPageSize(config: CodebeamerConnectorServiceConfig): number {
  return Math.max(1, Math.min(Math.floor(config.previewLimit), 100));
}

function trackerItemsPath(
  config: CodebeamerConnectorServiceConfig,
  trackerId: string,
  page: number,
  pageSize: number
): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize)
  });
  if (config.syncModifiedSince) {
    params.set("modifiedSince", config.syncModifiedSince);
  }
  return `/trackers/${encodeURIComponent(trackerId)}/items?${params.toString()}`;
}

function trackerItemsPlan(
  request: DataConnectionConnectorPlanSyncRequest,
  objectRefs: string[],
  blockers: string[]
) {
  return {
    syncId: CODEBEAMER_SYNC_ID,
    sourceId: CODEBEAMER_SOURCE_ID,
    name: "Codebeamer tracker item preview",
    mode: request.mode ?? "batch" as DataConnectionSync["mode"],
    target: request.targetFolder ?? "Tracker item snapshots",
    objectRefs,
    blockers
  };
}

function traceabilityPlan(
  request: DataConnectionConnectorPlanSyncRequest,
  objectRefs: string[],
  blockers: string[]
) {
  return {
    syncId: CODEBEAMER_TRACE_SYNC_ID,
    sourceId: CODEBEAMER_SOURCE_ID,
    name: "Codebeamer traceability preview",
    mode: request.mode ?? "batch" as DataConnectionSync["mode"],
    target: request.targetFolder ?? "Requirement/task traceability graph",
    objectRefs,
    blockers
  };
}

function syncRunRecord(
  config: CodebeamerConnectorServiceConfig,
  request: DataConnectionConnectorRunSyncRequest,
  syncId: string,
  startedAt: string,
  scope: string,
  rowCount: number | undefined,
  blockers: string[],
  detail?: string,
  artifacts?: DataConnectionSyncArtifact[]
): DataConnectionSyncRunRecord {
  const isTraceability = syncId === CODEBEAMER_TRACE_SYNC_ID;
  const status = blockers.length ? "blocked" : "completed";
  const runId = `codebeamer-${randomUUID()}`;
  return {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    sourceInstanceId: CODEBEAMER_SOURCE_ID,
    snapshotId: `snapshot-${runId}`,
    syncId,
    syncName: isTraceability ? "Codebeamer traceability preview" : "Codebeamer tracker item preview",
    sourceId: CODEBEAMER_SOURCE_ID,
    sourceName: "Codebeamer ALM REST",
    status,
    mode: "batch",
    target: isTraceability ? "Requirement/task traceability graph" : "Tracker item snapshots",
    dryRun: request.dryRun ?? true,
    ...(status === "completed" && typeof rowCount === "number" ? { rows: rowCount } : {}),
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: detail ?? (status === "blocked"
      ? blockers[0] ?? "Codebeamer sync is blocked."
      : request.dryRun === false
        ? `Read-only Codebeamer sync inspected ${scope}${syncWindow(config)}.`
        : `Read-only Codebeamer dry run inspected ${scope}${syncWindow(config)}.`),
    blockers,
    toolNames: isTraceability
      ? ["codebeamer.item.refs", "codebeamer.traceability"]
      : ["codebeamer.trackers", "codebeamer.items"],
    ...(artifacts?.length ? { artifacts } : {})
  };
}

function syncScope(config: CodebeamerConnectorServiceConfig, objectRefs: string[] = defaultObjectRefs(config), requested = false): string {
  if (!requested) {
    const trackerIds = configuredTrackerIds(config);
    if (trackerIds.length > 1) return `${trackerIds.length} configured trackers`;
    if (trackerIds.length === 1) return `tracker ${trackerIds[0]}`;
    if (config.projectId) return `project ${config.projectId}`;
  }
  const explicitTrackerIds = objectRefs.map(trackerIdFromObjectRef).filter((value): value is string => Boolean(value));
  const explicitProjectIds = objectRefs.map(projectIdFromObjectRef).filter((value): value is string => Boolean(value));
  if (explicitTrackerIds.length > 1) return `${explicitTrackerIds.length} requested trackers`;
  if (explicitTrackerIds.length === 1) return `tracker ${explicitTrackerIds[0]}`;
  if (explicitProjectIds.length > 1) return `${explicitProjectIds.length} requested projects`;
  if (explicitProjectIds.length === 1) return `project ${explicitProjectIds[0]}`;
  const trackerIds = configuredTrackerIds(config);
  if (trackerIds.length > 1) return `${trackerIds.length} configured trackers`;
  if (trackerIds.length === 1) return `tracker ${trackerIds[0]}`;
  return `project ${config.projectId}`;
}

function syncWindow(config: CodebeamerConnectorServiceConfig): string {
  return config.syncModifiedSince ? ` modified since ${config.syncModifiedSince}` : "";
}

function isSupportedSyncId(syncId: string): boolean {
  return syncId === CODEBEAMER_SYNC_ID || syncId === CODEBEAMER_TRACE_SYNC_ID;
}

function defaultObjectRefs(config: CodebeamerConnectorServiceConfig): string[] {
  const trackerIds = configuredTrackerIds(config);
  if (trackerIds.length) return trackerIds.map((trackerId) => `tracker:${trackerId}`);
  if (config.projectId) return [`project:${config.projectId}`];
  return [CODEBEAMER_SOURCE_ID];
}

function configBlockers(config: CodebeamerConnectorServiceConfig, objectRefs: string[] = defaultObjectRefs(config)): string[] {
  return [
    ...(!config.baseUrl ? ["CODEBEAMER_BASE_URL is not configured."] : []),
    ...(!authConfigured(config) ? ["CODEBEAMER_TOKEN or CODEBEAMER_USERNAME/CODEBEAMER_PASSWORD is required."] : []),
    ...(!hasRunnableObjectRef(config, objectRefs) ? ["CODEBEAMER_TRACKER_ID/CODEBEAMER_TRACKER_IDS or CODEBEAMER_PROJECT_ID is required when sync objectRefs do not include tracker:<id> or project:<id>."] : [])
  ];
}

function writebackConfigBlockers(config: CodebeamerConnectorServiceConfig, dryRun: boolean): string[] {
  return [
    ...(!config.baseUrl ? ["CODEBEAMER_BASE_URL is not configured."] : []),
    ...(!authConfigured(config) ? ["CODEBEAMER_TOKEN or CODEBEAMER_USERNAME/CODEBEAMER_PASSWORD is required."] : []),
    ...(!dryRun && !config.writebackEnabled ? ["CODEBEAMER_ENABLE_WRITEBACK=true is required for live Codebeamer writes."] : [])
  ];
}

function writebackRecordBlockers(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number]
): string[] {
  if (!isRecord(record.fields)) return ["Writeback record fields are required."];
  if (request.action === "create" && !trackerIdFromObjectRef(request.objectRef)) {
    return ["Codebeamer item create requires a tracker:<id> objectRef."];
  }
  if (request.action === "update" && !writebackRecordId(record)) {
    return ["Codebeamer item update requires recordId or an Item ID/id field."];
  }
  return [];
}

function createItemPath(request: DataConnectionConnectorWriteBackRequest): string {
  const trackerId = trackerIdFromObjectRef(request.objectRef);
  if (!trackerId) throw new Error("Codebeamer item create requires a tracker:<id> objectRef.");
  return `/trackers/${encodeURIComponent(trackerId)}/items`;
}

function updateItemPath(record: DataConnectionConnectorWriteBackRequest["records"][number]): string {
  const itemId = writebackRecordId(record);
  if (!itemId) throw new Error("Codebeamer item update requires recordId or an Item ID/id field.");
  return `/items/${encodeURIComponent(itemId)}`;
}

async function expectedRevisionBlocker(
  client: CodebeamerRestClient,
  record: DataConnectionConnectorWriteBackRequest["records"][number]
): Promise<{ message: string; currentRevision?: string; fieldConflicts?: DataConnectionConnectorWriteBackResult["fieldConflicts"] } | undefined> {
  if (record.expectedRevision === undefined) return undefined;
  const itemId = writebackRecordId(record);
  if (!itemId) return { message: "Codebeamer item update requires recordId or an Item ID/id field." };
  const expected = String(record.expectedRevision).trim();
  if (!expected) return undefined;
  const item = await client.get(`/items/${encodeURIComponent(itemId)}`);
  const current = codebeamerItemRevision(item);
  if (!current) {
    return { message: `Expected revision ${expected} for Codebeamer item ${itemId}, but the current item revision was not available.` };
  }
  return current === expected
    ? undefined
    : {
        message: `Expected revision ${expected} for Codebeamer item ${itemId}, but Codebeamer returned revision ${current}.`,
        currentRevision: current,
        fieldConflicts: codebeamerWritebackFieldConflicts(item, record)
      };
}

function codebeamerWritebackFieldConflicts(
  item: JsonRecord,
  record: DataConnectionConnectorWriteBackRequest["records"][number]
): NonNullable<DataConnectionConnectorWriteBackResult["fieldConflicts"]> {
  return Object.entries(record.fields)
    .filter(([field]) => !["id", "itemId", "Item ID"].includes(field))
    .map(([field, proposedValue]) => ({
      field,
      proposedValue,
      ...(codebeamerCurrentWritebackFieldValue(item, field) !== undefined
        ? { currentValue: codebeamerCurrentWritebackFieldValue(item, field) }
        : {}),
      ...(record.currentFields?.[field] !== undefined ? { baselineValue: record.currentFields[field] } : {})
    }));
}

function codebeamerCurrentWritebackFieldValue(item: JsonRecord, field: string): unknown {
  const normalized = field.trim().toLowerCase();
  if (normalized === "name") return item.name ?? item.summary ?? item.subject;
  if (normalized === "description") return item.description ?? item.desc;
  const entry = customFieldEntries(item).find((candidate) => customFieldKeys(candidate).includes(normalized));
  return entry ? customFieldRawValue(entry) : undefined;
}

function writebackRecordId(record: DataConnectionConnectorWriteBackRequest["records"][number]): string | undefined {
  return record.recordId?.trim()
    || scalarIdValue(record.fields.id)
    || scalarIdValue(record.fields.itemId)
    || scalarIdValue(record.fields["Item ID"]);
}

function codebeamerWritebackPayload(record: DataConnectionConnectorWriteBackRequest["records"][number]): JsonRecord {
  const fields = { ...record.fields };
  delete fields.id;
  delete fields.itemId;
  delete fields["Item ID"];
  const name = stringValue(fields.name) ?? stringValue(fields.Name);
  const description = stringValue(fields.description) ?? stringValue(fields.Description);
  delete fields.name;
  delete fields.Name;
  delete fields.description;
  delete fields.Description;
  const payload: JsonRecord = {
    ...(name ? { name } : {}),
    ...(description ? { description } : {})
  };
  const customFields = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ({ name, value }));
  if (customFields.length) payload.customFields = customFields;
  return payload;
}

function writebackResult(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number],
  dryRun: boolean,
  status: DataConnectionConnectorWriteBackResult["status"],
  detail: string,
  blockers: string[],
  overrides: Partial<Pick<DataConnectionConnectorWriteBackResult, "recordId" | "objectRef" | "currentRevision" | "fieldConflicts">> = {}
): DataConnectionConnectorWriteBackResult {
  const recordId = writebackRecordId(record);
  return {
    ...(recordId ? { recordId } : {}),
    objectRef: request.objectRef,
    ...overrides,
    ...(record.expectedRevision !== undefined ? { expectedRevision: record.expectedRevision } : {}),
    status,
    dryRun,
    detail,
    blockers
  };
}

function writebackCompletedResult(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number],
  response: JsonRecord
): DataConnectionConnectorWriteBackResult {
  const itemId = codebeamerResponseItemId(response);
  return writebackResult(
    request,
    record,
    false,
    "completed",
    writebackCompletedDetail(request, response),
    [],
    {
      ...(itemId ? { recordId: itemId, objectRef: `item:${itemId}` } : {})
    }
  );
}

function writebackDryRunDetail(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number]
): string {
  const target = request.action === "create"
    ? request.objectRef
    : `item ${writebackRecordId(record)}`;
  return `Dry-run Codebeamer ${request.action} prepared for ${target}.`;
}

function writebackCompletedDetail(request: DataConnectionConnectorWriteBackRequest, response: JsonRecord): string {
  const itemId = codebeamerResponseItemId(response);
  return `Codebeamer ${request.action} completed${itemId ? ` for ${itemId}` : ""}.`;
}

function codebeamerResponseItemId(response: JsonRecord): string | undefined {
  return scalarIdValue(response.id) ?? scalarIdValue(response.uri) ?? scalarIdValue(response.refId);
}

function codebeamerItemRevision(item: JsonRecord): string | undefined {
  const version = isRecord(item.version) ? item.version : undefined;
  const revision = isRecord(item.revision) ? item.revision : undefined;
  return scalarIdValue(item.version)
    ?? scalarIdValue(item.revision)
    ?? scalarIdValue(item.versionId)
    ?? scalarIdValue(item.revisionId)
    ?? scalarIdValue(item.majorVersion)
    ?? scalarIdValue(item.versionNumber)
    ?? scalarIdValue(version?.id)
    ?? scalarIdValue(version?.name)
    ?? scalarIdValue(version?.label)
    ?? scalarIdValue(revision?.id)
    ?? scalarIdValue(revision?.name)
    ?? scalarIdValue(revision?.label);
}

function hasRunnableObjectRef(config: CodebeamerConnectorServiceConfig, objectRefs: string[]): boolean {
  if (objectRefs.some((objectRef) => Boolean(trackerIdFromObjectRef(objectRef) || projectIdFromObjectRef(objectRef)))) return true;
  if (objectRefs.includes(CODEBEAMER_SOURCE_ID)) return Boolean(configuredTrackerIds(config).length || config.projectId);
  return Boolean(configuredTrackerIds(config).length || config.projectId);
}

export function configuredTrackerIds(config: CodebeamerConnectorServiceConfig): string[] {
  return uniqueStrings([...(config.trackerIds ?? []), config.trackerId]);
}

function extractCollection(response: JsonRecord): JsonRecord[] {
  const candidates = [response.items, response.itemRefs, response.projects, response.trackers, response.fields, response.data, response.value];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.filter(isRecord);
  }
  return Array.isArray(response) ? response.filter(isRecord) : [];
}

function idValue(value: JsonRecord): unknown {
  return value.id ?? value.uri ?? value.refId;
}

function numeric(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function scalarIdValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function displayValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (isRecord(value)) return stringValue(value.name) ?? stringValue(value.label) ?? stringValue(value.email) ?? stringValue(value.uri) ?? "";
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join(", ");
  return "";
}

export function diagnostic(
  severity: DataConnectionConnectorDiagnostic["severity"],
  code: string,
  message: string,
  target?: string
): DataConnectionConnectorDiagnostic {
  return {
    severity,
    code,
    message,
    ...(target ? { target } : {})
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
