import type { ResourceKind, TownResidentCohortKind, TownResidentSample, TownResidentTraits } from "./townSimulationTypes";

export interface TownResidentProfileInput {
  readonly id?: string;
  readonly kind: TownResidentCohortKind;
  readonly ontologyTypeId?: string;
  readonly routinePhase?: TownResidentSample["routinePhase"];
  readonly traits?: TownResidentTraits;
}

export interface TownResidentSimulationProfile {
  readonly inventoryWeights: Readonly<Record<ResourceKind, number>>;
  readonly mobilitySensitivity: number;
  readonly serviceDemandWeight: number;
  readonly reliefWeight: number;
  readonly stressSensitivity: number;
  readonly serviceResponseWeight: number;
}

const SERVICE_RESPONSE_BY_KIND: Record<TownResidentCohortKind, number> = {
  child: 1.15,
  elder: 1.35,
  merchant: 0.8,
  patient: 1.45,
  planner: 0.75,
  worker: 0.95
};

const RESOURCE_NEED_BY_KIND: Record<ResourceKind, Partial<Record<TownResidentCohortKind, number>>> = {
  budget: { merchant: 1.1, planner: 1.15 },
  food: { child: 1.2, elder: 1.15, merchant: 1.05, patient: 1.1 },
  labor: { merchant: 1.1, planner: 1.2, worker: 1.25 },
  power: { merchant: 1.15, planner: 1.05, worker: 1.05 },
  water: { child: 1.15, elder: 1.2, patient: 1.3, worker: 1.05 }
};

const RESOURCE_KINDS: readonly ResourceKind[] = ["budget", "food", "labor", "power", "water"];

export function buildTownResidentSimulationProfile(resident: TownResidentProfileInput): TownResidentSimulationProfile {
  const inventoryWeights = Object.fromEntries(
    RESOURCE_KINDS.map((resource) => [resource, traitAdjustedInventoryWeight(resident, resource)])
  ) as Record<ResourceKind, number>;

  return {
    inventoryWeights,
    mobilitySensitivity: mobilitySensitivity(resident) * (resident.traits?.mobilityPreference ?? 1),
    serviceDemandWeight: serviceDemandWeight(resident) * (resident.traits?.serviceDemandWeight ?? 1),
    reliefWeight: residentReliefWeight(resident) * (resident.traits?.carePriority ?? 1),
    stressSensitivity: stressSensitivity(resident) * (resident.traits?.stressSensitivity ?? 1),
    serviceResponseWeight: serviceResponseWeight(resident) * (resident.traits?.carePriority ?? 1)
  };
}

export function buildTownResidentTraits(resident: TownResidentProfileInput & { readonly id: string }): TownResidentTraits {
  const seed = stableSeed(`${resident.id}:${resident.ontologyTypeId ?? resident.kind}`);
  const spread = centered(seed);
  const secondary = centered(seed * 17 + 13);
  return {
    behaviorSeed: seed,
    carePriority: clamp(0.72, 1.38, residentReliefWeight(resident) / 1.08 + spread * 0.1),
    mobilityPreference: clamp(0.72, 1.32, mobilitySensitivity(resident) / 1.02 + secondary * 0.08),
    resourcePriority: resourcePriority(resident, seed),
    serviceDemandWeight: clamp(0.72, 1.38, serviceDemandWeight(resident) / 1.05 + centered(seed * 23 + 7) * 0.09),
    stressSensitivity: clamp(0.72, 1.38, stressSensitivity(resident) / 1.06 + centered(seed * 31 + 5) * 0.1),
    tags: residentTraitTags(resident)
  };
}

function traitAdjustedInventoryWeight(resident: TownResidentProfileInput, resourceId: ResourceKind): number {
  const base = inventoryResponseWeight(resident, resourceId);
  const priorityBoost = resident.traits?.resourcePriority === resourceId ? 0.22 : 0;
  return Math.max(0.35, base + priorityBoost);
}

function resourcePriority(resident: TownResidentProfileInput, seed: number): ResourceKind {
  if (resident.ontologyTypeId?.includes("patient")) return "water";
  if (resident.kind === "child" || resident.kind === "elder") return seed % 2 === 0 ? "food" : "water";
  if (resident.kind === "merchant") return seed % 2 === 0 ? "budget" : "labor";
  if (resident.kind === "planner") return seed % 2 === 0 ? "labor" : "budget";
  if (resident.kind === "worker") return seed % 2 === 0 ? "labor" : "power";
  return RESOURCE_KINDS[seed % RESOURCE_KINDS.length]!;
}

