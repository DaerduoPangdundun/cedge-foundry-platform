import type {
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelinePreviewColumn,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type {
  DataConnectionSecurityMarkings,
  DataConnectionSourcePreviewResponse
} from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import {
  createMaritimeMappingBlueprintKindHandlers,
  type MaritimeParsedMappingBlueprint
} from "../mapping-blueprint-kinds/maritime_mapping_blueprint.js";
import {
  createWeatherForecastMappingBlueprintKindHandler,
  type WeatherForecastParsedMappingBlueprint
} from "../mapping-blueprint-kinds/weather_forecast_mapping_blueprint.js";
import {
  createOceansXVesselSnapshotMappingBlueprintKindHandler,
  type OceansXVesselSnapshotParsedMappingBlueprint
} from "../mapping-blueprint-kinds/oceansx_vessel_snapshot_mapping_blueprint.js";
import {
  createGeoBoundaryMappingBlueprintKindHandler,
  type GeoBoundaryParsedMappingBlueprint
} from "../mapping-blueprint-kinds/geo_boundary_mapping_blueprint.js";
import {
  createEngineeringCostCadTakeoffMappingBlueprintKindHandler,
  type EngineeringCostCadTakeoffParsedMappingBlueprint
} from "../mapping-blueprint-kinds/engineering_cost_cad_takeoff_mapping_blueprint.js";
import {
  createCadDrawingEvidenceMappingBlueprintKindHandler,
  type CadDrawingEvidenceParsedMappingBlueprint
} from "../mapping-blueprint-kinds/cad_drawing_evidence_mapping_blueprint.js";

type JsonRecord = Record<string, unknown>;
type MaterializationError = Error & { status?: number };
type GovernedSourceMaterialization = {
  preview: DataConnectionSourcePreviewResponse;
  snapshotIds: string[];
  activeViewTransactionIds: string[];
};

type StationInput = {
  sourceId: string;
  metric: string;
  expectedReadingType: string;
  expectedUnit: string;
  outputName: string;
  ontologyOutput: {
    objectTypeId: string;
    objectTypeName: string;
    objectTypePluralName: string;
    primaryKeyColumnKey: "weatherObservationId";
  };
  dataClass: "public" | "licensed";
  requiredSourceMarkings: string[];
};

type MonthlyInput = {
  sourceId: string;
  metricType: string;
  scopeDescription: string;
  sourceUrl: string;
  licence: string;
  valueMappings: Record<string, string>;
  outputName: string;
};

type ParsedMappingBlueprint =
  | { kind: "station_observation"; inputs: StationInput[]; maxAgeMinutes: number }
  | { kind: "monthly_port_statistic"; inputs: MonthlyInput[]; maxAgeMinutes: number }
  | WeatherForecastParsedMappingBlueprint
  | OceansXVesselSnapshotParsedMappingBlueprint
  | GeoBoundaryParsedMappingBlueprint
  | EngineeringCostCadTakeoffParsedMappingBlueprint
  | CadDrawingEvidenceParsedMappingBlueprint
  | MaritimeParsedMappingBlueprint;

type MappingBlueprintInput = ParsedMappingBlueprint["inputs"][number];
type MappingBlueprintMaterializationContext = {
  preview: NonNullable<Awaited<ReturnType<NonNullable<DataConnectionService["syncPreview"]>>>>;
  syncId: string;
  workspace: PipelineWorkspaceState;
  maxAgeMinutes: number;
  now: string;
  materialization: GovernedSourceMaterialization;
};

type MappingBlueprintKindHandler = {
  kind: ParsedMappingBlueprint["kind"];
  requiresCompleteGovernedMirror:
    | boolean
    | ((contract: ParsedMappingBlueprint) => boolean);
  parse(root: JsonRecord, draft: PipelineMappingBlueprintDraft, workspace: PipelineWorkspaceState): ParsedMappingBlueprint;
  materialize(input: MappingBlueprintInput, context: MappingBlueprintMaterializationContext): PipelineLocalOutputRecord[];
};

function defineMappingBlueprintKindHandler<Contract extends ParsedMappingBlueprint>(handler: {
  kind: Contract["kind"];
  requiresCompleteGovernedMirror:
    | boolean
    | ((contract: Contract) => boolean);
  parse(root: JsonRecord, draft: PipelineMappingBlueprintDraft, workspace: PipelineWorkspaceState): Contract;
  materialize(input: Contract["inputs"][number], context: MappingBlueprintMaterializationContext): PipelineLocalOutputRecord[];
}): MappingBlueprintKindHandler {
  return handler as unknown as MappingBlueprintKindHandler;
}

const OUTPUT_FIELDS: Array<{ key: string; label: string; type: string }> = [
  { key: "weatherObservationId", label: "Weather observation ID", type: "String" },
  { key: "areaName", label: "Area name", type: "String" },
  { key: "observationType", label: "Observation type", type: "String" },
  { key: "validFrom", label: "Valid from", type: "Timestamp" },
  { key: "validTo", label: "Valid to", type: "Timestamp" },
  { key: "forecast", label: "Forecast", type: "String" },
  { key: "windSpeedKnots", label: "Wind speed (kn)", type: "Double" },
  { key: "windDirectionDegrees", label: "Wind direction (deg)", type: "Double" },
  { key: "airTemperatureCelsius", label: "Air temperature (C)", type: "Double" },
  { key: "visibilityMeters", label: "Visibility (m)", type: "Double" },
  { key: "rainfallMm", label: "Rainfall (mm)", type: "Double" },
  { key: "lightningRisk", label: "Lightning risk", type: "String" },
  { key: "riskLevel", label: "Risk level", type: "String" },
  { key: "longitude", label: "Longitude", type: "Double" },
  { key: "latitude", label: "Latitude", type: "Double" },
  { key: "dataClass", label: "Data class", type: "String" },
  { key: "sourceId", label: "Source ID", type: "String" },
  { key: "sourceUpdatedAt", label: "Source updated at", type: "Timestamp" }
];

const MONTHLY_OUTPUT_FIELDS: Array<{ key: string; label: string; type: string }> = [
  { key: "statisticId", label: "Statistic ID", type: "String" },
  { key: "periodLabel", label: "Period", type: "String" },
  { key: "periodStart", label: "Period start", type: "Timestamp" },
  { key: "metricType", label: "Metric type", type: "String" },
  { key: "dimensionType", label: "Dimension type", type: "String" },
  { key: "dimensionValue", label: "Dimension value", type: "String" },
  { key: "numberOfVessels", label: "Number of vessels", type: "Double" },
  { key: "numberOfVesselCalls", label: "Number of vessel calls", type: "Double" },
  { key: "grossTonnage", label: "Gross tonnage", type: "Double" },
  { key: "containerThroughput", label: "Container throughput (source value)", type: "Double" },
  { key: "bunkerSales", label: "Bunker sales (source value)", type: "Double" },
  { key: "sourceRowId", label: "Source row ID", type: "Double" },
  { key: "scopeDescription", label: "Scope description", type: "String" },
  { key: "dataClass", label: "Data class", type: "String" },
  { key: "sourceId", label: "Source ID", type: "String" },
  { key: "sourceUrl", label: "Source URL", type: "String" },
  { key: "licence", label: "Licence", type: "String" },
  { key: "sourceUpdatedAt", label: "Source synchronized at", type: "Timestamp" }
];

const PIPELINE_MAPPING_BLUEPRINT_KIND_REGISTRY = createMappingBlueprintKindRegistry([
  defineMappingBlueprintKindHandler<Extract<ParsedMappingBlueprint, { kind: "station_observation" }>>({
    kind: "station_observation",
    requiresCompleteGovernedMirror: (contract) =>
      contract.inputs.some((input) => input.dataClass === "licensed"),
    parse(_root, draft, workspace) {
      return { kind: "station_observation", ...parseStationBlueprint(draft, workspace) };
    },
    materialize(input, context) {
      return [outputFromStationPreview(
        input, context.preview, context.syncId, context.workspace, context.maxAgeMinutes,
        context.now, context.materialization
      )];
    }
  }),
  defineMappingBlueprintKindHandler<Extract<ParsedMappingBlueprint, { kind: "monthly_port_statistic" }>>({
    kind: "monthly_port_statistic",
    requiresCompleteGovernedMirror: false,
    parse: parseMonthlyPortStatisticBlueprint,
    materialize(input, context) {
      return [outputFromMonthlyPreview(
        input, context.preview, context.syncId, context.workspace, context.maxAgeMinutes,
        context.now, context.materialization
      )];
    }
  }),
  createWeatherForecastMappingBlueprintKindHandler({
    materializationError,
    record,
    array,
    string,
    finiteNumber,
    safeId
  }) as unknown as MappingBlueprintKindHandler,
  createOceansXVesselSnapshotMappingBlueprintKindHandler({
    materializationError,
    record,
    array,
    string,
    finiteNumber,
    safeId
  }) as unknown as MappingBlueprintKindHandler,
  createGeoBoundaryMappingBlueprintKindHandler({
    materializationError,
    record,
    array,
    string,
    finiteNumber,
    safeId
  }) as unknown as MappingBlueprintKindHandler,
  createEngineeringCostCadTakeoffMappingBlueprintKindHandler({
    materializationError,
    record,
    array,
    string,
    finiteNumber,
    safeId
  }) as unknown as MappingBlueprintKindHandler,
  createCadDrawingEvidenceMappingBlueprintKindHandler({
    materializationError,
    record,
    array,
    string
  }) as unknown as MappingBlueprintKindHandler,
  ...createMaritimeMappingBlueprintKindHandlers({
    materializationError,
    record,
    array,
    string,
    finiteNumber,
    safeId,
    mergeCompatibleSecurity
  }).map((handler) => handler as unknown as MappingBlueprintKindHandler)
]);

function createMappingBlueprintKindRegistry(
  handlers: readonly MappingBlueprintKindHandler[]
): ReadonlyMap<string, MappingBlueprintKindHandler> {
  const registry = new Map<string, MappingBlueprintKindHandler>();
  for (const handler of handlers) {
    if (registry.has(handler.kind)) {
      throw new Error(`duplicate pipeline mapping blueprint kind registration: ${handler.kind}`);
    }
    registry.set(handler.kind, handler);
  }
  return registry;
}

function materializationError(message: string, status = 422): MaterializationError {
  const error = new Error(message) as MaterializationError;
  error.status = status;
  return error;
}

export async function materializePipelineMappingBlueprint(
  dataConnection: DataConnectionService,
  workspace: PipelineWorkspaceState,
  draftId: string,
  scope: DataConnectionProjectScope,
  now = new Date().toISOString()
): Promise<PipelineWorkspaceState> {
  const draft = workspace.mappingBlueprints?.find((candidate) => candidate.id === draftId);
  if (!draft) throw materializationError(`pipeline mapping blueprint ${draftId} was not found`, 404);
  const contract = parseMappingBlueprint(draft, workspace);
  const handler = PIPELINE_MAPPING_BLUEPRINT_KIND_REGISTRY.get(contract.kind)!;
  const registry = await dataConnection.registry(scope);
  const outputs: PipelineLocalOutputRecord[] = [];
  const snapshotIds: string[] = [];
  const activeViewTransactionIds: string[] = [];
  const materializedDataConnectionInputs = new Map<string, Set<string>>();
  const requiresCompleteGovernedMirror = typeof handler.requiresCompleteGovernedMirror === "function"
    ? handler.requiresCompleteGovernedMirror(contract)
    : handler.requiresCompleteGovernedMirror;

  for (const input of contract.inputs) {
    if (!registry.sources.some((source) => source.id === input.sourceId)) {
      throw materializationError(`pipeline mapping source ${input.sourceId} is not present in the scoped project registry`);
    }
    const requestedSyncId = "syncId" in input && typeof input.syncId === "string" ? input.syncId : undefined;
    const syncs = registry.syncs.filter((sync) => sync.sourceId === input.sourceId
      && (!requestedSyncId || sync.id === requestedSyncId || sync.connectorSyncId === requestedSyncId));
    if (syncs.length !== 1) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} must have exactly one scoped sync; found ${syncs.length}`
      );
    }
    const sync = syncs[0];
    const syncIds = materializedDataConnectionInputs.get(input.sourceId) ?? new Set<string>();
    syncIds.add(sync.id);
    materializedDataConnectionInputs.set(input.sourceId, syncIds);
    const materialization = await completeGovernedSourceMaterialization(
      dataConnection,
      input.sourceId,
      sync.id,
      scope,
      requiresCompleteGovernedMirror,
      "targetObjectTypeId" in input && typeof input.targetObjectTypeId === "string"
        ? input.targetObjectTypeId
        : undefined
    );
    const { preview } = materialization;
    snapshotIds.push(...materialization.snapshotIds);
    activeViewTransactionIds.push(...materialization.activeViewTransactionIds);
    outputs.push(...handler.materialize(input, {
      preview, syncId: sync.id, workspace, maxAgeMinutes: contract.maxAgeMinutes, now, materialization
    }));
  }

  const outputIds = new Set(outputs.map((output) => output.id));
  const outputNames = new Set(outputs.map((output) => output.targetName));
  const dataConnectionInputs = mergeDataConnectionInputs(
    workspace.dataConnectionInputs,
    [...materializedDataConnectionInputs].map(([sourceId, syncIds]) => ({
      sourceId,
      syncIds: [...syncIds].sort(),
    })),
  );
  return {
    ...workspace,
    layout: { ...workspace.layout, pipelineStarted: true, localDeploymentStatus: "dirty" },
    dataConnectionInputs,
    localOutputs: [
      ...workspace.localOutputs.filter((output) => !outputIds.has(output.id) && !outputNames.has(output.targetName)),
      ...outputs
    ],
    mappingBlueprints: (workspace.mappingBlueprints ?? []).map((candidate): PipelineMappingBlueprintDraft =>
      candidate.id === draft.id
        ? {
            ...candidate,
            status: "materialized",
            materializedAt: now,
            materializedOutputIds: outputs.map((output) => output.id),
            snapshotIds: [...new Set(snapshotIds)],
            activeViewTransactionIds: [...new Set(activeViewTransactionIds)]
          }
        : candidate)
  };
}

function mergeDataConnectionInputs(
  current: PipelineWorkspaceState["dataConnectionInputs"],
  additions: NonNullable<PipelineWorkspaceState["dataConnectionInputs"]>,
): NonNullable<PipelineWorkspaceState["dataConnectionInputs"]> {
  const merged = new Map<string, Set<string>>();
  for (const input of current ?? []) {
    const sourceId = input.sourceId.trim();
    if (!sourceId) continue;
    const syncIds = merged.get(sourceId) ?? new Set<string>();
    for (const syncId of input.syncIds) {
      const normalized = syncId.trim();
      if (normalized) syncIds.add(normalized);
    }
    merged.set(sourceId, syncIds);
  }
  for (const input of additions) {
    const sourceId = input.sourceId.trim();
    if (!sourceId) continue;
    const syncIds = merged.get(sourceId) ?? new Set<string>();
    for (const syncId of input.syncIds) {
      const normalized = syncId.trim();
      if (normalized) syncIds.add(normalized);
    }
    merged.set(sourceId, syncIds);
  }
  return [...merged]
    .map(([sourceId, syncIds]) => ({
      sourceId,
      syncIds: [...syncIds].sort(),
    }))
    .sort((left, right) => left.sourceId.localeCompare(right.sourceId));
}

async function completeGovernedSourceMaterialization(
  dataConnection: DataConnectionService,
  sourceId: string,
  syncId: string,
  scope: DataConnectionProjectScope,
  requireMirrorProof = false,
  targetObjectTypeId?: string
): Promise<GovernedSourceMaterialization> {
  if (!dataConnection.syncPreview) {
    throw materializationError("pipeline mapping materialization requires Data Connection sync snapshot preview", 503);
  }
  let preview = await dataConnection.syncPreview(syncId, { limit: 1_000, transactionType: "snapshot" }, scope);
  const hasActionablePreview = Boolean(preview?.ok && preview.provenance.actionable
    && preview.provenance.provider === "connector_snapshot" && preview.provenance.snapshotId);
  if (preview && preview.rowCount < preview.rows.length) {
    throw materializationError(`pipeline mapping source ${sourceId} reported an invalid snapshot row count`);
  }
  if (hasActionablePreview && preview && preview.rowCount === preview.rows.length && !requireMirrorProof) {
    return {
      preview,
      snapshotIds: [preview.provenance.snapshotId!],
      activeViewTransactionIds: []
    };
  }
  if (!dataConnection.listSourceMirrors || !dataConnection.queryGovernedDataset) {
    if (!hasActionablePreview || !preview) {
      throw materializationError(`pipeline mapping source ${sourceId} has no actionable governed snapshot`);
    }
    throw materializationError(
      `pipeline mapping source ${sourceId} snapshot preview is incomplete: ${preview.rows.length}/${preview.rowCount} rows; complete governed mirror reads are unavailable`,
      503
    );
  }

  const mirrorResponse = await dataConnection.listSourceMirrors(1_000, { ...scope, sourceId });
  const mirrors = mirrorResponse.items.filter((mirror) => mirror.sourceId === sourceId
    && (!targetObjectTypeId || mirror.targetObjectTypeId === targetObjectTypeId));
  if (mirrors.length !== 1) {
    throw materializationError(`pipeline mapping source ${sourceId} must have exactly one governed mirror; found ${mirrors.length}`);
  }
  const mirror = mirrors[0]!;
  if (mirror.status !== "healthy" || !mirror.targetDatasetId || !mirror.lastSuccessfulRunId) {
    throw materializationError(`pipeline mapping source ${sourceId} governed mirror is not healthy and committed`);
  }
  const expectedRowCount = hasActionablePreview && preview
    ? preview.rowCount
    : mirror.rowsMirrored;
  if (typeof expectedRowCount !== "number" || !Number.isSafeInteger(expectedRowCount) || expectedRowCount < 0) {
    throw materializationError(`pipeline mapping source ${sourceId} governed mirror has no authoritative row count`);
  }
  if (typeof mirror.rowsMirrored === "number" && mirror.rowsMirrored !== expectedRowCount) {
    throw materializationError(
      `pipeline mapping source ${sourceId} mirror/snapshot row count mismatch: ${mirror.rowsMirrored}/${expectedRowCount}`
    );
  }

  const rowPayloads: JsonRecord[] = [];
  const rowIds = new Set<string>();
  const cursorIds = new Set<string>();
  const security: Array<DataConnectionSecurityMarkings | undefined> = [preview?.provenance.security, mirror.security];
  let cursor: { updatedAt: string; rowId: string } | undefined;
  let activeViewTransactionId: string | undefined;
  let activeViewRowCount: number | undefined;
  for (let pageNumber = 1; pageNumber <= 200; pageNumber += 1) {
    const page = await dataConnection.queryGovernedDataset(1_000, {
      ...scope,
      mirrorId: mirror.mirrorId,
      sourceId,
      targetDatasetId: mirror.targetDatasetId,
      ...(mirror.targetObjectTypeId ? { targetObjectTypeId: mirror.targetObjectTypeId } : {}),
      active: true,
      ...(cursor ? { cursor } : {})
    });
    if (!page.ok || page.governance.health.status !== "healthy"
      || page.summary.mirrors !== 1 || page.summary.staleMirrors !== 0
      || page.summary.pendingSchemaReviews !== 0) {
      throw materializationError(`pipeline mapping source ${sourceId} governed dataset is not healthy and publication-ready`);
    }
    const kernelRead = page.storage.kernelRead;
    const activeView = page.storage.activeView;
    if (!kernelRead || kernelRead.status !== "ready" || kernelRead.recommendedAction !== "serve_current_view"
      || !activeView?.transactionId || !Number.isSafeInteger(activeView.rowCount)) {
      throw materializationError(`pipeline mapping source ${sourceId} has no ready Dataset Kernel active-view proof`);
    }
    if (activeView.dataset.datasetId !== mirror.targetDatasetId) {
      throw materializationError(`pipeline mapping source ${sourceId} active-view dataset identity does not match its governed mirror`);
    }
    if (activeViewTransactionId && activeViewTransactionId !== activeView.transactionId) {
      throw materializationError(`pipeline mapping source ${sourceId} active-view changed during materialization`);
    }
    if (activeViewRowCount !== undefined && activeViewRowCount !== activeView.rowCount) {
      throw materializationError(`pipeline mapping source ${sourceId} active-view row count changed during materialization`);
    }
    activeViewTransactionId = activeView.transactionId;
    activeViewRowCount = activeView.rowCount;

    for (const row of page.items) {
      if (!row.active || row.mirrorId !== mirror.mirrorId || row.sourceId !== sourceId
        || row.targetDatasetId !== mirror.targetDatasetId
        || (mirror.targetObjectTypeId && row.targetObjectTypeId !== mirror.targetObjectTypeId)) {
        throw materializationError(`pipeline mapping source ${sourceId} governed dataset returned a row outside the mirror contract`);
      }
      if (rowIds.has(row.rowId)) {
        throw materializationError(`pipeline mapping source ${sourceId} governed dataset returned duplicate row ${row.rowId}`);
      }
      rowIds.add(row.rowId);
      security.push(row.security);
      rowPayloads.push(row.payload);
    }

    if (!page.page.nextCursor) break;
    const cursorId = `${page.page.nextCursor.updatedAt}:${page.page.nextCursor.rowId}`;
    if (cursorIds.has(cursorId)) {
      throw materializationError(`pipeline mapping source ${sourceId} governed dataset pagination cursor repeated`);
    }
    cursorIds.add(cursorId);
    cursor = page.page.nextCursor;
    if (pageNumber === 200) {
      throw materializationError(`pipeline mapping source ${sourceId} governed dataset exceeds the bounded materialization contract`);
    }
  }

  if (!activeViewTransactionId || activeViewRowCount !== expectedRowCount || rowPayloads.length !== expectedRowCount) {
    throw materializationError(
      `pipeline mapping source ${sourceId} governed mirror is incomplete: ${rowPayloads.length}/${expectedRowCount} rows`
    );
  }
  const fields = hasActionablePreview && preview
    ? preview.fields
    : [...new Set(rowPayloads.flatMap((payload) => Object.keys(payload)))].map((name) => ({
        name,
        type: "STRING",
        origin: "governed Dataset Kernel active view",
        linked: 1
      }));
  if (!fields.length) {
    throw materializationError(`pipeline mapping source ${sourceId} governed mirror contains no fields`);
  }
  const rows = rowPayloads.map((payload) => fields.map((field) => materializedCell(payload[field.name])));
  const mergedSecurity = mergeCompatibleSecurity(`pipeline mapping source ${sourceId}`, security);
  const snapshotId = hasActionablePreview && preview
    ? preview.provenance.snapshotId
    : mirror.lastSuccessfulRunId;
  if (!snapshotId) {
    throw materializationError(`pipeline mapping source ${sourceId} governed mirror has no snapshot identity`);
  }
  if (!preview || !hasActionablePreview) {
    const sampledAt = mirror.lastSuccessfulRunAt ?? mirror.updatedAt;
    preview = {
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: new Date().toISOString(),
      sourceId,
      sourceName: mirror.sourceName,
      sampledAt,
      fields,
      rows,
      rowCount: rows.length,
      masked: true,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId,
        syncIds: [syncId],
        ontologyDataSources: [],
        ...(mergedSecurity ? { security: mergedSecurity } : {}),
        diagnostics: [
          `Recovered complete mapping input from governed mirror ${mirror.mirrorId} because the streaming artifact is reference-backed.`
        ]
      }
    };
  }
  return {
    preview: {
      ...preview,
      rows,
      rowCount: rows.length,
      provenance: {
        ...preview.provenance,
        ...(mergedSecurity ? { security: mergedSecurity } : {}),
        diagnostics: [
          ...(preview.provenance.diagnostics ?? []),
          `Read ${rows.length} row(s) from governed mirror ${mirror.mirrorId}.`,
          `Validated Dataset Kernel active-view transaction ${activeViewTransactionId}.`
        ]
      }
    },
    snapshotIds: [snapshotId],
    activeViewTransactionIds: [activeViewTransactionId]
  };
}

function materializedCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return JSON.stringify(value);
}

function mergeCompatibleSecurity(
  label: string,
  values: Array<DataConnectionSecurityMarkings | undefined>
): DataConnectionSecurityMarkings | undefined {
  const policies = [...new Set(values.map((value) => value?.policyId).filter((value): value is string => Boolean(value)))];
  if (policies.length > 1) throw materializationError(`${label} has conflicting security policies`);
  const markings = [...new Set(values.flatMap((value) => value?.markings ?? []))];
  if (!policies.length && !markings.length) return undefined;
  return { ...(policies[0] ? { policyId: policies[0] } : {}), markings };
}

function outputFromMonthlyPreview(
  input: MonthlyInput,
  preview: Awaited<ReturnType<NonNullable<DataConnectionService["syncPreview"]>>>,
  syncId: string,
  workspace: PipelineWorkspaceState,
  maxAgeMinutes: number,
  now: string,
  materialization: GovernedSourceMaterialization
): PipelineLocalOutputRecord {
  if (!preview) throw materializationError(`pipeline mapping source ${input.sourceId} preview disappeared`);
  const indexes = new Map(preview.fields.map((field, index) => [field.name, index]));
  const requiredFields = ["_id", "month", ...Object.values(input.valueMappings)];
  const missing = requiredFields.filter((field) => !indexes.has(field));
  if (missing.length) throw materializationError(`pipeline mapping source ${input.sourceId} is missing fields: ${missing.join(", ")}`);
  if (!preview.rows.length) throw materializationError(`pipeline mapping source ${input.sourceId} snapshot contains no rows`);
  if (preview.rowCount !== preview.rows.length) {
    throw materializationError(`pipeline mapping source ${input.sourceId} snapshot preview is incomplete: ${preview.rows.length}/${preview.rowCount} rows`);
  }
  const sourceValue = (row: string[], field: string) => row[indexes.get(field)!] ?? "";
  const outputIndexes = new Map(MONTHLY_OUTPUT_FIELDS.map((field, index) => [field.key, index]));
  const rows = preview.rows.map((row, rowIndex) => {
    const sourceRowId = sourceValue(row, "_id");
    const month = sourceValue(row, "month");
    if (!sourceRowId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw materializationError(`pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has invalid _id or month`);
    }
    const target = Array<string>(MONTHLY_OUTPUT_FIELDS.length).fill("");
    const set = (field: string, value: string) => { target[outputIndexes.get(field)!] = value; };
    set("statisticId", `${input.sourceId}:${sourceRowId}`);
    set("periodLabel", month);
    set("periodStart", `${month}-01T00:00:00.000Z`);
    set("metricType", input.metricType);
    set("dimensionType", "scope");
    set("dimensionValue", input.scopeDescription);
    set("sourceRowId", sourceRowId);
    set("scopeDescription", input.scopeDescription);
    set("dataClass", "public");
    set("sourceId", input.sourceId);
    set("sourceUrl", input.sourceUrl);
    set("licence", input.licence);
    set("sourceUpdatedAt", preview.sampledAt || preview.generatedAt);
    for (const [targetField, sourceField] of Object.entries(input.valueMappings)) {
      const value = sourceValue(row, sourceField);
      if (!value.trim() || !Number.isFinite(Number(value))) {
        throw materializationError(`pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has invalid ${sourceField}`);
      }
      set(targetField, value);
    }
    return target;
  });
  if (new Set(rows.map((row) => row[0])).size !== rows.length) {
    throw materializationError(`pipeline mapping source ${input.sourceId} produced duplicate PortTrafficStatistic primary keys`);
  }
  const columns: PipelinePreviewColumn[] = MONTHLY_OUTPUT_FIELDS.map((field) => ({ ...field, sourceId: input.sourceId }));
  return {
    id: `local-output:mapping:${safeId(input.sourceId)}`,
    sourceNodeId: `sync:${syncId}`,
    targetName: input.outputName,
    createdAt: now,
    preview: {
      kind: "tabular", fileName: `${input.outputName}.json`, sizeBytes: new TextEncoder().encode(JSON.stringify(rows)).byteLength,
      columns, rows, rowCount: rows.length, datasetName: input.outputName,
      datasetReference: {
        datasetId: input.outputName, name: input.outputName, sourceId: input.sourceId,
        projectId: workspace.projectBinding.projectId, resourceId: workspace.projectBinding.resourceId,
        resourceType: workspace.projectBinding.resourceType,
        schema: columns.map((column) => ({ id: column.key, label: column.label, type: column.type === "Double" ? "double" : column.type === "Timestamp" ? "timestamp" : "string", required: ["statisticId", "periodLabel", "periodStart", "metricType", "dataClass", "sourceId", "sourceUrl", "licence", "sourceUpdatedAt"].includes(column.key) }))
      }
    },
    ontologyOutput: {
      objectTypeId: "PortTrafficStatistic", objectTypeName: "Port traffic statistic", objectTypePluralName: "Port traffic statistics",
      primaryKeyColumnKey: "statisticId",
      fields: MONTHLY_OUTPUT_FIELDS.map((field) => ({ columnKey: field.key, displayName: field.label, type: field.type, ...(field.key === "statisticId" ? { primaryKey: true } : {}) }))
    },
    governance: { dataClass: "public", requiredForDeploy: true, freshness: { timestampColumnKey: "sourceUpdatedAt", maxAgeMinutes } },
    materializationProvenance: {
      provider: "governed_mapping_blueprint", sourceIds: [input.sourceId], syncIds: [syncId], snapshotIds: materialization.snapshotIds,
      activeViewTransactionIds: materialization.activeViewTransactionIds,
      security: preview.provenance.security ?? { markings: [] },
      diagnostics: [`Mapped ${rows.length} official monthly row(s) without unit conversion.`, `Validated fields ${requiredFields.join(", ")}.`]
    }
  };
}

function parseMappingBlueprint(
  draft: PipelineMappingBlueprintDraft,
  workspace: PipelineWorkspaceState
): ParsedMappingBlueprint {
  let parsed: unknown;
  try { parsed = JSON.parse(draft.sourceJson); } catch { throw materializationError(`pipeline mapping blueprint ${draft.id} contains invalid JSON`); }
  const root = record(parsed, "mapping blueprint");
  if (!Number.isSafeInteger(root.schemaVersion) || typeof root.mappingKind !== "string") {
    throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported schema or mapping kind`);
  }
  const handler = PIPELINE_MAPPING_BLUEPRINT_KIND_REGISTRY.get(root.mappingKind);
  if (!handler) throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported schema or mapping kind`);
  return handler.parse(root, draft, workspace);
}

function parseMonthlyPortStatisticBlueprint(
  root: JsonRecord,
  draft: PipelineMappingBlueprintDraft,
  workspace: PipelineWorkspaceState
): Extract<ParsedMappingBlueprint, { kind: "monthly_port_statistic" }> {
  if (root.projectId !== workspace.projectBinding.projectId || root.pipelineId !== workspace.projectBinding.resourceId) {
    throw materializationError(`pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`, 403);
  }
  if (root.dataClass !== "public" || "union" in root) throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsafe data class or a union plan unsupported by this materializer`);
  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxAgeMinutes = finiteNumber(freshness.maxSourceAgeMinutes, "maxSourceAgeMinutes");
  if (maxAgeMinutes < 1 || maxAgeMinutes > 129_600 || freshness.timestampField !== "sourceUpdatedAt" || freshness.onStale !== "block_production_publish") {
    throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid freshness policy`);
  }
  const outputs = array(root.outputs, "outputs").map((value) => record(value, "output"));
  const outputBySource = new Map(outputs.map((output) => [string(output.sourceId, "output.sourceId"), output]));
  const inputs = array(root.inputs, "inputs").map((value): MonthlyInput => {
    const input = record(value, "input");
    const sourceId = string(input.sourceId, "input.sourceId");
    const output = outputBySource.get(sourceId);
    if (!output || output.deploymentStatus !== "prepared_not_deployed") throw materializationError(`pipeline mapping source ${sourceId} is missing a prepared output`);
    const mappings = record(input.valueMappings, "input.valueMappings");
    const valueMappings: Record<string, string> = {};
    for (const [target, source] of Object.entries(mappings)) {
      if (!["numberOfVessels", "grossTonnage", "containerThroughput", "bunkerSales"].includes(target)) throw materializationError(`pipeline mapping target ${target} is unsupported`);
      valueMappings[target] = string(source, `input.valueMappings.${target}`);
    }
    if (!Object.keys(valueMappings).length) throw materializationError(`pipeline mapping source ${sourceId} has no value mappings`);
    return { sourceId, metricType: string(input.metricType, "input.metricType"), scopeDescription: string(input.scopeDescription, "input.scopeDescription"), sourceUrl: string(input.sourceUrl, "input.sourceUrl"), licence: string(input.licence, "input.licence"), valueMappings, outputName: string(output.outputName, "output.outputName") };
  });
  if (inputs.length !== outputs.length || new Set(inputs.map((input) => input.sourceId)).size !== inputs.length) throw materializationError("pipeline mapping blueprint must have one unique output per input");
  return { kind: "monthly_port_statistic", inputs, maxAgeMinutes };
}

function outputFromStationPreview(
  input: StationInput,
  preview: Awaited<ReturnType<NonNullable<DataConnectionService["syncPreview"]>>>,
  syncId: string,
  workspace: PipelineWorkspaceState,
  maxAgeMinutes: number,
  now: string,
  materialization: GovernedSourceMaterialization
): PipelineLocalOutputRecord {
  if (!preview) throw materializationError(`pipeline mapping source ${input.sourceId} preview disappeared`);
  const sourceMarkings = preview.provenance.security?.markings ?? [];
  const missingSourceMarkings = input.requiredSourceMarkings.filter((marking) => !sourceMarkings.includes(marking));
  if (missingSourceMarkings.length) {
    throw materializationError(
      `pipeline mapping source ${input.sourceId} is missing required security markings: ${missingSourceMarkings.join(", ")}`
    );
  }
  const requiredFields = ["stationId", "stationName", "latitude", "longitude", "observedAt", "readingType", "readingUnit", "value"];
  const indexes = new Map(preview.fields.map((field, index) => [field.name, index]));
  const missing = requiredFields.filter((field) => !indexes.has(field));
  if (missing.length) throw materializationError(`pipeline mapping source ${input.sourceId} is missing fields: ${missing.join(", ")}`);
  if (!preview.rows.length) throw materializationError(`pipeline mapping source ${input.sourceId} snapshot contains no rows`);
  if (preview.rowCount !== preview.rows.length) {
    throw materializationError(
      `pipeline mapping source ${input.sourceId} snapshot preview is incomplete: ${preview.rows.length}/${preview.rowCount} rows`
    );
  }
  const sourceValue = (row: string[], field: string) => row[indexes.get(field)!] ?? "";
  const outputIndexes = new Map(OUTPUT_FIELDS.map((field, index) => [field.key, index]));
  const rows = preview.rows.map((row, rowIndex) => {
    const readingType = sourceValue(row, "readingType");
    const readingUnit = sourceValue(row, "readingUnit");
    if (readingType !== input.expectedReadingType || readingUnit !== input.expectedUnit) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} contract mismatch: ${readingType}/${readingUnit}`
      );
    }
    const stationId = sourceValue(row, "stationId");
    const observedAt = sourceValue(row, "observedAt");
    const stationName = sourceValue(row, "stationName");
    const latitude = sourceValue(row, "latitude");
    const longitude = sourceValue(row, "longitude");
    const metricValue = sourceValue(row, "value");
    if (!stationId || !stationName || !Number.isFinite(Date.parse(observedAt))) {
      throw materializationError(`pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has invalid station identity or observedAt`);
    }
    if (![latitude, longitude, metricValue].every((value) => value.trim() !== "" && Number.isFinite(Number(value)))) {
      throw materializationError(`pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has a non-numeric coordinate or reading`);
    }
    const target = Array<string>(OUTPUT_FIELDS.length).fill("");
    const set = (field: string, value: string) => { target[outputIndexes.get(field)!] = value; };
    set("weatherObservationId", `${input.sourceId}:${stationId}:${observedAt}`);
    set("areaName", stationName);
    set("observationType", readingType);
    set("validFrom", observedAt);
    set("longitude", longitude);
    set("latitude", latitude);
    set("dataClass", input.dataClass);
    set("sourceId", input.sourceId);
    set("sourceUpdatedAt", observedAt);
    set(input.metric, metricValue);
    return target;
  });
  const primaryKeyIndex = OUTPUT_FIELDS.findIndex((field) => field.key === "weatherObservationId");
  if (new Set(rows.map((row) => row[primaryKeyIndex])).size !== rows.length) {
    throw materializationError(`pipeline mapping source ${input.sourceId} produced duplicate WeatherObservation primary keys`);
  }
  const columns: PipelinePreviewColumn[] = OUTPUT_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    type: field.type,
    sourceId: input.sourceId
  }));
  const outputId = `local-output:mapping:${safeId(input.sourceId)}`;
  return {
    id: outputId,
    sourceNodeId: `sync:${syncId}`,
    targetName: input.outputName,
    createdAt: now,
    preview: {
      kind: "tabular",
      fileName: `${input.outputName}.json`,
      sizeBytes: new TextEncoder().encode(JSON.stringify(rows)).byteLength,
      columns,
      rows,
      rowCount: rows.length,
      datasetName: input.outputName,
      datasetReference: {
        datasetId: input.outputName,
        name: input.outputName,
        sourceId: input.sourceId,
        projectId: workspace.projectBinding.projectId,
        resourceId: workspace.projectBinding.resourceId,
        resourceType: workspace.projectBinding.resourceType,
        schema: columns.map((column) => ({
          id: column.key,
          label: column.label,
          type: column.type === "Double" ? "double" : column.type === "Timestamp" ? "timestamp" : "string",
          required: ["weatherObservationId", "areaName", "observationType", "validFrom", "dataClass", "sourceId", "sourceUpdatedAt"].includes(column.key)
        }))
      }
    },
    ontologyOutput: {
      objectTypeId: input.ontologyOutput.objectTypeId,
      objectTypeName: input.ontologyOutput.objectTypeName,
      objectTypePluralName: input.ontologyOutput.objectTypePluralName,
      primaryKeyColumnKey: "weatherObservationId",
      fields: OUTPUT_FIELDS.map((field) => ({
        columnKey: field.key,
        displayName: field.label,
        type: field.type,
        ...(field.key === "weatherObservationId" ? { primaryKey: true } : {})
      }))
    },
    governance: {
      dataClass: input.dataClass,
      requiredForDeploy: true,
      freshness: { timestampColumnKey: "validFrom", maxAgeMinutes }
    },
    materializationProvenance: {
      provider: "governed_mapping_blueprint",
      sourceIds: [input.sourceId],
      syncIds: [syncId],
      snapshotIds: materialization.snapshotIds,
      activeViewTransactionIds: materialization.activeViewTransactionIds,
      security: preview.provenance.security ?? { markings: [] },
      diagnostics: [
        `Mapped ${rows.length} station observation row(s) from governed snapshot ${preview.provenance.snapshotId}.`,
        `Validated reading contract ${input.expectedReadingType}/${input.expectedUnit}.`
      ]
    }
  };
}

