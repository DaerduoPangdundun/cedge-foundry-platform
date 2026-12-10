import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectRecord,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type {
  SimulationProjectScope,
  SimulationSnapshotReference
} from "#shared/simulation";
import type {
  PlatformObjectProviderRegistryScope,
  PlatformObjectService
} from "../../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformOntologyRegistryProvider } from "../../../ontology/registry/platform_ontology_registry.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import { scopePatch } from "../runtime/simulation_runtime_helpers.js";
import { simulationObjectSetAccess } from "../access/simulation_object_access.js";

export type OntologyResourceNetworkSnapshotDiagnosticSeverity = "error" | "warning";

export interface OntologyResourceNetworkSnapshotDiagnostic {
  code: string;
  message: string;
  objectTypeId?: string;
  recordId?: string;
  severity: OntologyResourceNetworkSnapshotDiagnosticSeverity;
}

export type OntologyResourceNetworkInventory = Record<string, number>;

export interface OntologyResourceNetworkActivityDraft {
  capacity: number;
  id: string;
  inputs?: OntologyResourceNetworkInventory;
  label?: string;
  outputs?: OntologyResourceNetworkInventory;
}

export interface OntologyResourceNetworkDemandDraft {
  amount: number;
  amountSchedule?: number[];
  id: string;
  priority?: number;
  resourceId: string;
}

export interface OntologyResourceNetworkRegionDraft {
  activities: OntologyResourceNetworkActivityDraft[];
  demands: OntologyResourceNetworkDemandDraft[];
  id: string;
  initialInventory: OntologyResourceNetworkInventory;
  label?: string;
}

export interface OntologyResourceNetworkRouteDraft {
  capacity: number;
  capacitySchedule?: number[];
  fromRegionId: string;
  id: string;
  lossRate?: number;
  resourceId: string;
  toRegionId: string;
}

export interface OntologyResourceNetworkRegionalScenarioDraft {
  kind: "resource_network_regional_scenario";
  regions: OntologyResourceNetworkRegionDraft[];
  routes: OntologyResourceNetworkRouteDraft[];
}

export interface OntologyResourceNetworkRecordMapping {
  objectTypeIds: string[];
}

export interface OntologyResourceNetworkRegionMapping extends OntologyResourceNetworkRecordMapping {
  activitiesProperty?: string;
  idProperty?: string;
  inventoryProperty?: string;
  labelProperty?: string;
}

export interface OntologyResourceNetworkRouteMapping extends OntologyResourceNetworkRecordMapping {
  capacityProperty?: string;
  capacityScheduleProperty?: string;
  fromRegionIdProperty?: string;
  idProperty?: string;
  lossRateProperty?: string;
  resourceIdProperty?: string;
  toRegionIdProperty?: string;
}

export interface OntologyResourceNetworkDemandMapping extends OntologyResourceNetworkRecordMapping {
  amountProperty?: string;
  amountScheduleProperty?: string;
  idProperty?: string;
  priorityProperty?: string;
  regionIdProperty?: string;
  resourceIdProperty?: string;
}

export interface OntologyResourceNetworkSnapshotMapping {
  demands: OntologyResourceNetworkDemandMapping;
  regions: OntologyResourceNetworkRegionMapping;
  routes: OntologyResourceNetworkRouteMapping;
}

export interface OntologyResourceNetworkSnapshotSummary {
  demandCount: number;
  ignoredRecordCount: number;
  regionCount: number;
  routeCount: number;
  sourceObjectCount: number;
}

export interface OntologyResourceNetworkSnapshotDraft {
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[];
  kind: "ontology_resource_network_snapshot_draft";
  lineage: {
    membershipVersion?: string;
    objectIdsTotal?: number;
    objectTypeId?: string;
    savedAt?: string;
    sourceObjectSetId: string;
    updatedAt?: string;
  };
  ontologyVersion: string;
  scenario: OntologyResourceNetworkRegionalScenarioDraft;
  sourceSavedObjectSetId: string;
  summary: OntologyResourceNetworkSnapshotSummary;
}

export type OntologyResourceNetworkSnapshotReadinessStatus = "blocked" | "ready";

