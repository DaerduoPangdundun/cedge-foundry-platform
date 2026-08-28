import type {
  PolicyLever,
  ResourceKind,
  ResourceMeter,
  TownDistrict,
  TownEvent,
  TownFacility,
  TownFlow,
  TownResidentCohort,
  TownResidentCohortKind,
  TownResidentHousehold,
  TownResidentSample,
  TownSimulationSource,
  TownSimulationSnapshot
} from "./townSimulationTypes";
import { buildTownResidentRecommendations } from "./townResidentRecommendation";
import { buildTownResidentTraits } from "./townResidentProfile";

const DISTRICTS: readonly TownDistrict[] = [
  {
    id: "north-homes",
    name: "北岸住区",
    kind: "residential",
    x: 90,
    y: 78,
    width: 230,
    height: 178,
    population: 1840,
    employment: 0.72,
    health: 0.86,
    stress: 0.34
  },
  {
    id: "market-core",
    name: "集市中心",
    kind: "market",
    x: 388,
    y: 110,
    width: 230,
    height: 210,
    population: 620,
    employment: 0.91,
    health: 0.78,
    stress: 0.48
  },
  {
    id: "river-works",
    name: "河湾工坊",
    kind: "industry",
    x: 705,
    y: 118,
    width: 210,
    height: 226,
    population: 420,
    employment: 0.88,
    health: 0.69,
    stress: 0.61
  },
  {
    id: "south-homes",
    name: "南坡住区",
    kind: "residential",
    x: 160,
    y: 420,
    width: 250,
    height: 190,
    population: 2110,
    employment: 0.67,
    health: 0.82,
    stress: 0.39
  },
  {
    id: "civic-yard",
    name: "镇政广场",
    kind: "civic",
    x: 500,
    y: 420,
    width: 188,
    height: 160,
    population: 180,
    employment: 0.96,
    health: 0.9,
    stress: 0.28
  },
  {
    id: "utility-ring",
    name: "公用设施环",
    kind: "utility",
    x: 760,
    y: 435,
    width: 160,
    height: 148,
    population: 90,
    employment: 0.8,
    health: 0.74,
    stress: 0.55
  }
];

const FACILITIES: readonly TownFacility[] = [
  { id: "water-plant", name: "水厂", kind: "water", x: 806, y: 520, load: 0.64 },
  { id: "substation", name: "变电站", kind: "power", x: 840, y: 210, load: 0.71 },
  { id: "grain-depot", name: "粮仓", kind: "warehouse", x: 472, y: 244, load: 0.57 },
  { id: "clinic", name: "诊所", kind: "clinic", x: 575, y: 500, load: 0.46 },
  { id: "trade-post", name: "商站", kind: "market", x: 502, y: 168, load: 0.69 }
];

const FLOW_BLUEPRINTS: readonly Omit<TownFlow, "progress" | "intensity">[] = [
  {
    id: "water-to-south",
    kind: "water",
    label: "供水",
    from: { x: 806, y: 520 },
    to: { x: 286, y: 516 }
  },
  {
    id: "power-to-market",
    kind: "power",
    label: "供电",
    from: { x: 840, y: 210 },
    to: { x: 504, y: 216 }
  },
  {
    id: "food-to-north",
    kind: "food",
    label: "配给",
    from: { x: 472, y: 244 },
    to: { x: 205, y: 166 }
  },
  {
    id: "labor-to-works",
    kind: "labor",
    label: "通勤",
    from: { x: 286, y: 516 },
    to: { x: 810, y: 230 }
  },
  {
    id: "budget-to-civic",
    kind: "budget",
    label: "预算",
    from: { x: 502, y: 168 },
    to: { x: 594, y: 500 }
  }
];

const POLICY_LEVERS: readonly PolicyLever[] = [
  { id: "public-services", label: "公共服务", value: 0.62, unit: "" },
  { id: "industrial-output", label: "工坊产能", value: 0.71, unit: "" },
  { id: "inventory-buffer", label: "库存缓冲", value: 18, unit: "h" }
];

