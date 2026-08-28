import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectRecord } from "#shared/objects";
import type {
  SimulationResourceNetworkActivity,
  SimulationResourceNetworkDemand,
  SimulationResourceNetworkInventory
} from "./simulationResourceNetworkKernel";
import type {
  SimulationResourceNetworkRegionalScenario,
  SimulationResourceNetworkRegion,
  SimulationResourceNetworkRegionRoute
} from "./simulationResourceNetworkRegion";

export type SimulationResourceNetworkOntologyAdapterDiagnosticSeverity = "error" | "warning";

export interface SimulationResourceNetworkOntologyAdapterDiagnostic {
  code: string;
  message: string;
  objectTypeId?: string;
  recordId?: string;
  severity: SimulationResourceNetworkOntologyAdapterDiagnosticSeverity;
}

export interface SimulationResourceNetworkOntologyRecordMapping {
  objectTypeIds: string[];
}

export interface SimulationResourceNetworkOntologyRegionMapping extends SimulationResourceNetworkOntologyRecordMapping {
  activitiesProperty?: string;
  idProperty?: string;
  inventoryProperty?: string;
  labelProperty?: string;
}

export interface SimulationResourceNetworkOntologyRouteMapping extends SimulationResourceNetworkOntologyRecordMapping {
  capacityProperty?: string;
  capacityScheduleProperty?: string;
  fromRegionIdProperty?: string;
  idProperty?: string;
  lossRateProperty?: string;
  resourceIdProperty?: string;
  toRegionIdProperty?: string;
}

export interface SimulationResourceNetworkOntologyDemandMapping extends SimulationResourceNetworkOntologyRecordMapping {
  amountProperty?: string;
  amountScheduleProperty?: string;
  idProperty?: string;
  priorityProperty?: string;
  regionIdProperty?: string;
  resourceIdProperty?: string;
}

export interface SimulationResourceNetworkOntologyAdapterMapping {
  demands: SimulationResourceNetworkOntologyDemandMapping;
  regions: SimulationResourceNetworkOntologyRegionMapping;
  routes: SimulationResourceNetworkOntologyRouteMapping;
}

export interface SimulationResourceNetworkOntologyAdapterSummary {
  demandCount: number;
  ignoredRecordCount: number;
  regionCount: number;
  routeCount: number;
}