export interface OntologyResourceNetworkSnapshotReadiness {
  errorCount: number;
  reasons: string[];
  status: OntologyResourceNetworkSnapshotReadinessStatus;
  summary: OntologyResourceNetworkSnapshotSummary;
  warningCount: number;
}

export interface OntologyResourceNetworkSnapshotAdapterInput {
  mapping: OntologyResourceNetworkSnapshotMapping;
  ontology: OntologyRegistryResponse;
  savedObjectSet: PlatformSavedObjectSetResponse;
}

export interface OntologyResourceNetworkSnapshotMaterializeInput {
  mapping: OntologyResourceNetworkSnapshotMapping;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  registryScope?: PlatformObjectProviderRegistryScope;
  savedObjectSetId: string;
  scope?: SimulationProjectScope;
}

export interface OntologyResourceNetworkSnapshotMaterializerOptions {
  access?: PlatformObjectSetAccessRequest;
  objectIdsLimit?: number;
  objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  ontology: Pick<PlatformOntologyRegistryProvider, "registry">;
}

export interface OntologyResourceNetworkSnapshotReferenceInput {
  actor?: string;
  draft: OntologyResourceNetworkSnapshotDraft;
  frozenAt?: string;
  runId?: string;
  scenarioId?: string;
  scope?: SimulationProjectScope;
  snapshotId?: string;
}

const DEFAULT_REGION_PROPERTIES = {
  activities: "activities",
  id: "regionId",
  inventory: "initialInventory",
  label: "label"
};

const DEFAULT_ROUTE_PROPERTIES = {
  capacity: "capacity",
  capacitySchedule: "capacitySchedule",
  fromRegionId: "fromRegionId",
  id: "routeId",
  lossRate: "lossRate",
  resourceId: "resourceId",
  toRegionId: "toRegionId"
};

const DEFAULT_DEMAND_PROPERTIES = {
  amount: "amount",
  amountSchedule: "amountSchedule",
  id: "demandId",
  priority: "priority",
  regionId: "regionId",
  resourceId: "resourceId"
};

export function buildOntologyResourceNetworkSnapshotDraft(
  input: OntologyResourceNetworkSnapshotAdapterInput
): OntologyResourceNetworkSnapshotDraft {
  const diagnostics: OntologyResourceNetworkSnapshotDiagnostic[] = [];
  validateMappedObjectTypes(input.ontology, input.mapping, diagnostics);

  const records = input.savedObjectSet.records;
  const scenario = compileScenario(records, input.mapping, diagnostics);

  return {
    diagnostics,
    kind: "ontology_resource_network_snapshot_draft",
    lineage: {
      membershipVersion: input.savedObjectSet.objectSet.membershipVersion,
      objectIdsTotal: input.savedObjectSet.objectSet.objectIdsTotal,
      objectTypeId: input.savedObjectSet.objectSet.objectTypeId,
      savedAt: input.savedObjectSet.objectSet.savedAt,
      sourceObjectSetId: input.savedObjectSet.objectSet.sourceObjectSetId,
      updatedAt: input.savedObjectSet.objectSet.updatedAt
    },
    ontologyVersion: input.ontology.version,
    scenario,
    sourceSavedObjectSetId: input.savedObjectSet.objectSet.objectSetId,
    summary: {
      demandCount: scenario.regions.reduce((total, region) => total + region.demands.length, 0),
      ignoredRecordCount: ignoredRecordCount(records, input.mapping),
      regionCount: scenario.regions.length,
      routeCount: scenario.routes.length,
      sourceObjectCount: records.length
    }
  };
}