const RESIDENT_COHORT_BLUEPRINTS: readonly {
  readonly districtId: string;
  readonly homeDistrictId: string;
  readonly kind: TownResidentCohortKind;
  readonly name: string;
  readonly serviceNeed: number;
  readonly share: number;
  readonly workDistrictId?: string;
}[] = [
  { districtId: "north-homes", homeDistrictId: "north-homes", kind: "worker", name: "North service workers", serviceNeed: 0.42, share: 0.18, workDistrictId: "market-core" },
  { districtId: "north-homes", homeDistrictId: "north-homes", kind: "child", name: "North students", serviceNeed: 0.52, share: 0.12, workDistrictId: "civic-yard" },
  { districtId: "south-homes", homeDistrictId: "south-homes", kind: "worker", name: "South commuters", serviceNeed: 0.46, share: 0.2, workDistrictId: "river-works" },
  { districtId: "market-core", homeDistrictId: "market-core", kind: "merchant", name: "Market households", serviceNeed: 0.38, share: 0.16, workDistrictId: "market-core" },
  { districtId: "civic-yard", homeDistrictId: "civic-yard", kind: "planner", name: "Civic staff", serviceNeed: 0.34, share: 0.3, workDistrictId: "civic-yard" },
  { districtId: "utility-ring", homeDistrictId: "utility-ring", kind: "elder", name: "Utility edge residents", serviceNeed: 0.68, share: 0.28, workDistrictId: "clinic" }
];

export function createDraftTownSnapshot(elapsedSeconds = 0, source: TownSimulationSource = draftSource()): TownSimulationSnapshot {
  const tick = Math.floor(elapsedSeconds * 4);
  const simulatedHour = (6 + elapsedSeconds * 0.08) % 24;
  const pressure = wave(elapsedSeconds, 0.38, 0.5, 0.5);
  const residentCohorts = createResidentCohorts(elapsedSeconds, pressure);
  const residentSamples = assignResidentHouseholds(createResidentSamples(elapsedSeconds, pressure, residentCohorts));

  const snapshot: TownSimulationSnapshot = {
    id: "draft-town-001",
    label: "小镇原型 001",
    tick,
    simulatedHour,
    speed: 4,
    resources: createResources(elapsedSeconds, pressure),
    districts: createDistricts(elapsedSeconds, pressure),
    facilities: createFacilities(elapsedSeconds),
    residentCohorts,
    residentHouseholds: createResidentHouseholds(residentSamples),
    residentSamples,
    flows: createFlows(elapsedSeconds, pressure),
    events: createEvents(tick, pressure),
    recommendations: [],
    policyLevers: POLICY_LEVERS,
    source
  };

  return {
    ...snapshot,
    recommendations: buildTownResidentRecommendations(snapshot)
  };
}

export function draftSource(detail = "本地草稿运行态"): TownSimulationSource {
  return {
    authority: "client_projection",
    mode: "draft",
    label: "Draft",
    detail
  };
}

function createResources(elapsedSeconds: number, pressure: number): readonly ResourceMeter[] {
  return [
    meter("power", "电力", "MW", 76 + wave(elapsedSeconds, 0.7, 9, 0), 110, 2.4, 0.25),
    meter("water", "供水", "m3/h", 188 + wave(elapsedSeconds, 0.42, 18, 2), 260, -3.8 * pressure, 0.35),
    meter("food", "食品", "t", 44 + wave(elapsedSeconds, 0.28, 5, 4), 72, -1.7, 0.4),
    meter("labor", "劳动力", "%", 82 + wave(elapsedSeconds, 0.22, 6, 8), 100, 1.2, 0.55),
    meter("budget", "预算", "k", 312 + wave(elapsedSeconds, 0.16, 24, 12), 480, -6.5, 0.3)
  ];
}

