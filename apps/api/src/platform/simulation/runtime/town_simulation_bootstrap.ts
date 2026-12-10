import type {
  SimulationRunResponse,
  SimulationTownBootstrapResponse,
  SimulationTickAdvanceRequest
} from "#shared/simulation";
import type {
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type {
  PlatformObjectService,
  PlatformSimulationService,
  SimulationProjectContext
} from "../../../core/runtime/services/platform_runtime_object_services.js";
import {
  materializeTownOntologySimulationDraft
} from "../snapshot-adapters/town_ontology_snapshot_adapter.js";
import { loadTownSnapshot } from "../town/town_snapshot_service.js";
import { townWorldFromSnapshot } from "../town/town_world_service.js";
import { createTownResourceNetworkRunParameters } from "../scenario-factories/town_resource_network_scenario_factory.js";
import {
  createTownResidentBehaviorRunParameters,
  type TownResidentBehaviorResident
} from "../rule-runners/town_resident_behavior_tick_output.js";

export interface TownSimulationBootstrapRequest {
  readonly actor?: string;
  readonly ontologyVersion?: string;
  readonly requireReady?: boolean;
  readonly scenarioId?: string;
  readonly runId?: string;
  readonly savedObjectSetId?: string;
  readonly snapshotId?: string;
  readonly sourceSavedObjectSetId?: string;
  readonly objects?: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly scope?: TownSimulationBootstrapScope;
}

type TownSimulationBootstrapScope = SimulationProjectContext & {
  readonly objectSetAccess?: PlatformObjectSetAccessRequest;
};

export const TOWN_SIMULATION_ALLOWED_ACTION_TYPE_IDS = [
  "town.policy.adjust_services",
  "town.policy.adjust_inventory",
  "town.policy.cancel_effects",
  "town.policy.household_income_support",
  "town.policy.resident_relief"
] as const;

const TOWN_SIMULATION_LABEL = "\u5c0f\u9547\u63a8\u6f14\u6c99\u76d8";
const TOWN_BOOTSTRAP_READY_TITLE = "\u5c0f\u9547\u8fd0\u884c\u6001\u5df2\u751f\u6210";
const TOWN_WATER_WATCH_TITLE = "\u4f9b\u6c34\u7f13\u51b2\u9700\u8981\u5173\u6ce8";
const TOWN_MARKET_BALANCE_TITLE = "\u96c6\u5e02\u541e\u5410\u7a33\u5b9a";

const TOWN_DISTRICT_LABELS = {
  civicYard: "\u9547\u653f\u5e7f\u573a",
  marketCore: "\u96c6\u5e02\u4e2d\u5fc3",
  northHomes: "\u5317\u5cb8\u4f4f\u533a",
  riverWorks: "\u6cb3\u6e7e\u5de5\u574a",
  southHomes: "\u5357\u5761\u4f4f\u533a",
  utilityRing: "\u516c\u7528\u8bbe\u65bd\u73af"
} as const;

const TOWN_FACILITY_LABELS = {
  clinic: "\u8bca\u6240",
  grainDepot: "\u7cae\u4ed3",
  substation: "\u53d8\u7535\u7ad9",
  tradePost: "\u5546\u7ad9",
  waterPlant: "\u6c34\u5382"
} as const;

export class TownSimulationBootstrapReadinessError extends Error {
  readonly status = 409;
  readonly publicMessage = "simulation town bootstrap draft is not ready";

  constructor(readonly readiness: { readonly status: string; readonly issues: readonly { readonly code: string }[] }) {
    const issueCodes = readiness.issues.map((issue) => issue.code).filter(Boolean);
    super([
      `simulation town bootstrap draft is not ready: ${readiness.status}`,
      ...(issueCodes.length ? [`issues=${issueCodes.join(",")}`] : [])
    ].join("; "));
  }
}

export async function bootstrapTownSimulationRun(
  simulation: PlatformSimulationService,
  request: TownSimulationBootstrapRequest = {}
): Promise<SimulationTownBootstrapResponse> {
  const generatedAt = new Date().toISOString();
  const suffix = compactTimestamp(generatedAt);
  const savedObjectSetId = request.savedObjectSetId ?? request.sourceSavedObjectSetId;
  const townDraft = await materializeTownOntologySimulationDraft({
    objects: request.objects,
    objectSetAccess: request.scope?.objectSetAccess,
    ontologyVersion: request.ontologyVersion,
    savedObjectSetId,
    scope: request.scope
  });
  if (!townDraft.readiness.canBootstrap || (request.requireReady === true && townDraft.readiness.status !== "ready")) {
    throw new TownSimulationBootstrapReadinessError(townDraft.readiness);
  }
  const residents = townDraft.residents;
  const resourceNetworkScenario = townDraft.resourceNetworkScenario;
  const residentStructureStatePatches = defaultTownResidentStructureStatePatches(residents);
  const scenario = await simulation.createScenario({
    scenarioId: request.scenarioId ?? `town-sandbox-${suffix}`,
    name: "Town Sandbox",
    description: "Draft town scenario backed by the simulation ledger.",
    profile: "city",
    ...(savedObjectSetId ? { savedObjectSetId } : {}),
    ...(request.ontologyVersion ? { ontologyVersion: request.ontologyVersion } : {}),
    allowedActionTypeIds: [...TOWN_SIMULATION_ALLOWED_ACTION_TYPE_IDS],
    parameters: {
      label: TOWN_SIMULATION_LABEL,
      domain: "town",
      bootstrapVersion: 1,
      ...(savedObjectSetId ? { sourceSavedObjectSetId: savedObjectSetId } : {}),
      ...(request.ontologyVersion ? { ontologyVersion: request.ontologyVersion } : {})
    },
    createdBy: request.actor
  }, request.scope);

  const run = await simulation.createRun(scenario.scenario.scenarioId, {
    runId: request.runId ?? `town-run-${suffix}`,
    clockMode: "manual",
    snapshot: {
      snapshotId: request.snapshotId ?? `town-snapshot-${suffix}`,
      ...(savedObjectSetId ? { sourceSavedObjectSetId: savedObjectSetId } : {}),
      objectCount: 11 + residents.length + residentStructureStatePatches.length,
      linkCount: 5 + residents.length + residentStructureStatePatches.length,
      frozenAt: generatedAt,
      ...(request.ontologyVersion ? { ontologyVersion: request.ontologyVersion } : {}),
      lineage: {
        source: "town_simulation_bootstrap",
        ontologyDraft: townDraft.lineage,
        ontologyDraftMapping: townDraft.mapping,
        ontologyDraftReadiness: townDraft.readiness,
        demandCount: townDraft.summary.demandCount,
        regionCount: townDraft.summary.regionCount,
        residentCount: townDraft.summary.residentCount,
        routeCount: townDraft.summary.routeCount,
        sourceObjectCount: townDraft.summary.sourceObjectCount,
        ...(savedObjectSetId ? { sourceSavedObjectSetId: savedObjectSetId } : {}),
        ...(request.ontologyVersion ? { ontologyVersion: request.ontologyVersion } : {})
      }
    },
    parameters: {
      label: TOWN_SIMULATION_LABEL,
      townScale: "small",
      population: 5260,
      ...(savedObjectSetId ? { sourceSavedObjectSetId: savedObjectSetId } : {}),
      ...(request.ontologyVersion ? { ontologyVersion: request.ontologyVersion } : {}),
      townOntologyDraft: {
        ...townDraft.lineage,
        mapping: townDraft.mapping,
        readiness: townDraft.readiness,
        demandCount: townDraft.summary.demandCount,
        regionCount: townDraft.summary.regionCount,
        residentCount: townDraft.summary.residentCount,
        routeCount: townDraft.summary.routeCount,
        sourceObjectCount: townDraft.summary.sourceObjectCount
      },
      ...createTownResourceNetworkRunParameters(resourceNetworkScenario),
      ...createTownResidentBehaviorRunParameters(residents)
    },
    createdBy: request.actor
  }, request.scope);

  const tick = await simulation.advanceRunTick(run.run.runId, townBootstrapTick(generatedAt, residentStructureStatePatches), request.scope);
  const committedRun = {
    ...run,
    run: tick.run
  };
  const townSnapshot = await loadTownSnapshot(simulation, committedRun, request.scope ?? {});
  const townWorld = townWorldFromSnapshot(townSnapshot);

  return {
    ok: true,
    kind: "simulation_town_bootstrap",
    generatedAt: new Date().toISOString(),
    scenario,
    run: committedRun,
    tick,
    townSnapshot,
    townResidents: townSnapshot.townResidents,
    townStatus: townSnapshot.townStatus,
    townWorld
  };
}

function townBootstrapTick(
  simTime: string,
  residentStructureStatePatches: SimulationTickAdvanceRequest["statePatches"] = []
): SimulationTickAdvanceRequest {
  return {
    simTime,
    events: [
      {
        eventType: "town.bootstrap.ready",
        subjectObjectTypeId: "town",
        subjectObjectId: "town-core",
        payload: {
          title: TOWN_BOOTSTRAP_READY_TITLE,
          severity: "info"
        }
      },
      {
        eventType: "town.water.watch",
        subjectObjectTypeId: "town_district",
        subjectObjectId: "utility-ring",
        payload: {
          title: TOWN_WATER_WATCH_TITLE,
          severity: "watch",
          districtId: "utility-ring"
        }
      },
      {
        eventType: "town.market.balance",
        subjectObjectTypeId: "town_district",
        subjectObjectId: "market-core",
        payload: {
          title: TOWN_MARKET_BALANCE_TITLE,
          severity: "info",
          districtId: "market-core"
        }
      }
    ],
    metrics: [
      resourceMetric("power", 78, "MW", 110, 1.8),
      resourceMetric("water", 204, "m3/h", 260, -2.5),
      resourceMetric("food", 48, "t", 72, -1.2),
      resourceMetric("labor", 81, "%", 100, 0.8),
      resourceMetric("budget", 318, "k", 480, -4.4)
    ],
    statePatches: [
      ...residentStructureStatePatches,
      district("north-homes", TOWN_DISTRICT_LABELS.northHomes, "residential", 90, 78, 230, 178, 1840, 0.72, 0.86, 0.34),
      district("market-core", TOWN_DISTRICT_LABELS.marketCore, "market", 388, 110, 230, 210, 620, 0.91, 0.78, 0.48),
      district("river-works", TOWN_DISTRICT_LABELS.riverWorks, "industry", 705, 118, 210, 226, 420, 0.88, 0.69, 0.61),
      district("south-homes", TOWN_DISTRICT_LABELS.southHomes, "residential", 160, 420, 250, 190, 2110, 0.67, 0.82, 0.39),
      district("civic-yard", TOWN_DISTRICT_LABELS.civicYard, "civic", 500, 420, 188, 160, 180, 0.96, 0.9, 0.28),
      district("utility-ring", TOWN_DISTRICT_LABELS.utilityRing, "utility", 760, 435, 160, 148, 90, 0.8, 0.74, 0.55),
      facility("water-plant", TOWN_FACILITY_LABELS.waterPlant, "water", 806, 520, 0.64),
      facility("substation", TOWN_FACILITY_LABELS.substation, "power", 840, 210, 0.71),
      facility("grain-depot", TOWN_FACILITY_LABELS.grainDepot, "warehouse", 472, 244, 0.57),
      facility("clinic", TOWN_FACILITY_LABELS.clinic, "clinic", 575, 500, 0.46),
      facility("trade-post", TOWN_FACILITY_LABELS.tradePost, "market", 502, 168, 0.69)
    ]
  };
}

function resourceMetric(kind: string, value: number, unit: string, capacity: number, trendPerHour: number) {
  return {
    metricKey: `town.resource.${kind}`,
    metricValue: value,
    unit,
    scopeType: "run" as const,
    dimensions: {
      resourceKind: kind,
      capacity,
      trendPerHour
    }
  };
}

function district(
  objectId: string,
  name: string,
  kind: string,
  x: number,
  y: number,
  width: number,
  height: number,
  population: number,
  employment: number,
  health: number,
  stress: number
) {
  return {
    objectTypeId: "town_district",
    objectId,
    state: {
      name,
      kind,
      x,
      y,
      width,
      height,
      population,
      employment,
      health,
      stress,
      regionId: objectId,
      zoneId: objectId
    },
    derivedMetrics: {
      employment,
      health,
      stress
    }
  };
}

function facility(objectId: string, name: string, kind: string, x: number, y: number, load: number) {
  return {
    objectTypeId: "town_facility",
    objectId,
    state: {
      name,
      kind,
      x,
      y,
      load
    },
    derivedMetrics: {
      load
    }
  };
}

function defaultTownResidentStructureStatePatches(
  residents: readonly TownResidentBehaviorResident[]
): NonNullable<SimulationTickAdvanceRequest["statePatches"]> {
  const cohortIds = [...new Set(residents.map((resident) => resident.cohortId).filter((value): value is string => Boolean(value)))];
  return [
    ...cohortIds.map((cohortId) => {
      const members = residents.filter((resident) => resident.cohortId === cohortId);
      const first = members[0]!;
      return {
        objectId: cohortId,
        objectTypeId: "town_resident_cohort",
        state: {
          districtId: first.currentRegionId ?? first.homeRegionId ?? "north-homes",
          health: averageRatio(members.map((resident) => resident.health), 0.78),
          homeDistrictId: first.homeRegionId ?? first.currentRegionId ?? "north-homes",
          kind: first.kind ?? "worker",
          mobility: averageRatio(members.map((resident) => resident.mobility), 0.65),
          name: cohortLabel(first.kind ?? cohortId),
          serviceNeed: averageRatio(members.map((resident) => resident.serviceNeed), 0.45),
          size: Math.max(1, members.length * 180),
          stress: averageRatio(members.map((resident) => resident.stress), 0.45),
          workDistrictId: first.workRegionId
        },
        derivedMetrics: {
          health: averageRatio(members.map((resident) => resident.health), 0.78),
          serviceNeed: averageRatio(members.map((resident) => resident.serviceNeed), 0.45),
          stress: averageRatio(members.map((resident) => resident.stress), 0.45)
        }
      };
    }),
    ...residents
      .filter((resident): resident is TownResidentBehaviorResident & { readonly householdId: string } => Boolean(resident.householdId))
      .map((resident) => ({
        objectId: resident.householdId,
        objectTypeId: "town_resident_household",
        state: {
          budgetPressure: boundedRatio(resident.householdBudgetPressure, Math.max(0.28, boundedRatio(resident.stress, 0.4) - 0.12)),
          careNeed: boundedRatio(resident.householdCareNeed, Math.max(boundedRatio(resident.serviceNeed, 0.35) - 0.08, 0.25)),
          homeDistrictId: resident.homeRegionId ?? resident.currentRegionId ?? "north-homes",
          incomeStability: 1 - boundedRatio(resident.householdBudgetPressure, 0.36) * 0.45,
          name: `${residentLabelForStructure(resident)} household`,
          residentIds: [resident.id],
          resourceNeed: Math.max(boundedRatio(resident.serviceNeed, 0.35), boundedRatio(resident.householdBudgetPressure, 0.28)),
          stress: Math.max(boundedRatio(resident.stress, 0.35), boundedRatio(resident.householdCareNeed, 0.25))
        },
        derivedMetrics: {
          careNeed: boundedRatio(resident.householdCareNeed, Math.max(boundedRatio(resident.serviceNeed, 0.35) - 0.08, 0.25)),
          stress: Math.max(boundedRatio(resident.stress, 0.35), boundedRatio(resident.householdCareNeed, 0.25))
        }
      }))
  ];
}

function averageRatio(values: readonly (number | undefined)[], fallback: number): number {
  const bounded = values
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .map((value) => boundedRatio(value, fallback));
  if (!bounded.length) return boundedRatio(fallback, 0);
  return Math.round((bounded.reduce((sum, value) => sum + value, 0) / bounded.length) * 1000) / 1000;
}

function boundedRatio(value: number | undefined, fallback: number): number {
  return Math.max(0, Math.min(1, typeof value === "number" && Number.isFinite(value) ? value : fallback));
}

function cohortLabel(kind: string): string {
  if (kind === "elder") return "Elder cohort";
  if (kind === "merchant") return "Merchant cohort";
  if (kind === "planner") return "Planner cohort";
  return "Worker cohort";
}

function residentLabelForStructure(resident: TownResidentBehaviorResident): string {
  return resident.label?.trim() || resident.id;
}

function compactTimestamp(value: string): string {
  return value.replace(/[^0-9]/g, "").slice(0, 14);
}