export async function materializeOntologyResourceNetworkSnapshotDraft(
  input: OntologyResourceNetworkSnapshotMaterializeInput,
  options: OntologyResourceNetworkSnapshotMaterializerOptions
): Promise<OntologyResourceNetworkSnapshotDraft> {
  if (!options.objects.getSavedObjectSet) {
    throw new SimulationServiceError("ontology resource network snapshot adapter requires getSavedObjectSet", 503);
  }
  if (!input.savedObjectSetId.trim()) {
    throw new SimulationServiceError("ontology resource network snapshot adapter requires savedObjectSetId", 400);
  }

  const savedObjectSet = await options.objects.getSavedObjectSet(
    input.savedObjectSetId,
    simulationObjectSetAccess({
      requestAccess: input.objectSetAccess,
      defaultAccess: options.access,
      scope: input.scope,
      mode: input.objectSetAccess?.mode ?? options.access?.mode ?? "use"
    }),
    { objectIdsLimit: boundedObjectIdsLimit(options.objectIdsLimit) }
  );
  if (!savedObjectSet) {
    throw new SimulationServiceError("saved object set not found", 404);
  }
  if (savedObjectSet.access && !savedObjectSet.access.ok) {
    throw new SimulationServiceError(savedObjectSet.access.reason ?? "saved object set access denied", 403);
  }

  return buildOntologyResourceNetworkSnapshotDraft({
    mapping: input.mapping,
    ontology: options.ontology.registry(input.registryScope ?? registryScopeForResourceNetworkDraft(input.scope)),
    savedObjectSet
  });
}

export function ontologyResourceNetworkSnapshotReferenceFromDraft(
  input: OntologyResourceNetworkSnapshotReferenceInput
): SimulationSnapshotReference {
  const scoped = scopePatch(input.scope);
  const diagnosticCounts = input.draft.diagnostics.reduce(
    (counts, diagnostic) => ({
      errors: counts.errors + (diagnostic.severity === "error" ? 1 : 0),
      warnings: counts.warnings + (diagnostic.severity === "warning" ? 1 : 0)
    }),
    { errors: 0, warnings: 0 }
  );
  const diagnosticCodes = [...new Set(input.draft.diagnostics.map((diagnostic) => diagnostic.code))].sort();
  const lineage = {
    source: "ontology_resource_network_snapshot_draft",
    sourceObjectSetId: input.draft.lineage.sourceObjectSetId,
    savedObjectSetId: input.draft.sourceSavedObjectSetId,
    membershipVersion: input.draft.lineage.membershipVersion,
    objectTypeId: input.draft.lineage.objectTypeId,
    objectIdsTotal: input.draft.lineage.objectIdsTotal,
    savedAt: input.draft.lineage.savedAt,
    updatedAt: input.draft.lineage.updatedAt,
    scenarioKind: input.draft.scenario.kind,
    summary: { ...input.draft.summary },
    diagnosticCount: input.draft.diagnostics.length,
    diagnosticErrorCount: diagnosticCounts.errors,
    diagnosticWarningCount: diagnosticCounts.warnings,
    ...(diagnosticCodes.length ? { diagnosticCodes } : {}),
    ...(input.actor ? { generatedBy: input.actor } : {}),
    ...(input.scenarioId ? { scenarioId: input.scenarioId } : {}),
    ...(input.runId ? { runId: input.runId } : {}),
    ...(Object.keys(scoped).length ? { scope: scoped } : {})
  };

  return {
    ...(input.snapshotId ?? input.runId
      ? { snapshotId: input.snapshotId ?? snapshotIdForResourceNetworkDraft(input.draft, input.runId!) }
      : {}),
    sourceSavedObjectSetId: input.draft.sourceSavedObjectSetId,
    objectCount: input.draft.summary.sourceObjectCount,
    ontologyVersion: input.draft.ontologyVersion,
    ...(input.frozenAt ? { frozenAt: input.frozenAt } : {}),
    lineage
  };
}

function snapshotIdForResourceNetworkDraft(
  draft: OntologyResourceNetworkSnapshotDraft,
  runId: string
): string {
  return `ontology-resource-network-snapshot:${runId}:${draft.lineage.membershipVersion ?? draft.sourceSavedObjectSetId}`;
}

export function evaluateOntologyResourceNetworkSnapshotReadiness(
  draft: OntologyResourceNetworkSnapshotDraft
): OntologyResourceNetworkSnapshotReadiness {
  const errorCount = draft.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const warningCount = draft.diagnostics.filter((diagnostic) => diagnostic.severity === "warning").length;
  const reasons = [
    ...(errorCount > 0 ? ["diagnostic_errors"] : []),
    ...(draft.summary.regionCount === 0 ? ["no_regions"] : [])
  ];
  return {
    errorCount,
    reasons,
    status: reasons.length > 0 ? "blocked" : "ready",
    summary: { ...draft.summary },
    warningCount
  };
}

