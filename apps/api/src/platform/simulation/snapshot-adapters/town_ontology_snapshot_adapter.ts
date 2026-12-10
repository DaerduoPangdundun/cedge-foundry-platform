import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type {
  PlatformObjectService,
  SimulationProjectContext
} from "../../../core/runtime/services/platform_runtime_object_services.js";
import type {
  OntologyResourceNetworkActivityDraft,
  OntologyResourceNetworkDemandDraft,
  OntologyResourceNetworkInventory,
  OntologyResourceNetworkRegionDraft,
  OntologyResourceNetworkRegionalScenarioDraft
} from "./ontology_resource_network_snapshot_adapter.js";
import type {
  TownResidentBehaviorResident
} from "../rule-runners/town_resident_behavior_tick_output.js";

export const TOWN_ONTOLOGY_OBJECT_IDS_LIMIT = 500;

export interface TownOntologySimulationDraftInput {
  readonly objectSetAccess?: PlatformObjectSetAccessRequest;
  readonly objects?: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly ontologyVersion?: string;
  readonly savedObjectSetId?: string;
  readonly scope?: SimulationProjectContext;
}

export interface TownOntologySimulationDraft {
  readonly kind: "town_ontology_simulation_draft";
  readonly ontologyVersion?: string;
  readonly residents: readonly TownResidentBehaviorResident[];
  readonly resourceNetworkScenario: OntologyResourceNetworkRegionalScenarioDraft;
  readonly sourceSavedObjectSetId?: string;
  readonly mapping: TownOntologySimulationDraftMappingAudit;
  readonly readiness: TownOntologySimulationDraftReadiness;
  readonly lineage: {
    readonly source: "default_town_sandbox" | "saved_object_set";
    readonly sourceSavedObjectSetId?: string;
    readonly fallbackReason?: "missing_object_service" | "object_set_access_denied" | "empty_object_set_mapping";
    readonly ontologyVersion?: string;
    readonly residentSource?: "default_town_sandbox" | "saved_object_set";
    readonly resourceNetworkSource?: "default_town_sandbox" | "saved_object_set";
  };
  readonly summary: {
    readonly demandCount: number;
    readonly regionCount: number;
    readonly residentCount: number;
    readonly routeCount: number;
    readonly sourceObjectCount: number;
  };
}

export interface TownOntologySimulationDraftMappingAudit {
  readonly sourceObjectCount: number;
  readonly residentCandidateCount: number;
  readonly regionCandidateCount: number;
  readonly routeCandidateCount: number;
  readonly demandCandidateCount: number;
  readonly residentMappedCount: number;
  readonly regionMappedCount: number;
  readonly routeMappedCount: number;
  readonly demandMappedCount: number;
  readonly residentDroppedCount: number;
  readonly regionDroppedCount: number;
  readonly routeDroppedCount: number;
  readonly demandDroppedCount: number;
}

export type TownOntologySimulationDraftReadinessStatus = "ready" | "partial" | "blocked";
export type TownOntologySimulationDraftReadinessIssueSeverity = "info" | "warning" | "error";

export interface TownOntologySimulationDraftReadinessIssue {
  readonly code: string;
  readonly severity: TownOntologySimulationDraftReadinessIssueSeverity;
  readonly message: string;
}

export interface TownOntologySimulationDraftReadiness {
  readonly status: TownOntologySimulationDraftReadinessStatus;
  readonly canBootstrap: boolean;
  readonly issues: TownOntologySimulationDraftReadinessIssue[];
}