export interface SimulationResourceNetworkOntologyAdapterResult {
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[];
  scenario: SimulationResourceNetworkRegionalScenario;
  summary: SimulationResourceNetworkOntologyAdapterSummary;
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

export function compileSimulationResourceNetworkRegionalScenarioFromOntologyRecords(
  ontology: OntologyRegistryResponse,
  records: PlatformObjectRecord[],
  mapping: SimulationResourceNetworkOntologyAdapterMapping
): SimulationResourceNetworkOntologyAdapterResult {
  const diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[] = [];
  validateMappedObjectTypes(ontology, mapping, diagnostics);

  const regionTypeIds = new Set(mapping.regions.objectTypeIds);
  const routeTypeIds = new Set(mapping.routes.objectTypeIds);
  const demandTypeIds = new Set(mapping.demands.objectTypeIds);

  const regionRecords = records.filter((record) => regionTypeIds.has(record.objectTypeId));
  const routeRecords = records.filter((record) => routeTypeIds.has(record.objectTypeId));
  const demandRecords = records.filter((record) => demandTypeIds.has(record.objectTypeId));
  const mappedRecordIds = new Set([
    ...regionRecords.map(recordKey),
    ...routeRecords.map(recordKey),
    ...demandRecords.map(recordKey)
  ]);

  const regions = regionRecords.map((record) => regionFromRecord(record, mapping.regions, diagnostics));
  const regionIds = new Set(regions.map((region) => region.id));
  const demandsByRegion = new Map<string, SimulationResourceNetworkDemand[]>();

  for (const record of demandRecords) {
    const demand = demandFromRecord(record, mapping.demands, regionIds, diagnostics);
    if (!demand) {
      continue;
    }
    const regionDemands = demandsByRegion.get(demand.regionId) ?? [];
    regionDemands.push(demand.demand);
    demandsByRegion.set(demand.regionId, regionDemands);
  }

  const scenarioRegions = regions.map((region) => ({
    ...region,
    demands: demandsByRegion.get(region.id) ?? region.demands
  }));

  const routes = routeRecords
    .map((record) => routeFromRecord(record, mapping.routes, regionIds, diagnostics))
    .filter((route): route is SimulationResourceNetworkRegionRoute => route !== null);

  return {
    diagnostics,
    scenario: {
      regions: scenarioRegions,
      routes
    },
    summary: {
      demandCount: scenarioRegions.reduce((total, region) => total + (region.demands?.length ?? 0), 0),
      ignoredRecordCount: records.filter((record) => !mappedRecordIds.has(recordKey(record))).length,
      regionCount: scenarioRegions.length,
      routeCount: routes.length
    }
  };
}

function validateMappedObjectTypes(
  ontology: OntologyRegistryResponse,
  mapping: SimulationResourceNetworkOntologyAdapterMapping,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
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
  mapping: SimulationResourceNetworkOntologyRegionMapping,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): SimulationResourceNetworkRegion {
  const id = textProperty(record, mapping.idProperty ?? DEFAULT_REGION_PROPERTIES.id) ?? record.objectId;
  return {
    activities: activitiesProperty(
      record,
      mapping.activitiesProperty ?? DEFAULT_REGION_PROPERTIES.activities,
      diagnostics
    ),
    demands: [],
    id,
    initialInventory: inventoryProperty(
      record,
      mapping.inventoryProperty ?? DEFAULT_REGION_PROPERTIES.inventory,
      diagnostics
    ),
    label: textProperty(record, mapping.labelProperty ?? DEFAULT_REGION_PROPERTIES.label) ?? record.displayName
  };
}

function routeFromRecord(
  record: PlatformObjectRecord,
  mapping: SimulationResourceNetworkOntologyRouteMapping,
  regionIds: Set<string>,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): SimulationResourceNetworkRegionRoute | null {
  const fromRegionId = textProperty(record, mapping.fromRegionIdProperty ?? DEFAULT_ROUTE_PROPERTIES.fromRegionId);
  const toRegionId = textProperty(record, mapping.toRegionIdProperty ?? DEFAULT_ROUTE_PROPERTIES.toRegionId);
  const resourceId = textProperty(record, mapping.resourceIdProperty ?? DEFAULT_ROUTE_PROPERTIES.resourceId);
  const capacity = nonNegativeNumberProperty(record, mapping.capacityProperty ?? DEFAULT_ROUTE_PROPERTIES.capacity);

  if (!fromRegionId || !toRegionId || !resourceId || capacity === null) {
    diagnostics.push({
      code: "invalid_route_record",
      message: "Route record is missing fromRegionId, toRegionId, resourceId, or capacity.",
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "error"
    });
    return null;
  }
  if (!regionIds.has(fromRegionId) || !regionIds.has(toRegionId)) {
    diagnostics.push({
      code: "route_region_not_found",
      message: `Route '${record.objectId}' references unknown region '${!regionIds.has(fromRegionId) ? fromRegionId : toRegionId}'.`,
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "error"
    });
    return null;
  }

  return compactRoute({
    capacity,
    capacitySchedule: nonNegativeNumberArrayProperty(
      record,
      mapping.capacityScheduleProperty ?? DEFAULT_ROUTE_PROPERTIES.capacitySchedule,
      diagnostics
    ),
    fromRegionId,
    id: textProperty(record, mapping.idProperty ?? DEFAULT_ROUTE_PROPERTIES.id) ?? record.objectId,
    lossRate: nonNegativeNumberProperty(record, mapping.lossRateProperty ?? DEFAULT_ROUTE_PROPERTIES.lossRate) ?? undefined,
    resourceId,
    toRegionId
  });
}

function demandFromRecord(
  record: PlatformObjectRecord,
  mapping: SimulationResourceNetworkOntologyDemandMapping,
  regionIds: Set<string>,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): { demand: SimulationResourceNetworkDemand; regionId: string } | null {
  const regionId = textProperty(record, mapping.regionIdProperty ?? DEFAULT_DEMAND_PROPERTIES.regionId);
  const resourceId = textProperty(record, mapping.resourceIdProperty ?? DEFAULT_DEMAND_PROPERTIES.resourceId);
  const amount = nonNegativeNumberProperty(record, mapping.amountProperty ?? DEFAULT_DEMAND_PROPERTIES.amount);

  if (!regionId || !resourceId || amount === null) {
    diagnostics.push({
      code: "invalid_demand_record",
      message: "Demand record is missing regionId, resourceId, or amount.",
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "error"
    });
    return null;
  }
  if (!regionIds.has(regionId)) {
    diagnostics.push({
      code: "demand_region_not_found",
      message: `Demand '${record.objectId}' references unknown region '${regionId}'.`,
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "error"
    });
    return null;
  }

  return {
    demand: compactDemand({
      amount,
      amountSchedule: nonNegativeNumberArrayProperty(
        record,
        mapping.amountScheduleProperty ?? DEFAULT_DEMAND_PROPERTIES.amountSchedule,
        diagnostics
      ),
      id: textProperty(record, mapping.idProperty ?? DEFAULT_DEMAND_PROPERTIES.id) ?? record.objectId,
      priority: nonNegativeNumberProperty(record, mapping.priorityProperty ?? DEFAULT_DEMAND_PROPERTIES.priority) ?? undefined,
      resourceId
    }),
    regionId
  };
}

function activitiesProperty(
  record: PlatformObjectRecord,
  propertyId: string,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): SimulationResourceNetworkActivity[] {
  const value = record.properties[propertyId];
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    diagnostics.push({
      code: "invalid_region_activities",
      message: `Region '${record.objectId}' activities property '${propertyId}' is not an array.`,
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "warning"
    });
    return [];
  }
  return value
    .map((item, index) => activityFromValue(item, record, propertyId, index, diagnostics))
    .filter((activity): activity is SimulationResourceNetworkActivity => activity !== null);
}