function parseStationBlueprint(
  draft: PipelineMappingBlueprintDraft,
  workspace: PipelineWorkspaceState
): { inputs: StationInput[]; maxAgeMinutes: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(draft.sourceJson);
  } catch {
    throw materializationError(`pipeline mapping blueprint ${draft.id} contains invalid JSON`);
  }
  const root = record(parsed, "mapping blueprint");
  if (root.schemaVersion !== 1 || root.mappingKind !== "station_observation") {
    throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported schema or mapping kind`);
  }
  if (root.projectId !== workspace.projectBinding.projectId || root.pipelineId !== workspace.projectBinding.resourceId) {
    throw materializationError(`pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`, 403);
  }
  const dataClass = string(root.dataClass, "dataClass");
  if (!["public", "licensed"].includes(dataClass) || "union" in root) {
    throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsafe data class or a union plan unsupported by this materializer`);
  }
  const requiredSourceMarkings = root.requiredSourceMarkings === undefined
    ? []
    : array(root.requiredSourceMarkings, "requiredSourceMarkings")
      .map((value) => string(value, "requiredSourceMarkings[]"));
  if (new Set(requiredSourceMarkings).size !== requiredSourceMarkings.length
    || (dataClass === "licensed" && !requiredSourceMarkings.includes("licensed"))) {
    throw materializationError(
      `pipeline mapping blueprint ${draft.id} has an invalid required Source marking contract`
    );
  }
  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxAgeMinutes = finiteNumber(freshness.maxObservationAgeMinutes, "maxObservationAgeMinutes");
  if (maxAgeMinutes < 1 || maxAgeMinutes > 43_200 || freshness.timestampField !== "observedAt"
    || freshness.onStale !== "block_production_publish") {
    throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid freshness policy`);
  }
  const outputs = array(root.outputs, "outputs").map((value) => record(value, "output"));
  const outputBySource = new Map(outputs.map((output) => [string(output.sourceId, "output.sourceId"), output]));
  const outputContract = record(root.outputContract, "outputContract");
  const defaultOntologyOutput = outputContract.ontologyOutput === undefined
    ? null
    : record(outputContract.ontologyOutput, "outputContract.ontologyOutput");
  if (defaultOntologyOutput && defaultOntologyOutput.primaryKeyColumnKey !== "weatherObservationId") {
    throw materializationError(
      "station observation mapping must use weatherObservationId as its primary key"
    );
  }
  const metricMappings = record(record(root.normalization, "normalization").metricMappings, "metricMappings");
  const inputs = array(root.inputs, "inputs").map((value): StationInput => {
    const input = record(value, "input");
    const sourceId = string(input.sourceId, "input.sourceId");
    const metric = string(input.metric, "input.metric");
    const output = outputBySource.get(sourceId);
    if (!output || output.deploymentStatus !== "prepared_not_deployed") {
      throw materializationError(`pipeline mapping source ${sourceId} is missing a prepared output`);
    }
    const ontologyOutput = output.ontologyOutput === undefined
      ? defaultOntologyOutput
      : record(output.ontologyOutput, `output.ontologyOutput`);
    if (!ontologyOutput) {
      throw materializationError(
        `pipeline mapping source ${sourceId} must declare its ontologyOutput; no generic object-type fallback is configured`
      );
    }
    if (ontologyOutput.primaryKeyColumnKey !== "weatherObservationId") {
      throw materializationError(
        `pipeline mapping source ${sourceId} must target weatherObservationId as its primary key`
      );
    }
    const mapping = record(metricMappings[sourceId], `metricMappings.${sourceId}`);
    if (mapping[metric] !== "value") throw materializationError(`pipeline mapping source ${sourceId} does not map value to ${metric}`);
    if (!OUTPUT_FIELDS.some((field) => field.key === metric)) throw materializationError(`pipeline mapping metric ${metric} is unsupported`);
    return {
      sourceId,
      metric,
      expectedReadingType: string(input.expectedReadingType, "input.expectedReadingType"),
      expectedUnit: string(input.expectedUnit, "input.expectedUnit"),
      outputName: string(output.outputName, "output.outputName"),
      ontologyOutput: {
        objectTypeId: string(ontologyOutput.objectTypeId, "output.ontologyOutput.objectTypeId"),
        objectTypeName: string(ontologyOutput.objectTypeName, "output.ontologyOutput.objectTypeName"),
        objectTypePluralName: string(
          ontologyOutput.objectTypePluralName,
          "output.ontologyOutput.objectTypePluralName"
        ),
        primaryKeyColumnKey: "weatherObservationId"
      },
      dataClass: dataClass as "public" | "licensed",
      requiredSourceMarkings
    };
  });
  if (inputs.length !== outputs.length || new Set(inputs.map((input) => input.sourceId)).size !== inputs.length) {
    throw materializationError("pipeline mapping blueprint must have one unique output per input");
  }
  return { inputs, maxAgeMinutes };
}

function record(value: unknown, label: string): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw materializationError(`${label} must be an object`);
  return value as JsonRecord;
}

function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) throw materializationError(`${label} must be a non-empty array`);
  return value;
}

function string(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw materializationError(`${label} must be a non-empty string`);
  return value.trim();
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw materializationError(`${label} must be a finite number`);
  return value;
}

function safeId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