export async function materializeTownOntologySimulationDraft(
  input: TownOntologySimulationDraftInput
): Promise<TownOntologySimulationDraft> {
  if (!input.savedObjectSetId || !input.objects?.getSavedObjectSet || !input.objectSetAccess) {
    return defaultTownOntologySimulationDraft(input, "missing_object_service");
  }

  const saved = await input.objects.getSavedObjectSet(input.savedObjectSetId, input.objectSetAccess, {
    objectIdsLimit: TOWN_ONTOLOGY_OBJECT_IDS_LIMIT
  });
  if (saved?.access && !saved.access.ok) {
    return defaultTownOntologySimulationDraft(input, "object_set_access_denied");
  }

  const records = saved?.records ?? [];
  const mappedResidents = townResidentsFromObjectRecords(records);
  const mappedResourceNetwork = townResourceNetworkMappingFromObjectRecords(records);
  const mappedResourceNetworkScenario = mappedResourceNetwork.scenario;
  const mapping = townOntologyMappingAudit(records, mappedResidents, mappedResourceNetwork);
  if (!mappedResidents.length && !mappedResourceNetworkScenario) {
    return defaultTownOntologySimulationDraft(input, "empty_object_set_mapping", records.length, mapping);
  }
  const residents = mappedResidents.length ? mappedResidents : defaultTownResidentBehaviorResidents();
  const resourceNetworkScenario = mappedResourceNetworkScenario ?? defaultTownResourceNetworkScenario();
  const lineage = {
    source: "saved_object_set" as const,
    sourceSavedObjectSetId: input.savedObjectSetId,
    ...(input.ontologyVersion ? { ontologyVersion: input.ontologyVersion } : {}),
    residentSource: mappedResidents.length ? "saved_object_set" as const : "default_town_sandbox" as const,
    resourceNetworkSource: mappedResourceNetworkScenario ? "saved_object_set" as const : "default_town_sandbox" as const
  };
  const summary = {
    ...resourceNetworkSummary(resourceNetworkScenario),
    residentCount: residents.length,
    sourceObjectCount: records.length
  };

  return {
    kind: "town_ontology_simulation_draft",
    ...(input.ontologyVersion ? { ontologyVersion: input.ontologyVersion } : {}),
    residents,
    resourceNetworkScenario,
    sourceSavedObjectSetId: input.savedObjectSetId,
    mapping,
    readiness: townOntologyDraftReadiness(summary, mapping, lineage),
    lineage,
    summary
  };
}

export function townResidentsFromObjectRecords(
  records: readonly PlatformObjectRecord[]
): readonly TownResidentBehaviorResident[] {
  return records
    .filter(isTownResidentRecord)
    .map(townResidentFromObjectRecord)
    .filter((resident): resident is TownResidentBehaviorResident => resident !== undefined);
}

export function townResourceNetworkScenarioFromObjectRecords(
  records: readonly PlatformObjectRecord[]
): OntologyResourceNetworkRegionalScenarioDraft | undefined {
  return townResourceNetworkMappingFromObjectRecords(records).scenario;
}

interface TownResourceNetworkMapping {
  readonly scenario?: OntologyResourceNetworkRegionalScenarioDraft;
  readonly regionCandidateCount: number;
  readonly routeCandidateCount: number;
  readonly demandCandidateCount: number;
  readonly regionMappedCount: number;
  readonly routeMappedCount: number;
  readonly demandMappedCount: number;
}

function townResourceNetworkMappingFromObjectRecords(
  records: readonly PlatformObjectRecord[]
): TownResourceNetworkMapping {
  const regionRecords = records.filter(isTownResourceRegionRecord);
  const regions = regionRecords
    .map(townResourceRegionFromRecord);
  const routeRecords = records.filter(isTownResourceRouteRecord);
  const demandRecords = records.filter(isTownResourceDemandRecord);
  if (!regions.length) {
    return {
      regionCandidateCount: regionRecords.length,
      routeCandidateCount: routeRecords.length,
      demandCandidateCount: demandRecords.length,
      regionMappedCount: 0,
      routeMappedCount: 0,
      demandMappedCount: 0
    };
  }

  const regionIds = new Set(regions.map((region) => region.id));
  const mappedDemands = demandRecords
    .map((record) => townResourceDemandFromRecord(record, regionIds))
    .filter((value): value is { demand: OntologyResourceNetworkDemandDraft; regionId: string } => value !== undefined);
  const mappedRoutes = routeRecords
    .map((record) => townResourceRouteFromRecord(record, regionIds))
    .filter((route): route is OntologyResourceNetworkRegionalScenarioDraft["routes"][number] => route !== undefined);

  const demandsByRegion = new Map<string, OntologyResourceNetworkDemandDraft[]>();
  for (const demand of mappedDemands) {
    demandsByRegion.set(demand.regionId, [
      ...(demandsByRegion.get(demand.regionId) ?? []),
      demand.demand
    ]);
  }

  return {
    scenario: {
      kind: "resource_network_regional_scenario",
      regions: regions.map((region) => ({
        ...region,
        demands: [
          ...region.demands,
          ...(demandsByRegion.get(region.id) ?? [])
        ]
      })),
      routes: mappedRoutes
    },
    regionCandidateCount: regionRecords.length,
    routeCandidateCount: routeRecords.length,
    demandCandidateCount: demandRecords.length,
    regionMappedCount: regions.length,
    routeMappedCount: mappedRoutes.length,
    demandMappedCount: mappedDemands.length
  };
}