function createDistricts(elapsedSeconds: number, pressure: number): readonly TownDistrict[] {
  return DISTRICTS.map((district, index) => {
    const stress = clamp01(district.stress + pressure * 0.16 + wave(elapsedSeconds, 0.2 + index * 0.03, 0.05, index));
    const health = clamp01(district.health - Math.max(0, stress - 0.55) * 0.16);
    return {
      ...district,
      health,
      stress
    };
  });
}

function createFacilities(elapsedSeconds: number): readonly TownFacility[] {
  return FACILITIES.map((facility, index) => ({
    ...facility,
    load: clamp01(facility.load + wave(elapsedSeconds, 0.24 + index * 0.03, 0.08, index * 2))
  }));
}

function createResidentCohorts(elapsedSeconds: number, pressure: number): readonly TownResidentCohort[] {
  const districts = createDistricts(elapsedSeconds, pressure);
  const districtsById = new Map(districts.map((district) => [district.id, district]));
  return RESIDENT_COHORT_BLUEPRINTS.map((cohort, index) => {
    const district = districtsById.get(cohort.districtId) ?? districts[0]!;
    const stress = clamp01(district.stress + cohort.serviceNeed * 0.12 + pressure * 0.08 + wave(elapsedSeconds, 0.18 + index * 0.02, 0.03, index));
    return {
      ...cohort,
      id: `cohort-${cohort.kind}-${cohort.districtId}`,
      objectTypeId: "town_resident_cohort",
      health: clamp01(district.health - Math.max(0, stress - 0.58) * 0.18),
      mobility: clamp01(district.employment + (cohort.workDistrictId ? 0.08 : -0.04) - stress * 0.12),
      serviceNeed: clamp01(cohort.serviceNeed + pressure * 0.1),
      size: Math.max(1, Math.round(district.population * cohort.share)),
      stress
    };
  });
}

function createResidentSamples(
  elapsedSeconds: number,
  pressure: number,
  cohorts = createResidentCohorts(elapsedSeconds, pressure)
): readonly TownResidentSample[] {
  return cohorts.flatMap((cohort, cohortIndex) => {
    const sampleCount = Math.min(3, Math.max(1, Math.ceil(cohort.size / 220)));
    return Array.from({ length: sampleCount }, (_, sampleIndex) => {
      const variation = (sampleIndex - (sampleCount - 1) / 2) * 0.035;
      const commuteBias = wave(elapsedSeconds, 0.11 + cohortIndex * 0.01, 0.5, sampleIndex);
      const id = `resident-${cohort.kind}-${cohort.districtId}-${sampleIndex + 1}`;
      const ontologyTypeId = `ontology:${cohort.kind}`;
      const routinePhase = routinePhaseForResident(cohort, commuteBias);
      return {
        id,
        objectTypeId: "town_resident_sample",
        ontologyTypeId,
        name: `${cohort.name} #${sampleIndex + 1}`,
        cohortId: cohort.id,
        kind: cohort.kind,
        homeDistrictId: cohort.homeDistrictId,
        currentDistrictId: currentDistrictForResident(cohort, commuteBias),
        workDistrictId: cohort.workDistrictId,
        health: clamp01(cohort.health - Math.max(0, variation)),
        stress: clamp01(cohort.stress + variation + pressure * 0.025),
        mobility: clamp01(cohort.mobility - Math.abs(variation)),
        serviceNeed: clamp01(cohort.serviceNeed + Math.abs(variation)),
        routinePhase,
        traits: buildTownResidentTraits({
          id,
          kind: cohort.kind,
          ontologyTypeId,
          routinePhase
        })
      };
    });
  });
}

function assignResidentHouseholds(residents: readonly TownResidentSample[]): readonly TownResidentSample[] {
  const homeCounts = new Map<string, number>();
  return residents.map((resident) => {
    const count = homeCounts.get(resident.homeDistrictId) ?? 0;
    homeCounts.set(resident.homeDistrictId, count + 1);
    return {
      ...resident,
      householdId: `household-${resident.homeDistrictId}-${Math.floor(count / 2) + 1}`
    };
  });
}