function activityFromValue(
  value: unknown,
  record: PlatformObjectRecord,
  propertyId: string,
  index: number,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): SimulationResourceNetworkActivity | null {
  if (!isPlainObject(value)) {
    diagnostics.push(invalidNestedValue(record, propertyId, index, "activity is not an object"));
    return null;
  }
  const id = textValue(value.id);
  const capacity = nonNegativeNumberValue(value.capacity);
  if (!id || capacity === null) {
    diagnostics.push(invalidNestedValue(record, propertyId, index, "activity is missing id or capacity"));
    return null;
  }
  return compactActivity({
    capacity,
    id,
    inputs: inventoryValue(value.inputs) ?? undefined,
    label: textValue(value.label),
    outputs: inventoryValue(value.outputs) ?? undefined
  });
}

function inventoryProperty(
  record: PlatformObjectRecord,
  propertyId: string,
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): SimulationResourceNetworkInventory {
  const value = record.properties[propertyId];
  if (value === undefined) {
    return {};
  }
  const inventory = inventoryValue(value);
  if (inventory === null) {
    diagnostics.push({
      code: "invalid_region_inventory",
      message: `Region '${record.objectId}' inventory property '${propertyId}' is not a numeric object.`,
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "warning"
    });
    return {};
  }
  return inventory;
}

function inventoryValue(value: unknown): SimulationResourceNetworkInventory | null {
  if (!isPlainObject(value)) {
    return null;
  }
  return Object.entries(value).reduce<SimulationResourceNetworkInventory>((inventory, [resourceId, amount]) => {
    const numericAmount = nonNegativeNumberValue(amount);
    if (numericAmount !== null) {
      inventory[resourceId] = numericAmount;
    }
    return inventory;
  }, {});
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
  diagnostics: SimulationResourceNetworkOntologyAdapterDiagnostic[]
): number[] | undefined {
  const value = record.properties[propertyId];
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    diagnostics.push({
      code: "invalid_number_schedule",
      message: `Record '${record.objectId}' schedule property '${propertyId}' is not an array.`,
      objectTypeId: record.objectTypeId,
      recordId: record.objectId,
      severity: "warning"
    });
    return undefined;
  }
  return value
    .map(nonNegativeNumberValue)
    .filter((amount): amount is number => amount !== null);
}

function compactActivity(activity: SimulationResourceNetworkActivity): SimulationResourceNetworkActivity {
  return {
    capacity: activity.capacity,
    id: activity.id,
    ...(activity.inputs ? { inputs: activity.inputs } : {}),
    ...(activity.label ? { label: activity.label } : {}),
    ...(activity.outputs ? { outputs: activity.outputs } : {})
  };
}

function compactDemand(demand: SimulationResourceNetworkDemand): SimulationResourceNetworkDemand {
  return {
    amount: demand.amount,
    ...(demand.amountSchedule ? { amountSchedule: demand.amountSchedule } : {}),
    id: demand.id,
    ...(demand.priority !== undefined ? { priority: demand.priority } : {}),
    resourceId: demand.resourceId
  };
}

function compactRoute(route: SimulationResourceNetworkRegionRoute): SimulationResourceNetworkRegionRoute {
  return {
    capacity: route.capacity,
    ...(route.capacitySchedule ? { capacitySchedule: route.capacitySchedule } : {}),
    fromRegionId: route.fromRegionId,
    id: route.id,
    ...(route.lossRate !== undefined ? { lossRate: route.lossRate } : {}),
    resourceId: route.resourceId,
    toRegionId: route.toRegionId
  };
}

function invalidNestedValue(
  record: PlatformObjectRecord,
  propertyId: string,
  index: number,
  reason: string
): SimulationResourceNetworkOntologyAdapterDiagnostic {
  return {
    code: "invalid_region_activity",
    message: `Region '${record.objectId}' activities property '${propertyId}' item ${index} ${reason}.`,
    objectTypeId: record.objectTypeId,
    recordId: record.objectId,
    severity: "warning"
  };
}

function recordKey(record: PlatformObjectRecord): string {
  return `${record.objectTypeId}:${record.objectId}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