function townOntologyMappingAudit(
  records: readonly PlatformObjectRecord[],
  mappedResidents: readonly TownResidentBehaviorResident[],
  resourceNetwork: TownResourceNetworkMapping
): TownOntologySimulationDraftMappingAudit {
  const residentCandidateCount = records.filter(isTownResidentRecord).length;
  return {
    sourceObjectCount: records.length,
    residentCandidateCount,
    regionCandidateCount: resourceNetwork.regionCandidateCount,
    routeCandidateCount: resourceNetwork.routeCandidateCount,
    demandCandidateCount: resourceNetwork.demandCandidateCount,
    residentMappedCount: mappedResidents.length,
    regionMappedCount: resourceNetwork.regionMappedCount,
    routeMappedCount: resourceNetwork.routeMappedCount,
    demandMappedCount: resourceNetwork.demandMappedCount,
    residentDroppedCount: Math.max(0, residentCandidateCount - mappedResidents.length),
    regionDroppedCount: Math.max(0, resourceNetwork.regionCandidateCount - resourceNetwork.regionMappedCount),
    routeDroppedCount: Math.max(0, resourceNetwork.routeCandidateCount - resourceNetwork.routeMappedCount),
    demandDroppedCount: Math.max(0, resourceNetwork.demandCandidateCount - resourceNetwork.demandMappedCount)
  };
}

function emptyTownOntologyMappingAudit(sourceObjectCount = 0): TownOntologySimulationDraftMappingAudit {
  return {
    sourceObjectCount,
    residentCandidateCount: 0,
    regionCandidateCount: 0,
    routeCandidateCount: 0,
    demandCandidateCount: 0,
    residentMappedCount: 0,
    regionMappedCount: 0,
    routeMappedCount: 0,
    demandMappedCount: 0,
    residentDroppedCount: 0,
    regionDroppedCount: 0,
    routeDroppedCount: 0,
    demandDroppedCount: 0
  };
}

function townOntologyDraftReadiness(
  summary: TownOntologySimulationDraft["summary"],
  mapping: TownOntologySimulationDraftMappingAudit,
  lineage: TownOntologySimulationDraft["lineage"]
): TownOntologySimulationDraftReadiness {
  const issues: TownOntologySimulationDraftReadinessIssue[] = [];
  if (summary.residentCount <= 0) {
    issues.push({
      code: "town_draft.no_residents",
      severity: "error",
      message: "Town draft has no residents to simulate."
    });
  }
  if (summary.regionCount <= 0) {
    issues.push({
      code: "town_draft.no_regions",
      severity: "error",
      message: "Town draft has no resource regions to simulate."
    });
  }
  if (lineage.source === "default_town_sandbox") {
    issues.push({
      code: "town_draft.default_source",
      severity: "warning",
      message: "Town draft is using the default sandbox instead of a saved ObjectSet."
    });
  }
  if (lineage.residentSource === "default_town_sandbox") {
    issues.push({
      code: "town_draft.default_residents",
      severity: "warning",
      message: "Town residents were supplied by the default sandbox."
    });
  }
  if (lineage.resourceNetworkSource === "default_town_sandbox") {
    issues.push({
      code: "town_draft.default_resource_network",
      severity: "warning",
      message: "Town resource network was supplied by the default sandbox."
    });
  }
  const droppedCount = mapping.residentDroppedCount + mapping.regionDroppedCount + mapping.routeDroppedCount + mapping.demandDroppedCount;
  if (droppedCount > 0) {
    issues.push({
      code: "town_draft.dropped_objects",
      severity: "warning",
      message: `${droppedCount} ObjectSet record(s) were not mapped into the town draft.`
    });
  }
  if (summary.routeCount <= 0) {
    issues.push({
      code: "town_draft.no_routes",
      severity: "warning",
      message: "Town resource network has no routes."
    });
  }
  if (summary.demandCount <= 0) {
    issues.push({
      code: "town_draft.no_demands",
      severity: "warning",
      message: "Town resource network has no resource demands."
    });
  }

  const canBootstrap = !issues.some((issue) => issue.severity === "error");
  return {
    status: !canBootstrap ? "blocked" : issues.length > 0 ? "partial" : "ready",
    canBootstrap,
    issues
  };
}

