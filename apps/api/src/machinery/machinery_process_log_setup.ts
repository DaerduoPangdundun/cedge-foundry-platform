import type {
  MachineryChangelogDatasetColumn,
  MachineryProcessLogBinding,
  MachineryPlatformEditHistoryCapability,
  MachineryProcessLogSetupOptionsResponse,
  MachineryProcessLogSetupPreflightRequest,
  MachineryProcessLogSetupPreflightResponse
} from "#shared/machinery";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type {
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologyRegistryResponse,
  OntologyObjectIndexState,
  OntologyObjectIndexStatus
} from "#shared/ontology";
import type { PlatformOntologyService } from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";

/**
 * Object edit history is a valid Machinery source only when the platform can
 * expose it as a durable, indexed datasource. The current runtime exposes
 * retained Object Index snapshots for inspection, but it does not expose the
 * governed edit-event ledger needed to build a complete Process Log. Keep the
 * capability explicit and fail closed until that adapter exists.
 */
export const MACHINERY_PLATFORM_EDIT_HISTORY_CAPABILITY: MachineryPlatformEditHistoryCapability = {
  status: "adapter_unavailable",
  reason: "This platform has no indexed Object edit-history datasource adapter yet. Connect an external changelog dataset to build the governed Process Log."
};

export interface MachineryProcessLogSetupDependencies {
  ontology: Pick<PlatformOntologyService, "registry">;
  projects: PlatformProjectService;
  /**
   * Reads the server-owned Object Index snapshot.  The raw ontology registry
   * is a schema projection and deliberately does not carry live index state.
   */
  objectIndex?: (options: {
    projectId: string;
    organizationId?: string;
    spaceId?: string;
  }) => Promise<{
    state: OntologyObjectIndexState;
    objectTypes?: Readonly<Record<string, number>>;
  }>;
}

export interface MachineryProcessLogSetupContext {
  projectId: string;
  projectAccess: PlatformProjectAccessOptions;
}

const FIELD_CONTRACT: Array<{
  field: keyof MachineryProcessLogBinding["fields"];
  kind: "string" | "timestamp" | "boolean" | "number";
  required: boolean;
  aliases: string[];
}> = [
  { field: "logId", kind: "string", required: true, aliases: ["logId", "eventId", "changeId", "id"] },
  { field: "processId", kind: "string", required: true, aliases: ["processId", "objectId", "caseId", "portCallId"] },
  { field: "oldState", kind: "string", required: true, aliases: ["oldState", "previousState", "fromState"] },
  { field: "newState", kind: "string", required: true, aliases: ["newState", "state", "currentState", "toState"] },
  { field: "timestamp", kind: "timestamp", required: true, aliases: ["timestamp", "occurredAt", "changedAt", "eventTimestamp", "updatedAt"] },
  { field: "latest", kind: "boolean", required: false, aliases: ["isLatest", "latest"] },
  { field: "durationMillis", kind: "number", required: false, aliases: ["durationMillis", "durationMs", "duration"] },
  { field: "path", kind: "string", required: false, aliases: ["path", "processPath"] },
  { field: "actionTypeRid", kind: "string", required: false, aliases: ["actionTypeRid", "actionRid"] },
  { field: "owningRid", kind: "string", required: false, aliases: ["owningRid", "ownerRid"] }
];

export async function listMachineryProcessLogSetupOptions(
  dependencies: Pick<MachineryProcessLogSetupDependencies, "projects">,
  context: MachineryProcessLogSetupContext
): Promise<MachineryProcessLogSetupOptionsResponse> {
  const response = await dependencies.projects.listResources(context.projectId, {
    limit: 500,
    status: "active",
    metadataKeys: ["columns", "schema", "datasetSchema", "outputContract"],
    ...context.projectAccess
  });
  return {
    ok: true,
    kind: "machinery_process_log_setup_options",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    changelogDatasets: response.items
      .filter(isDatasetResource)
      .map((resource) => ({
        resourceId: resource.resourceId,
        name: resource.name,
        resourceType: resource.resourceType,
        columns: datasetColumns(resource)
      }))
      .filter((source) => source.columns.length > 0)
      .sort((left, right) => left.name.localeCompare(right.name) || left.resourceId.localeCompare(right.resourceId)),
    platformEditHistory: MACHINERY_PLATFORM_EDIT_HISTORY_CAPABILITY
  };
}