function compileScenario(
  records: PlatformObjectRecord[],
  mapping: OntologyResourceNetworkSnapshotMapping,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): OntologyResourceNetworkRegionalScenarioDraft {
  const regionTypeIds = new Set(mapping.regions.objectTypeIds);
  const routeTypeIds = new Set(mapping.routes.objectTypeIds);
  const demandTypeIds = new Set(mapping.demands.objectTypeIds);
  const regions = records
    .filter((record) => regionTypeIds.has(record.objectTypeId))
    .map((record) => regionFromRecord(record, mapping.regions, diagnostics));
  const regionIds = new Set(regions.map((region) => region.id));
  const demandsByRegion = new Map<string, OntologyResourceNetworkDemandDraft[]>();

  for (const record of records.filter((candidate) => demandTypeIds.has(candidate.objectTypeId))) {
    const demand = demandFromRecord(record, mapping.demands, regionIds, diagnostics);
    if (!demand) continue;
    const existing = demandsByRegion.get(demand.regionId) ?? [];
    existing.push(demand.demand);
    demandsByRegion.set(demand.regionId, existing);
  }

  return {
    kind: "resource_network_regional_scenario",
    regions: regions.map((region) => ({
      ...region,
      demands: demandsByRegion.get(region.id) ?? []
    })),
    routes: records
      .filter((record) => routeTypeIds.has(record.objectTypeId))
      .map((record) => routeFromRecord(record, mapping.routes, regionIds, diagnostics))
      .filter((route): route is OntologyResourceNetworkRouteDraft => route !== null)
  };
}

function validateMappedObjectTypes(
  ontology: OntologyRegistryResponse,
  mapping: OntologyResourceNetworkSnapshotMapping,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): void {
  const knownObjectTypeIds = new Set(ontology.objectTypes.map((objectType) => objectType.id));
  for (const objectTypeId of [
    ...mapping.regions.objectTypeIds,
    ...mapping.routes.objectTypeIds,
    ...mapping.demands.objectTypeIds
  ]) {
    if (!knownObjectTypeIds.has(objectTypeId)) {
      diagnostics.push({
        code: "missing_mapped_object_type",
        message: `Mapped object type '${objectTypeId}' is not present in ontology registry '${ontology.version}'.`,
        objectTypeId,
        severity: "error"
      });
    }
  }
}

function regionFromRecord(
  record: PlatformObjectRecord,
  mapping: OntologyResourceNetworkRegionMapping,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): OntologyResourceNetworkRegionDraft {
  const id = textProperty(record, mapping.idProperty ?? DEFAULT_REGION_PROPERTIES.id) ?? record.objectId;
  return {
    activities: activitiesProperty(record, mapping.activitiesProperty ?? DEFAULT_REGION_PROPERTIES.activities, diagnostics),
    demands: [],
    id,
    initialInventory: inventoryProperty(record, mapping.inventoryProperty ?? DEFAULT_REGION_PROPERTIES.inventory, diagnostics),
    label: textProperty(record, mapping.labelProperty ?? DEFAULT_REGION_PROPERTIES.label) ?? record.displayName
  };
}

function routeFromRecord(
  record: PlatformObjectRecord,
  mapping: OntologyResourceNetworkRouteMapping,
  regionIds: Set<string>,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): OntologyResourceNetworkRouteDraft | null {
  const fromRegionId = textProperty(record, mapping.fromRegionIdProperty ?? DEFAULT_ROUTE_PROPERTIES.fromRegionId);
  const toRegionId = textProperty(record, mapping.toRegionIdProperty ?? DEFAULT_ROUTE_PROPERTIES.toRegionId);
  const resourceId = textProperty(record, mapping.resourceIdProperty ?? DEFAULT_ROUTE_PROPERTIES.resourceId);
  const capacity = nonNegativeNumberProperty(record, mapping.capacityProperty ?? DEFAULT_ROUTE_PROPERTIES.capacity);

  if (!fromRegionId || !toRegionId || !resourceId || capacity === null) {
    diagnostics.push(recordError(record, "invalid_route_record", "Route record is missing fromRegionId, toRegionId, resourceId, or capacity."));
    return null;
  }
  if (!regionIds.has(fromRegionId) || !regionIds.has(toRegionId)) {
    diagnostics.push(recordError(
      record,
      "route_region_not_found",
      `Route '${record.objectId}' references unknown region '${!regionIds.has(fromRegionId) ? fromRegionId : toRegionId}'.`
    ));
    return null;
  }

  return {
    capacity,
    ...optionalNumberArray("capacitySchedule", nonNegativeNumberArrayProperty(record, mapping.capacityScheduleProperty ?? DEFAULT_ROUTE_PROPERTIES.capacitySchedule, diagnostics)),
    fromRegionId,
    id: textProperty(record, mapping.idProperty ?? DEFAULT_ROUTE_PROPERTIES.id) ?? record.objectId,
    ...optionalNumber("lossRate", nonNegativeNumberProperty(record, mapping.lossRateProperty ?? DEFAULT_ROUTE_PROPERTIES.lossRate)),
    resourceId,
    toRegionId
  };
}