function townResourceRegionFromRecord(record: PlatformObjectRecord): OntologyResourceNetworkRegionDraft {
  const properties = record.properties ?? {};
  const id = firstTextProperty(properties, "regionId", "districtId", "zoneId", "id") ?? record.objectId;
  return {
    activities: activityListProperty(properties, "activities"),
    demands: demandListProperty(properties, id, "demands"),
    id,
    initialInventory: inventoryProperty(properties, "initialInventory", "inventory", "resources"),
    label: record.displayName ?? firstTextProperty(properties, "label", "name", "displayName")
  };
}

function townResourceRouteFromRecord(
  record: PlatformObjectRecord,
  regionIds: ReadonlySet<string>
): OntologyResourceNetworkRegionalScenarioDraft["routes"][number] | undefined {
  const properties = record.properties ?? {};
  const fromRegionId = firstTextProperty(properties, "fromRegionId", "fromDistrictId", "sourceRegionId");
  const toRegionId = firstTextProperty(properties, "toRegionId", "toDistrictId", "targetRegionId");
  const resourceId = firstTextProperty(properties, "resourceId", "resourceKind", "resource");
  const capacity = nonNegativeNumberProperty(properties, "capacity", "maxCapacity");
  if (!fromRegionId || !toRegionId || !resourceId || capacity === undefined) return undefined;
  if (!regionIds.has(fromRegionId) || !regionIds.has(toRegionId)) return undefined;
  return {
    capacity,
    fromRegionId,
    id: firstTextProperty(properties, "routeId", "id") ?? record.objectId,
    ...(nonNegativeNumberArrayProperty(properties, "capacitySchedule") ? { capacitySchedule: nonNegativeNumberArrayProperty(properties, "capacitySchedule") } : {}),
    ...(nonNegativeNumberProperty(properties, "lossRate") !== undefined ? { lossRate: nonNegativeNumberProperty(properties, "lossRate") } : {}),
    resourceId,
    toRegionId
  };
}

function townResourceDemandFromRecord(
  record: PlatformObjectRecord,
  regionIds: ReadonlySet<string>
): { demand: OntologyResourceNetworkDemandDraft; regionId: string } | undefined {
  const properties = record.properties ?? {};
  const regionId = firstTextProperty(properties, "regionId", "districtId", "zoneId");
  const resourceId = firstTextProperty(properties, "resourceId", "resourceKind", "resource");
  const amount = nonNegativeNumberProperty(properties, "amount", "demand", "need");
  if (!regionId || !resourceId || amount === undefined || !regionIds.has(regionId)) return undefined;
  return {
    regionId,
    demand: {
      amount,
      id: firstTextProperty(properties, "demandId", "id") ?? record.objectId,
      ...(nonNegativeNumberArrayProperty(properties, "amountSchedule") ? { amountSchedule: nonNegativeNumberArrayProperty(properties, "amountSchedule") } : {}),
      ...(nonNegativeNumberProperty(properties, "priority") !== undefined ? { priority: nonNegativeNumberProperty(properties, "priority") } : {}),
      resourceId
    }
  };
}