export async function preflightMachineryProcessLogSetup(
  dependencies: MachineryProcessLogSetupDependencies,
  context: MachineryProcessLogSetupContext,
  request: MachineryProcessLogSetupPreflightRequest
): Promise<MachineryProcessLogSetupPreflightResponse> {
  const processObjectTypeId = request.processObjectTypeId?.trim();
  const statePropertyId = request.statePropertyId?.trim();
  const source = request.source;
  const mode = request.mode;
  const ontology = await machineryOntology(dependencies, context);
  const processObject = ontology.objectTypes.find((objectType) => objectType.id === processObjectTypeId);
  const stateProperty = processObject?.properties.find((property) => property.id === statePropertyId);
  const issues: string[] = [];
  if (!processObject) issues.push(`Process Object type '${processObjectTypeId || "unknown"}' is not published in this project.`);
  if (processObject && !stateProperty) {
    issues.push(`State property '${statePropertyId || "unknown"}' was not found on '${processObject.id}'.`);
  } else if (stateProperty && !isStringProperty(stateProperty)) {
    issues.push(`State property '${processObjectTypeId}.${statePropertyId}' must be string or enum.`);
  }
  const editHistoryEnabled = Boolean(processObject?.sourceBlueprint?.userEditPolicy?.historyEnabled);
  if (source === "object_edit_history" && !editHistoryEnabled) {
    issues.push(`Object edit history is not enabled for '${processObjectTypeId || "unknown"}'.`);
  } else if (
    source === "object_edit_history"
    && MACHINERY_PLATFORM_EDIT_HISTORY_CAPABILITY.status !== "available"
  ) {
    issues.push(MACHINERY_PLATFORM_EDIT_HISTORY_CAPABILITY.reason);
  }

  const logObjectTypeId = request.logObjectTypeId?.trim();
  const logObject = logObjectTypeId
    ? ontology.objectTypes.find((objectType) => objectType.id === logObjectTypeId)
    : undefined;
  const mapped = logObject ? logFields(logObject) : undefined;
  if (logObjectTypeId && !logObject) {
    issues.push(`Process Log Object type '${logObjectTypeId}' is not published in this project.`);
  }
  if (mapped?.issues.length) {
    issues.push(`Process Log '${logObjectTypeId}' is missing compatible fields: ${mapped.issues.join(", ")}.`);
  }

  const processReady = Boolean(processObject && stateProperty && isStringProperty(stateProperty));
  const logReady = Boolean(logObject && mapped && !mapped.issues.length);
  if (mode !== "managed" && mode !== "custom") {
    issues.push("Process Log setup mode must be managed or custom.");
  }
  if (mode === "custom" && !logObjectTypeId) {
    issues.push("Custom Process Log mapping requires a published log Object type.");
  }
  const managedOntologyLink = logReady && processObject
    ? processLogLinkStatus(ontology, logObject!.id, processObject.id)
    : "missing" as const;
  const managedPipeline = logReady
    ? await processLogPipelineStatus(
      dependencies.projects,
      context,
      ontology,
      logObject!.id,
      request.sourceDatasetResourceId
    )
    : "missing" as const;
  const ontologyLink = mode === "custom" ? "not_required" as const : managedOntologyLink;
  const pipeline = mode === "custom" ? "not_required" as const : managedPipeline;
  const ready = logReady && (
    mode === "custom"
    || (ontologyLink === "ready" && pipeline === "ready")
  );
  if (mode === "managed" && !ready && source === "external_changelog" && request.sourceDatasetResourceId) {
    const options = await listMachineryProcessLogSetupOptions(dependencies, context);
    const dataset = options.changelogDatasets.find((candidate) =>
      candidate.resourceId === request.sourceDatasetResourceId?.trim()
    );
    if (!dataset) {
      issues.push(`Changelog dataset '${request.sourceDatasetResourceId}' is not an active project dataset with inspectable columns.`);
    } else {
      issues.push(...changelogMappingIssues(dataset.columns, request.changelogFields));
    }
  }
  const status = issues.length
    ? "blocked" as const
    : ready
      ? "ready" as const
      : "installation_required" as const;
  return {
    ok: status === "ready",
    kind: "machinery_process_log_setup_preflight",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    status,
    mode,
    source,
    processObjectTypeId,
    statePropertyId,
    ...(logReady && mapped ? {
      binding: {
        logObjectTypeId: logObject!.id,
        fields: mapped.fields
      }
    } : {}),
    artifacts: {
      processObject: processReady ? "ready" : "incompatible",
      processLogObject: logReady ? "ready" : logObject ? "incompatible" : "missing",
      ontologyLink,
      pipeline: pipeline === "pending" ? "pending" : pipeline
    },
    editHistoryEnabled,
    platformEditHistory: MACHINERY_PLATFORM_EDIT_HISTORY_CAPABILITY,
    issues
  };
}