function demandFromRecord(
  record: PlatformObjectRecord,
  mapping: OntologyResourceNetworkDemandMapping,
  regionIds: Set<string>,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): { demand: OntologyResourceNetworkDemandDraft; regionId: string } | null {
  const regionId = textProperty(record, mapping.regionIdProperty ?? DEFAULT_DEMAND_PROPERTIES.regionId);
  const resourceId = textProperty(record, mapping.resourceIdProperty ?? DEFAULT_DEMAND_PROPERTIES.resourceId);
  const amount = nonNegativeNumberProperty(record, mapping.amountProperty ?? DEFAULT_DEMAND_PROPERTIES.amount);

  if (!regionId || !resourceId || amount === null) {
    diagnostics.push(recordError(record, "invalid_demand_record", "Demand record is missing regionId, resourceId, or amount."));
    return null;
  }
  if (!regionIds.has(regionId)) {
    diagnostics.push(recordError(record, "demand_region_not_found", `Demand '${record.objectId}' references unknown region '${regionId}'.`));
    return null;
  }

  return {
    demand: {
      amount,
      ...optionalNumberArray("amountSchedule", nonNegativeNumberArrayProperty(record, mapping.amountScheduleProperty ?? DEFAULT_DEMAND_PROPERTIES.amountSchedule, diagnostics)),
      id: textProperty(record, mapping.idProperty ?? DEFAULT_DEMAND_PROPERTIES.id) ?? record.objectId,
      ...optionalNumber("priority", nonNegativeNumberProperty(record, mapping.priorityProperty ?? DEFAULT_DEMAND_PROPERTIES.priority)),
      resourceId
    },
    regionId
  };
}

function activitiesProperty(
  record: PlatformObjectRecord,
  propertyId: string,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): OntologyResourceNetworkActivityDraft[] {
  const value = record.properties[propertyId];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    diagnostics.push(recordWarning(record, "invalid_region_activities", `Region '${record.objectId}' activities property '${propertyId}' is not an array.`));
    return [];
  }
  return value
    .map((item, index) => activityFromValue(item, record, propertyId, index, diagnostics))
    .filter((activity): activity is OntologyResourceNetworkActivityDraft => activity !== null);
}

function activityFromValue(
  value: unknown,
  record: PlatformObjectRecord,
  propertyId: string,
  index: number,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): OntologyResourceNetworkActivityDraft | null {
  if (!isPlainObject(value)) {
    diagnostics.push(recordWarning(record, "invalid_region_activity", `Region '${record.objectId}' activities property '${propertyId}' item ${index} is not an object.`));
    return null;
  }
  const id = textValue(value.id);
  const capacity = nonNegativeNumberValue(value.capacity);
  if (!id || capacity === null) {
    diagnostics.push(recordWarning(record, "invalid_region_activity", `Region '${record.objectId}' activities property '${propertyId}' item ${index} is missing id or capacity.`));
    return null;
  }
  return {
    capacity,
    id,
    ...optionalInventory("inputs", inventoryValue(value.inputs)),
    ...optionalText("label", textValue(value.label)),
    ...optionalInventory("outputs", inventoryValue(value.outputs))
  };
}