function defaultTownOntologySimulationDraft(
  input: TownOntologySimulationDraftInput,
  fallbackReason: TownOntologySimulationDraft["lineage"]["fallbackReason"],
  sourceObjectCount = 0,
  mapping = emptyTownOntologyMappingAudit(sourceObjectCount)
): TownOntologySimulationDraft {
  const residents = defaultTownResidentBehaviorResidents();
  const resourceNetworkScenario = defaultTownResourceNetworkScenario();
  const lineage = {
    source: "default_town_sandbox" as const,
    ...(input.savedObjectSetId ? { sourceSavedObjectSetId: input.savedObjectSetId } : {}),
    fallbackReason,
    ...(input.ontologyVersion ? { ontologyVersion: input.ontologyVersion } : {}),
    residentSource: "default_town_sandbox" as const,
    resourceNetworkSource: "default_town_sandbox" as const
  };
  const summary = {
    ...resourceNetworkSummary(resourceNetworkScenario),
    residentCount: residents.length,
    sourceObjectCount
  };
  return {
    kind: "town_ontology_simulation_draft",
    ...(input.ontologyVersion ? { ontologyVersion: input.ontologyVersion } : {}),
    residents,
    resourceNetworkScenario,
    ...(input.savedObjectSetId ? { sourceSavedObjectSetId: input.savedObjectSetId } : {}),
    mapping,
    readiness: townOntologyDraftReadiness(summary, mapping, lineage),
    lineage,
    summary
  };
}

function townResidentFromObjectRecord(record: PlatformObjectRecord): TownResidentBehaviorResident | undefined {
  const properties = record.properties ?? {};
  const kind = firstTextProperty(properties, "kind", "residentKind", "role", "type", "category")
    ?? townResidentKindFromObjectType(record.objectTypeId);
  const homeRegionId = firstTextProperty(properties, "homeRegionId", "homeDistrictId", "districtId", "regionId", "zoneId")
    ?? "north-homes";
  const currentRegionId = firstTextProperty(properties, "currentRegionId", "currentDistrictId", "locationRegionId", "locationId")
    ?? homeRegionId;
  const stress = ratioProperty(properties, 0.45, "stress", "stressScore", "pressure");
  const serviceNeed = ratioProperty(properties, Math.max(0.25, stress), "serviceNeed", "careNeed", "needScore");

  return {
    id: record.objectId,
    label: record.displayName ?? firstTextProperty(properties, "label", "name", "fullName", "displayName") ?? record.objectId,
    kind,
    ontologyTypeId: record.objectTypeId,
    cohortId: firstTextProperty(properties, "cohortId", "cohort", "groupId", "demographicGroup") ?? `cohort-${kind}s`,
    householdId: firstTextProperty(properties, "householdId", "familyId", "homeId"),
    homeRegionId,
    currentRegionId,
    workRegionId: firstTextProperty(properties, "workRegionId", "workDistrictId", "workplaceRegionId"),
    routinePhase: routinePhaseProperty(properties, "routinePhase", "phase"),
    health: ratioProperty(properties, 0.78, "health", "healthScore"),
    mobility: ratioProperty(properties, 0.65, "mobility", "mobilityScore"),
    serviceNeed,
    stress,
    householdCareNeed: ratioProperty(properties, serviceNeed, "householdCareNeed", "careNeed"),
    householdBudgetPressure: ratioProperty(properties, Math.max(0.28, stress - 0.12), "householdBudgetPressure", "budgetPressure"),
    identityReadiness: identityReadinessProperty(properties, "identityReadiness", "identityStatus"),
    unreviewedIdentityRisk: ratioProperty(properties, 0, "unreviewedIdentityRisk", "identityRisk"),
    traits: {
      behaviorSeed: integerProperty(properties, "behaviorSeed", "seed"),
      resourcePriority: firstTextProperty(properties, "resourcePriority"),
      tags: uniqueTextList([
        ...textListProperty(properties, "tags"),
        ...textListProperty(properties, "traits"),
        kind
      ])
    }
  };
}

function isTownResidentRecord(record: PlatformObjectRecord): boolean {
  return !isTownResourceRegionRecord(record) && !isTownResourceRouteRecord(record) && !isTownResourceDemandRecord(record);
}

function isTownResourceRegionRecord(record: PlatformObjectRecord): boolean {
  if (isTownResourceRouteRecord(record) || isTownResourceDemandRecord(record)) return false;
  const text = recordClassifierText(record);
  return text.includes("town_region") || text.includes("town_district") || /\b(region|district)\b/.test(text);
}