function residentTraitTags(resident: TownResidentProfileInput): readonly string[] {
  const tags: string[] = [resident.kind];
  if (resident.ontologyTypeId?.includes("patient")) tags.push("care_sensitive");
  if (resident.ontologyTypeId?.includes("operator")) tags.push("operator");
  if (resident.routinePhase === "commute") tags.push("mobile");
  if (resident.routinePhase === "service") tags.push("service_window");
  return tags;
}

function stableSeed(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

function centered(seed: number): number {
  return (seed % 1000) / 500 - 1;
}

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

function serviceResponseWeight(resident: TownResidentProfileInput): number {
  const ontologyBoost = resident.ontologyTypeId?.includes("patient") ? 0.25 : resident.ontologyTypeId?.includes("operator") ? -0.05 : 0;
  const phaseBoost = resident.routinePhase === "service" ? 0.18 : resident.routinePhase === "work" ? -0.08 : 0;
  return Math.max(0.4, SERVICE_RESPONSE_BY_KIND[resident.kind] + ontologyBoost + phaseBoost);
}

function inventoryResponseWeight(resident: TownResidentProfileInput, resourceId: ResourceKind): number {
  const base = RESOURCE_NEED_BY_KIND[resourceId][resident.kind] ?? 0.75;
  const ontologyBoost = resourceId === "water" && resident.ontologyTypeId?.includes("patient") ? 0.25 : 0;
  const phaseBoost = resident.routinePhase === "work" && (resourceId === "labor" || resourceId === "power") ? 0.15 : 0;
  return Math.max(0.35, base + ontologyBoost + phaseBoost);
}

function residentReliefWeight(resident: TownResidentProfileInput): number {
  const kindBoost = resident.kind === "patient" ? 1.35 : resident.kind === "elder" ? 1.22 : resident.kind === "child" ? 1.14 : 1;
  const ontologyBoost = resident.ontologyTypeId?.includes("patient") ? 0.2 : resident.ontologyTypeId?.includes("resident") ? 0.08 : 0;
  const phaseBoost = resident.routinePhase === "service" ? 0.22 : resident.routinePhase === "commute" ? 0.08 : 0;
  return Math.max(0.55, kindBoost + ontologyBoost + phaseBoost);
}

function stressSensitivity(resident: TownResidentProfileInput): number {
  const kindBoost = resident.kind === "patient" ? 1.32 : resident.kind === "elder" ? 1.22 : resident.kind === "child" ? 1.12 : resident.kind === "planner" ? 0.86 : 1;
  const ontologyBoost = resident.ontologyTypeId?.includes("patient") ? 0.18 : resident.ontologyTypeId?.includes("operator") ? -0.06 : 0;
  const phaseBoost = resident.routinePhase === "commute" ? 0.16 : resident.routinePhase === "service" ? 0.12 : resident.routinePhase === "home" ? -0.08 : 0;
  return Math.max(0.45, kindBoost + ontologyBoost + phaseBoost);
}

function serviceDemandWeight(resident: TownResidentProfileInput): number {
  const kindBoost = resident.kind === "patient" ? 1.36 : resident.kind === "elder" ? 1.18 : resident.kind === "child" ? 1.14 : resident.kind === "merchant" ? 0.92 : 1;
  const ontologyBoost = resident.ontologyTypeId?.includes("patient") ? 0.2 : resident.ontologyTypeId?.includes("operator") ? -0.05 : 0;
  const phaseBoost = resident.routinePhase === "service" ? -0.08 : resident.routinePhase === "work" ? 0.08 : 0;
  return Math.max(0.5, kindBoost + ontologyBoost + phaseBoost);
}

function mobilitySensitivity(resident: TownResidentProfileInput): number {
  const kindBoost = resident.kind === "elder" ? 1.2 : resident.kind === "patient" ? 1.28 : resident.kind === "worker" ? 0.9 : 1;
  const phaseBoost = resident.routinePhase === "commute" ? 1.15 : resident.routinePhase === "home" ? 0.88 : 1;
  return Math.max(0.55, kindBoost * phaseBoost);
}