function createResidentHouseholds(residents: readonly TownResidentSample[]): readonly TownResidentHousehold[] {
  const byHousehold = new Map<string, TownResidentSample[]>();
  for (const resident of residents) {
    if (!resident.householdId) continue;
    byHousehold.set(resident.householdId, [...(byHousehold.get(resident.householdId) ?? []), resident]);
  }
  return [...byHousehold.entries()].map(([id, members]) => {
    const homeDistrictId = members[0]?.homeDistrictId ?? "unknown";
    const stress = average(members.map((resident) => resident.stress));
    const careNeed = average(members.map((resident) => resident.serviceNeed * (resident.traits?.carePriority ?? 1)));
    const resourceNeed = average(members.map((resident) => resident.serviceNeed * (resident.traits?.serviceDemandWeight ?? 1)));
    const incomeStability = average(members.map((resident) => (
      resident.kind === "worker" || resident.kind === "merchant" || resident.kind === "planner" ? 0.72 : 0.48
    )));
    const budgetPressure = clamp01((1 - incomeStability) * 0.62 + resourceNeed * 0.28 + stress * 0.1);
    return {
      id,
      objectTypeId: "town_resident_household",
      name: `${homeDistrictId} household ${id.split("-").at(-1) ?? "1"}`,
      homeDistrictId,
      residentIds: members.map((resident) => resident.id),
      budgetPressure,
      careNeed: clamp01(careNeed),
      incomeStability: clamp01(incomeStability),
      resourceNeed: clamp01(resourceNeed),
      stress: clamp01(stress)
    };
  });
}

function currentDistrictForResident(cohort: TownResidentCohort, commuteBias: number): string {
  if (!cohort.workDistrictId) return cohort.homeDistrictId;
  if (commuteBias > 0.32) return cohort.workDistrictId;
  if (commuteBias < -0.34) return cohort.homeDistrictId;
  return cohort.districtId;
}

function routinePhaseForResident(cohort: TownResidentCohort, commuteBias: number): TownResidentSample["routinePhase"] {
  if (cohort.kind === "elder" || cohort.kind === "patient") return "service";
  if (!cohort.workDistrictId) return "home";
  if (Math.abs(commuteBias) <= 0.34) return "commute";
  return commuteBias > 0 ? "work" : "home";
}

function createFlows(elapsedSeconds: number, pressure: number): readonly TownFlow[] {
  return FLOW_BLUEPRINTS.map((flow, index) => ({
    ...flow,
    progress: (elapsedSeconds * (0.08 + index * 0.018) + index * 0.2) % 1,
    intensity: clamp01(0.52 + pressure * 0.26 + wave(elapsedSeconds, 0.31, 0.16, index))
  }));
}

function createEvents(tick: number, pressure: number): readonly TownEvent[] {
  const events: TownEvent[] = [
    {
      id: `market-balance-${tick}`,
      severity: pressure > 0.7 ? "watch" : "info",
      title: pressure > 0.7 ? "集市补给波动" : "集市吞吐稳定",
      districtId: "market-core",
      tick
    },
    {
      id: `utility-load-${tick}`,
      severity: pressure > 0.78 ? "risk" : "watch",
      title: pressure > 0.78 ? "公用设施负荷偏高" : "设施负荷可控",
      districtId: "utility-ring",
      tick
    }
  ];
  return events;
}

function meter(
  kind: ResourceKind,
  label: string,
  unit: string,
  current: number,
  capacity: number,
  trendPerHour: number,
  warningAt: number
): ResourceMeter {
  return {
    kind,
    label,
    unit,
    current: Math.round(clamp(current, 0, capacity) * 10) / 10,
    capacity,
    trendPerHour,
    warningAt
  };
}

function wave(elapsedSeconds: number, speed: number, amplitude: number, phase: number): number {
  return Math.sin(elapsedSeconds * speed + phase) * amplitude;
}

function average(values: readonly number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}