function isTownResourceRouteRecord(record: PlatformObjectRecord): boolean {
  const text = recordClassifierText(record);
  if (text.includes("route")) return true;
  const properties = record.properties ?? {};
  return Boolean(
    firstTextProperty(properties, "fromRegionId", "fromDistrictId", "sourceRegionId") &&
    firstTextProperty(properties, "toRegionId", "toDistrictId", "targetRegionId") &&
    firstTextProperty(properties, "resourceId", "resourceKind", "resource") &&
    nonNegativeNumberProperty(properties, "capacity", "maxCapacity") !== undefined
  );
}

function isTownResourceDemandRecord(record: PlatformObjectRecord): boolean {
  const text = recordClassifierText(record);
  if (text.includes("demand")) return true;
  const properties = record.properties ?? {};
  return Boolean(
    firstTextProperty(properties, "regionId", "districtId", "zoneId") &&
    firstTextProperty(properties, "resourceId", "resourceKind", "resource") &&
    nonNegativeNumberProperty(properties, "amount", "demand", "need") !== undefined
  );
}

function recordClassifierText(record: PlatformObjectRecord): string {
  const properties = record.properties ?? {};
  return [
    record.objectTypeId,
    firstTextProperty(properties, "kind", "type", "category", "simulationKind")
  ].filter(Boolean).join(" ").toLowerCase();
}