/**
 * Compose the schema registry with the current Object Index read model.  This
 * keeps Machinery readiness server-authoritative even when the registry
 * provider itself is intentionally a pure, synchronous schema projection.
 */
export async function machineryOntology(
  dependencies: MachineryProcessLogSetupDependencies,
  context: MachineryProcessLogSetupContext
): Promise<OntologyRegistryResponse> {
  const ontology = dependencies.ontology.registry({
    projectId: context.projectId,
    scope: "project"
  });
  if (!dependencies.objectIndex) return ontology;
  const indexed = await dependencies.objectIndex({
    projectId: context.projectId,
    ...(context.projectAccess.organizationId ? { organizationId: context.projectAccess.organizationId } : {}),
    ...(context.projectAccess.spaceId ? { spaceId: context.projectAccess.spaceId } : {})
  });
  const objectIndex = indexed.state;
  const objectTypes = ontology.objectTypes.map((objectType) => ({
    ...objectType,
    ...(objectIndex.status === "ready" && indexed.objectTypes
      ? {
          objectCount: indexed.objectTypes[objectType.id] ?? 0,
          objectCountStatus: "ready" as const
        }
      : { objectCountStatus: objectIndex.status })
  }));
  return { ...ontology, objectIndex, objectTypes };
}

function changelogMappingIssues(
  columns: MachineryChangelogDatasetColumn[],
  fields: MachineryProcessLogSetupPreflightRequest["changelogFields"]
): string[] {
  if (!fields) return ["External changelog setup requires processId, state, and timestamp column mappings."];
  const byId = new Map(columns.map((column) => [column.id, column]));
  const required: Array<["processId" | "state" | "timestamp", "string" | "timestamp"]> = [
    ["processId", "string"],
    ["state", "string"],
    ["timestamp", "timestamp"]
  ];
  const issues = required.flatMap(([field, type]) => {
    const column = byId.get(fields[field]?.trim());
    if (!column) return [`Changelog ${field} column '${fields[field] || "unknown"}' was not found.`];
    return column.type === type
      ? []
      : [`Changelog ${field} column '${column.id}' must be ${type}; found ${column.type}.`];
  });
  if (fields.isDeleted) {
    const column = byId.get(fields.isDeleted.trim());
    if (!column) issues.push(`Changelog isDeleted column '${fields.isDeleted}' was not found.`);
    else if (column.type !== "boolean") {
      issues.push(`Changelog isDeleted column '${column.id}' must be boolean; found ${column.type}.`);
    }
  }
  return issues;
}

function isDatasetResource(resource: PlatformProjectResourceRecord): boolean {
  return !["data-pipeline", "runtime-machinery", "runtime-workshop", "runtime-logic"]
    .includes(resource.resourceType)
    && resource.kind !== "link";
}

function datasetColumns(resource: PlatformProjectResourceRecord): MachineryChangelogDatasetColumn[] {
  const metadata = resource.metadata ?? {};
  const candidates = [
    metadata.columns,
    recordValue(metadata.schema)?.columns,
    recordValue(metadata.datasetSchema)?.columns,
    recordValue(metadata.outputContract)?.columns
  ];
  for (const value of candidates) {
    if (!Array.isArray(value)) continue;
    const columns = value.flatMap((column) => normalizedDatasetColumn(column));
    if (columns.length) return [...new Map(columns.map((column) => [column.id, column])).values()];
  }
  return [];
}

function normalizedDatasetColumn(value: unknown): MachineryChangelogDatasetColumn[] {
  if (typeof value === "string" && value.trim()) {
    return [{ id: value.trim(), label: value.trim(), type: "unknown" }];
  }
  const record = recordValue(value);
  if (!record) return [];
  const id = stringValue(record.id) || stringValue(record.key) || stringValue(record.name);
  if (!id) return [];
  return [{
    id,
    label: stringValue(record.label) || stringValue(record.displayName) || id,
    type: datasetColumnType(stringValue(record.type) || stringValue(record.dataType))
  }];
}