function inventoryProperty(
  record: PlatformObjectRecord,
  propertyId: string,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): OntologyResourceNetworkInventory {
  const value = record.properties[propertyId];
  if (value === undefined) return {};
  const inventory = inventoryValue(value);
  if (inventory === null) {
    diagnostics.push(recordWarning(record, "invalid_region_inventory", `Region '${record.objectId}' inventory property '${propertyId}' is not a numeric object.`));
    return {};
  }
  return inventory;
}

function inventoryValue(value: unknown): OntologyResourceNetworkInventory | null {
  if (!isPlainObject(value)) return null;
  return Object.entries(value).reduce<OntologyResourceNetworkInventory>((inventory, [resourceId, amount]) => {
    const numericAmount = nonNegativeNumberValue(amount);
    if (numericAmount !== null) {
      inventory[resourceId] = numericAmount;
    }
    return inventory;
  }, {});
}

function ignoredRecordCount(
  records: PlatformObjectRecord[],
  mapping: OntologyResourceNetworkSnapshotMapping
): number {
  const mappedObjectTypeIds = new Set([
    ...mapping.regions.objectTypeIds,
    ...mapping.routes.objectTypeIds,
    ...mapping.demands.objectTypeIds
  ]);
  return records.filter((record) => !mappedObjectTypeIds.has(record.objectTypeId)).length;
}

function registryScopeForResourceNetworkDraft(
  scope: SimulationProjectScope | undefined
): PlatformObjectProviderRegistryScope {
  const scoped = scopePatch(scope);
  return {
    ...(scoped.projectId ? { projectId: scoped.projectId, scope: "project" as const } : { scope: "global" as const }),
    ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
    ...(scoped.resourceType ? { resourceType: scoped.resourceType } : {})
  };
}

function boundedObjectIdsLimit(value: number | undefined): number {
  if (value === undefined) return 100;
  if (!Number.isInteger(value) || value <= 0) {
    throw new SimulationServiceError("objectIdsLimit must be a positive integer", 400);
  }
  return Math.min(value, 500);
}

function textProperty(record: PlatformObjectRecord, propertyId: string): string | undefined {
  return textValue(record.properties[propertyId]);
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function nonNegativeNumberProperty(record: PlatformObjectRecord, propertyId: string): number | null {
  return nonNegativeNumberValue(record.properties[propertyId]);
}

function nonNegativeNumberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function nonNegativeNumberArrayProperty(
  record: PlatformObjectRecord,
  propertyId: string,
  diagnostics: OntologyResourceNetworkSnapshotDiagnostic[]
): number[] | undefined {
  const value = record.properties[propertyId];
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    diagnostics.push(recordWarning(record, "invalid_number_schedule", `Record '${record.objectId}' schedule property '${propertyId}' is not an array.`));
    return undefined;
  }
  return value
    .map(nonNegativeNumberValue)
    .filter((amount): amount is number => amount !== null);
}

function recordError(record: PlatformObjectRecord, code: string, message: string): OntologyResourceNetworkSnapshotDiagnostic {
  return {
    code,
    message,
    objectTypeId: record.objectTypeId,
    recordId: record.objectId,
    severity: "error"
  };
}

function recordWarning(record: PlatformObjectRecord, code: string, message: string): OntologyResourceNetworkSnapshotDiagnostic {
  return {
    code,
    message,
    objectTypeId: record.objectTypeId,
    recordId: record.objectId,
    severity: "warning"
  };
}

function optionalText<T extends string>(key: T, value: string | undefined): Partial<Record<T, string>> {
  return value ? { [key]: value } as Partial<Record<T, string>> : {};
}

function optionalNumber<T extends string>(key: T, value: number | null): Partial<Record<T, number>> {
  return value !== null ? { [key]: value } as Partial<Record<T, number>> : {};
}

function optionalNumberArray<T extends string>(key: T, value: number[] | undefined): Partial<Record<T, number[]>> {
  return value ? { [key]: value } as Partial<Record<T, number[]>> : {};
}

function optionalInventory<T extends string>(
  key: T,
  value: OntologyResourceNetworkInventory | null
): Partial<Record<T, OntologyResourceNetworkInventory>> {
  return value ? { [key]: value } as Partial<Record<T, OntologyResourceNetworkInventory>> : {};
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