function firstTextProperty(properties: Record<string, unknown>, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = properties[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function textListProperty(properties: Record<string, unknown>, name: string): string[] {
  const value = properties[name];
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function inventoryProperty(properties: Record<string, unknown>, ...names: string[]): OntologyResourceNetworkInventory {
  for (const name of names) {
    const inventory = inventoryValue(properties[name]);
    if (inventory) return inventory;
  }
  return {};
}

function inventoryValue(value: unknown): OntologyResourceNetworkInventory | undefined {
  if (!isPlainObject(value)) return undefined;
  const inventory: OntologyResourceNetworkInventory = {};
  for (const [resourceId, amount] of Object.entries(value)) {
    const numericAmount = nonNegativeNumberValue(amount);
    if (numericAmount !== undefined) {
      inventory[resourceId] = numericAmount;
    }
  }
  return inventory;
}

function activityListProperty(properties: Record<string, unknown>, name: string): OntologyResourceNetworkActivityDraft[] {
  const value = properties[name];
  if (!Array.isArray(value)) return [];
  return value
    .map((item, index): OntologyResourceNetworkActivityDraft | undefined => {
      if (!isPlainObject(item)) return undefined;
      const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `activity-${index + 1}`;
      const capacity = nonNegativeNumberValue(item.capacity);
      if (capacity === undefined) return undefined;
      return {
        capacity,
        id,
        ...(inventoryValue(item.inputs) ? { inputs: inventoryValue(item.inputs) } : {}),
        ...(typeof item.label === "string" && item.label.trim() ? { label: item.label.trim() } : {}),
        ...(inventoryValue(item.outputs) ? { outputs: inventoryValue(item.outputs) } : {})
      };
    })
    .filter((activity): activity is OntologyResourceNetworkActivityDraft => activity !== undefined);
}

function demandListProperty(
  properties: Record<string, unknown>,
  regionId: string,
  name: string
): OntologyResourceNetworkDemandDraft[] {
  const value = properties[name];
  if (!Array.isArray(value)) return [];
  return value
    .map((item, index): OntologyResourceNetworkDemandDraft | undefined => {
      if (!isPlainObject(item)) return undefined;
      const resourceId = typeof item.resourceId === "string" && item.resourceId.trim()
        ? item.resourceId.trim()
        : typeof item.resource === "string" && item.resource.trim()
          ? item.resource.trim()
          : undefined;
      const amount = nonNegativeNumberValue(item.amount ?? item.demand ?? item.need);
      if (!resourceId || amount === undefined) return undefined;
      return {
        amount,
        id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `${regionId}-demand-${index + 1}`,
        ...(nonNegativeNumberArrayValue(item.amountSchedule) ? { amountSchedule: nonNegativeNumberArrayValue(item.amountSchedule) } : {}),
        ...(nonNegativeNumberValue(item.priority) !== undefined ? { priority: nonNegativeNumberValue(item.priority) } : {}),
        resourceId
      };
    })
    .filter((demand): demand is OntologyResourceNetworkDemandDraft => demand !== undefined);
}

function ratioProperty(properties: Record<string, unknown>, fallback: number, ...names: string[]): number {
  for (const name of names) {
    const value = properties[name];
    if (typeof value === "number" && Number.isFinite(value)) return boundedRatio(value > 1 ? value / 100 : value, fallback);
  }
  return boundedRatio(fallback, 0);
}

function integerProperty(properties: Record<string, unknown>, ...names: string[]): number | undefined {
  for (const name of names) {
    const value = properties[name];
    if (typeof value === "number" && Number.isInteger(value)) return value;
  }
  return undefined;
}

function nonNegativeNumberProperty(properties: Record<string, unknown>, ...names: string[]): number | undefined {
  for (const name of names) {
    const value = nonNegativeNumberValue(properties[name]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function nonNegativeNumberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function nonNegativeNumberArrayProperty(properties: Record<string, unknown>, name: string): number[] | undefined {
  return nonNegativeNumberArrayValue(properties[name]);
}

function nonNegativeNumberArrayValue(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value.filter((item): item is number => typeof item === "number" && Number.isFinite(item) && item >= 0);
  return values.length === value.length ? values : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function routinePhaseProperty(
  properties: Record<string, unknown>,
  ...names: string[]
): TownResidentBehaviorResident["routinePhase"] | undefined {
  const value = firstTextProperty(properties, ...names);
  return value === "home" || value === "commute" || value === "work" || value === "service" ? value : undefined;
}

function identityReadinessProperty(
  properties: Record<string, unknown>,
  ...names: string[]
): TownResidentBehaviorResident["identityReadiness"] | undefined {
  const value = firstTextProperty(properties, ...names);
  return value === "linked" || value === "partial" || value === "unlinked" ? value : undefined;
}

function townResidentKindFromObjectType(objectTypeId: string): string {
  const token = objectTypeId.split(/[.:/]/).filter(Boolean).at(-1)?.toLowerCase();
  if (!token || token === "resident" || token === "person" || token === "citizen") return "resident";
  return token;
}

function uniqueTextList(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function boundedRatio(value: number | undefined, fallback: number): number {
  return Math.max(0, Math.min(1, typeof value === "number" && Number.isFinite(value) ? value : fallback));
}

export function defaultTownResourceNetworkScenario(): OntologyResourceNetworkRegionalScenarioDraft {
  return {
    kind: "resource_network_regional_scenario",
    regions: [
      {
        activities: [],
        demands: [
          { amount: 18, id: "north-homes-water", priority: 10, resourceId: "water" },
          { amount: 6, id: "north-homes-food", priority: 8, resourceId: "food" }
        ],
        id: "north-homes",
        initialInventory: { food: 10, labor: 28, water: 24 },
        label: "North Homes"
      },
      {
        activities: [
          { capacity: 4, id: "market-food-turnover", inputs: { labor: 1 }, outputs: { food: 2 } }
        ],
        demands: [
          { amount: 7, id: "market-power", priority: 5, resourceId: "power" }
        ],
        id: "market-core",
        initialInventory: { budget: 80, food: 20, labor: 18, power: 12 },
        label: "Market Core"
      },
      {
        activities: [
          { capacity: 5, id: "river-work-output", inputs: { power: 1, water: 1 }, outputs: { budget: 4 } }
        ],
        demands: [
          { amount: 9, id: "river-works-power", priority: 6, resourceId: "power" },
          { amount: 10, id: "river-works-water", priority: 5, resourceId: "water" }
        ],
        id: "river-works",
        initialInventory: { budget: 30, labor: 16, power: 18, water: 28 },
        label: "River Works"
      },
      {
        activities: [],
        demands: [
          { amount: 20, id: "south-homes-water", priority: 10, resourceId: "water" },
          { amount: 8, id: "south-homes-food", priority: 8, resourceId: "food" }
        ],
        id: "south-homes",
        initialInventory: { food: 12, labor: 34, water: 22 },
        label: "South Homes"
      },
      {
        activities: [
          { capacity: 3, id: "civic-services", inputs: { budget: 2, labor: 1 }, outputs: { labor: 1 } }
        ],
        demands: [
          { amount: 12, id: "civic-budget", priority: 7, resourceId: "budget" }
        ],
        id: "civic-yard",
        initialInventory: { budget: 90, labor: 10 },
        label: "Civic Yard"
      },
      {
        activities: [
          { capacity: 8, id: "utility-water", outputs: { water: 8 } },
          { capacity: 5, id: "utility-power", outputs: { power: 5 } }
        ],
        demands: [],
        id: "utility-ring",
        initialInventory: { power: 30, water: 44 },
        label: "Utility Ring"
      }
    ],
    routes: [
      { capacity: 12, fromRegionId: "utility-ring", id: "water-to-north", resourceId: "water", toRegionId: "north-homes" },
      { capacity: 12, fromRegionId: "utility-ring", id: "water-to-south", resourceId: "water", toRegionId: "south-homes" },
      { capacity: 10, fromRegionId: "utility-ring", id: "power-to-market", resourceId: "power", toRegionId: "market-core" },
      { capacity: 10, fromRegionId: "utility-ring", id: "power-to-river", resourceId: "power", toRegionId: "river-works" },
      { capacity: 7, fromRegionId: "market-core", id: "food-to-south", resourceId: "food", toRegionId: "south-homes" }
    ]
  };
}

function resourceNetworkSummary(scenario: OntologyResourceNetworkRegionalScenarioDraft): Pick<
  TownOntologySimulationDraft["summary"],
  "demandCount" | "regionCount" | "routeCount"
> {
  return {
    demandCount: scenario.regions.reduce((count, region) => count + region.demands.length, 0),
    regionCount: scenario.regions.length,
    routeCount: scenario.routes.length
  };
}

export function defaultTownResidentBehaviorResidents(): readonly TownResidentBehaviorResident[] {
  return [
    {
      cohortId: "cohort-workers",
      currentRegionId: "north-homes",
      health: 0.72,
      homeRegionId: "north-homes",
      householdCareNeed: 0.52,
      householdId: "household-north-ada",
      id: "resident-ada",
      kind: "worker",
      label: "Ada Worker",
      mobility: 0.78,
      ontologyTypeId: "ontology:town.worker",
      routinePhase: "work",
      serviceNeed: 0.78,
      stress: 0.74,
      traits: { behaviorSeed: 9001, tags: ["worker", "night-shift"] },
      workRegionId: "market-core"
    },
    {
      cohortId: "cohort-elders",
      currentRegionId: "south-homes",
      health: 0.68,
      homeRegionId: "south-homes",
      householdCareNeed: 0.7,
      householdId: "household-south-lin",
      id: "resident-lin",
      kind: "elder",
      label: "Lin Elder",
      mobility: 0.42,
      ontologyTypeId: "ontology:town.elder",
      routinePhase: "service",
      serviceNeed: 0.86,
      stress: 0.81,
      traits: { behaviorSeed: 411, tags: ["elder", "care-priority"] }
    },
    {
      cohortId: "cohort-merchants",
      currentRegionId: "market-core",
      health: 0.82,
      homeRegionId: "north-homes",
      householdBudgetPressure: 0.66,
      householdId: "household-market-chen",
      id: "resident-chen",
      identityReadiness: "partial",
      kind: "merchant",
      label: "Chen Merchant",
      mobility: 0.73,
      ontologyTypeId: "ontology:town.merchant",
      routinePhase: "commute",
      serviceNeed: 0.42,
      stress: 0.57,
      traits: { behaviorSeed: 721, tags: ["merchant"] },
      unreviewedIdentityRisk: 1,
      workRegionId: "market-core"
    },
    {
      cohortId: "cohort-planners",
      currentRegionId: "civic-yard",
      health: 0.9,
      homeRegionId: "south-homes",
      householdId: "household-civic-rivera",
      id: "resident-rivera",
      kind: "planner",
      label: "Rivera Planner",
      mobility: 0.69,
      ontologyTypeId: "ontology:town.planner",
      routinePhase: "work",
      serviceNeed: 0.24,
      stress: 0.34,
      traits: { behaviorSeed: 1227, tags: ["planner"] },
      workRegionId: "civic-yard"
    }
  ];
}