function datasetColumnType(value: string): MachineryChangelogDatasetColumn["type"] {
  const normalized = normalize(value);
  if (["string", "str", "text", "varchar"].includes(normalized)) return "string";
  if (["timestamp", "datetime", "instant", "date"].includes(normalized)) return "timestamp";
  if (["boolean", "bool"].includes(normalized)) return "boolean";
  return "unknown";
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function logFields(objectType: OntologyObjectTypeDefinition): {
  fields: MachineryProcessLogBinding["fields"];
  issues: string[];
} {
  const fields = {} as MachineryProcessLogBinding["fields"];
  const issues: string[] = [];
  for (const contract of FIELD_CONTRACT) {
    const property = matchingProperty(objectType.properties, contract.aliases, contract.kind);
    if (property) fields[contract.field] = property.id;
    else if (contract.required) issues.push(`${contract.field}:${contract.kind}`);
  }
  return { fields, issues };
}

function matchingProperty(
  properties: OntologyPropertyDefinition[],
  aliases: string[],
  kind: "string" | "timestamp" | "boolean" | "number"
): OntologyPropertyDefinition | undefined {
  const candidates = new Map(properties
    .filter((property) => property.developmentStatus !== "deprecated" && propertyMatches(property, kind))
    .map((property) => [normalize(property.id), property]));
  return aliases.map((alias) => candidates.get(normalize(alias))).find(Boolean);
}

function propertyMatches(
  property: OntologyPropertyDefinition,
  kind: "string" | "timestamp" | "boolean" | "number"
): boolean {
  if (kind === "string") return property.type === "string" || property.type === "enum";
  if (kind === "timestamp") return property.type === "timestamp" || property.type === "datetime";
  if (kind === "boolean") return property.type === "boolean";
  return ["integer", "short", "byte", "long", "float", "double", "decimal", "number"].includes(property.type);
}

function isStringProperty(property: OntologyPropertyDefinition): boolean {
  return property.type === "string" || property.type === "enum";
}

function processLogLinkStatus(
  ontology: OntologyRegistryResponse,
  logObjectTypeId: string,
  processObjectTypeId: string
): "ready" | "missing" {
  return ontology.links.some((link) => link.implemented && (
    (link.from === logObjectTypeId && link.to === processObjectTypeId)
    || (link.to === logObjectTypeId && link.from === processObjectTypeId)
  )) ? "ready" : "missing";
}

export async function processLogPipelineStatus(
  projects: PlatformProjectService,
  context: MachineryProcessLogSetupContext,
  ontology: OntologyRegistryResponse,
  logObjectTypeId: string,
  sourceDatasetResourceId?: string
): Promise<"ready" | "pending" | "missing"> {
  const response = await projects.listResources(context.projectId, {
    limit: 500,
    status: "active",
    metadataKeys: ["pipelineWorkspace", "pipelineDeployment", "pipelineBuildSchedules"],
    ...context.projectAccess
  });
  const candidate = response.items.find((resource) =>
    resource.resourceType === "data-pipeline"
    && referencesObjectType(resource.metadata, logObjectTypeId)
  );
  if (!candidate) return "missing";

  const metadata = candidate.metadata ?? {};
  const workspace = recordValue(metadata.pipelineWorkspace);
  const deployment = recordValue(metadata.pipelineDeployment) ?? recordValue(workspace?.deployment);
  const deployed = deployment?.status === "succeeded"
    && Array.isArray(deployment.artifacts)
    && deployment.artifacts.some((artifact) =>
      referencesObjectType(artifact, logObjectTypeId)
    );
  const scheduleValue = metadata.pipelineBuildSchedules;
  const schedules = Array.isArray(scheduleValue) ? scheduleValue : [];
  const scheduled = schedules.some((schedule) => {
    const item = recordValue(schedule);
    if (!item || item.enabled === false || item.targetOutputId === undefined) return false;
    const trigger = recordValue(item.trigger);
    if (trigger?.kind !== "parent_update") return false;
    const parent = stringValue(trigger.parentResourceId);
    return Boolean(parent) && (!sourceDatasetResourceId || parent === sourceDatasetResourceId.trim());
  });
  const logObject = ontology.objectTypes.find((objectType) => objectType.id === logObjectTypeId);
  const indexReady = ontology.objectIndex?.status === "ready"
    && logObject?.objectCountStatus === "ready";
  return deployed && scheduled && indexReady ? "ready" : "pending";
}

function referencesObjectType(value: unknown, objectTypeId: string): boolean {
  if (typeof value === "string") return value === objectTypeId;
  if (Array.isArray(value)) return value.some((item) => referencesObjectType(item, objectTypeId));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, item]) =>
    (key === "objectTypeId" || key === "targetObjectTypeId") && item === objectTypeId
      ? true
      : referencesObjectType(item, objectTypeId)
  );
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}
