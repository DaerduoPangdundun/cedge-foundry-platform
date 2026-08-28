import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownBoostServicesRequest, buildTownBufferInventoryRequest, buildTownCancelPolicyEffectsRequest, buildTownHouseholdIncomeSupportRequest, buildTownRecommendationRequest, buildTownResidentReliefRequest, targetObjectIdsFromTickRequest } from "./townPolicyIntent";
import type { TownDistrict, TownRecommendation, TownSimulationSnapshot } from "./townSimulationTypes";

describe("buildTownBoostServicesRequest", () => {
  it("targets the current utility district from the snapshot", () => {
    const request = buildTownBoostServicesRequest(createDraftTownSnapshot(0));

    expect(request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.adjust_services",
      parameters: {
        outputMultiplier: 1.5,
        regionIds: ["utility-ring"],
        residentCohortIds: ["cohort-elder-utility-ring"]
      },
      targetObjectIds: ["utility-ring", "cohort-elder-utility-ring"]
    });
  });

  it("falls back to the most stressed district when no utility district exists", () => {
    const snapshot = snapshotWithDistricts([
      district("homes", "residential", 0.4),
      district("market", "market", 0.81),
      district("works", "industry", 0.7)
    ]);

    const request = buildTownBoostServicesRequest(snapshot);

    expect(request.intents?.[0]?.targetObjectIds).toEqual(["market"]);
    expect(request.intents?.[0]?.parameters).toMatchObject({
      regionIds: ["market"]
    });
  });

  it("targets a queued service facility before generic utility service", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const request = buildTownBoostServicesRequest({
      ...snapshot,
      facilities: snapshot.facilities.map((facility) => (
        facility.id === clinic.id
          ? { ...facility, serviceCapacity: 2, serviceDemandCount: 3, serviceQueueState: "watch", serviceServedCount: 2, serviceWaitingCount: 1 }
          : facility
      ))
    });

    expect(request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.adjust_services",
      parameters: {
        facilityIds: [clinic.id],
        focus: "service_capacity_queue",
        outputMultiplier: 1.35,
        serviceCapacity: 2,
        serviceDemandCount: 3,
        serviceQueueState: "watch",
        serviceWaitingCount: 1
      },
      targetObjectIds: [clinic.id]
    });
  });
});

describe("buildTownBufferInventoryRequest", () => {
  it("targets the most stressed district and most pressured resource", () => {
    const snapshot = {
      ...createDraftTownSnapshot(0),
      districts: [
        district("homes", "residential", 0.4),
        district("market", "market", 0.82)
      ],
      resources: createDraftTownSnapshot(0).resources.map((resource) => (
        resource.kind === "food"
          ? { ...resource, current: 10, capacity: 100, trendPerHour: -8, warningAt: 0.4 }
          : { ...resource, current: resource.capacity, trendPerHour: 0 }
      ))
    };

    expect(buildTownBufferInventoryRequest(snapshot).intents?.[0]).toEqual({
      actionTypeId: "town.policy.adjust_inventory",
      parameters: {
        amount: 30,
        regionIds: ["market"],
        residentCohortIds: [],
        resourceId: "food"
      },
      targetObjectIds: ["market"]
    });
  });

  it("returns a passive request when no target district exists", () => {
    expect(buildTownBufferInventoryRequest({
      ...createDraftTownSnapshot(0),
      districts: []
    })).toEqual({});
  });
});

describe("buildTownResidentReliefRequest", () => {
  it("targets stressed residents with their cohorts and districts", () => {
    const snapshot = createDraftTownSnapshot(0);
    const request = buildTownResidentReliefRequest(snapshot);
    const intent = request.intents?.[0];
    const residentIds = intent?.parameters?.residentIds;
    const householdIds = intent?.parameters?.householdIds;
    const residentCohortIds = intent?.parameters?.residentCohortIds;
    const regionIds = intent?.parameters?.regionIds;

    expect(intent?.actionTypeId).toBe("town.policy.resident_relief");
    expect(residentIds).toHaveLength(3);
    expect(householdIds).toEqual(expect.arrayContaining([
      expect.stringMatching(/^household-/)
    ]));
    expect(residentCohortIds).toEqual(expect.arrayContaining([
      expect.stringMatching(/^cohort-/)
    ]));
    expect(regionIds).toEqual(expect.arrayContaining([
      expect.stringMatching(/^(homes|utility|market|clinic|workshop)-/)
    ]));
    expect(intent?.targetObjectIds).toEqual(expect.arrayContaining([
      ...(Array.isArray(residentIds) ? residentIds : [])
    ]));
    expect(intent?.parameters).toMatchObject({
      focus: "stressed_residents",
      reliefMultiplier: 1.2,
      serviceNeedThreshold: 0.55
    });
  });

  it("uses household pressure to prioritize relief before individual residents cross thresholds", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const memberIds = new Set(household.residentIds);
    const request = buildTownResidentReliefRequest({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        careNeed: 0.82,
        resourceNeed: 0.78,
        stress: 0.81
      }],
      residentSamples: snapshot.residentSamples.map((resident) => (
        memberIds.has(resident.id)
          ? { ...resident, serviceNeed: 0.3, stress: 0.3 }
          : { ...resident, serviceNeed: 0.2, stress: 0.2 }
      ))
    });

    expect(request.intents?.[0]?.parameters?.householdIds).toEqual([household.id]);
    expect(request.intents?.[0]?.parameters?.residentIds).toEqual(expect.arrayContaining([...household.residentIds]));
    expect(request.intents?.[0]?.targetObjectIds).toEqual(expect.arrayContaining([household.id]));
  });

  it("uses household budget pressure as an early relief trigger", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const memberIds = new Set(household.residentIds);
    const request = buildTownResidentReliefRequest({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.86,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      }],
      residentSamples: snapshot.residentSamples.map((resident) => (
        memberIds.has(resident.id)
          ? { ...resident, serviceNeed: 0.3, stress: 0.3 }
          : { ...resident, serviceNeed: 0.2, stress: 0.2 }
      ))
    });

    expect(request.intents?.[0]?.parameters?.householdIds).toEqual([household.id]);
    expect(request.intents?.[0]?.parameters?.residentIds).toEqual(expect.arrayContaining([...household.residentIds]));
  });


  it("returns a passive request when no resident needs relief", () => {
    const base = createDraftTownSnapshot(0);
    const snapshot = {
      ...base,
      residentHouseholds: base.residentHouseholds?.map((household) => ({
        ...household,
        budgetPressure: 0.2,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      })),
      residentSamples: base.residentSamples.map((resident) => ({
        ...resident,
        serviceNeed: 0.2,
        stress: 0.2
      }))
    };

    expect(buildTownResidentReliefRequest(snapshot)).toEqual({});
  });

  it("honors priority resident ids before pressure score ordering", () => {
    const snapshot = createDraftTownSnapshot(0);
    const priorityResident = snapshot.residentSamples.find((resident) => resident.kind === "worker")!;
    const stressedSnapshot = {
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === priorityResident.id
          ? { ...resident, serviceNeed: 0.56, stress: 0.56 }
          : { ...resident, serviceNeed: 0.9, stress: 0.9 }
      ))
    };

    const request = buildTownResidentReliefRequest(stressedSnapshot, {
      priorityResidentIds: [priorityResident.id]
    });

    expect(request.intents?.[0]?.parameters?.residentIds).toEqual(expect.arrayContaining([priorityResident.id]));
    expect((request.intents?.[0]?.parameters?.residentIds as readonly string[] | undefined)?.[0]).toBe(priorityResident.id);
  });

  it("includes explicit priority residents even before they cross relief thresholds", () => {
    const snapshot = createDraftTownSnapshot(0);
    const priorityResident = snapshot.residentSamples.find((resident) => resident.kind === "worker")!;
    const calm = {
      ...snapshot,
      residentHouseholds: snapshot.residentHouseholds?.map((household) => ({
        ...household,
        budgetPressure: 0.2,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      })),
      residentSamples: snapshot.residentSamples.map((resident) => ({
        ...resident,
        serviceNeed: 0.2,
        stress: 0.2
      }))
    };

    const request = buildTownResidentReliefRequest(calm, {
      priorityResidentIds: [priorityResident.id]
    });

    expect(request.intents?.[0]?.parameters?.residentIds).toEqual([priorityResident.id]);
    expect(request.intents?.[0]?.targetObjectIds).toContain(priorityResident.id);
  });

  it("allows resident relief intensity to be tuned by feedback control", () => {
    const request = buildTownResidentReliefRequest(createDraftTownSnapshot(0), {
      reliefMultiplier: 1.45
    });

    expect(request.intents?.[0]?.parameters?.reliefMultiplier).toBe(1.45);
  });

  it("attaches resident selection evidence to resident relief intents", () => {
    const request = buildTownResidentReliefRequest(createDraftTownSnapshot(0), {
      evidenceEventId: "event-selection-focus",
      evidenceSource: "policy_event",
      priorityResidentIds: [createDraftTownSnapshot(0).residentSamples[0]!.id]
    });

    expect(request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      evidenceEventId: "event-selection-focus",
      evidenceSource: "policy_event"
    });
  });
});

describe("buildTownHouseholdIncomeSupportRequest", () => {
  it("targets households with budget pressure or weak income stability", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const request = buildTownHouseholdIncomeSupportRequest({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.82,
        incomeStability: 0.48
      }]
    });

    expect(request.intents?.[0]).toEqual({
      actionTypeId: "town.policy.household_income_support",
      parameters: {
        budgetPressureThreshold: 0.55,
        focus: "household_income",
        householdIds: [household.id],
        regionIds: [household.homeDistrictId],
        supportMultiplier: 1.15
      },
      targetObjectIds: [household.id, household.homeDistrictId]
    });
  });

  it("returns a passive request when household economy is stable", () => {
    const snapshot = createDraftTownSnapshot(0);

    expect(buildTownHouseholdIncomeSupportRequest({
      ...snapshot,
      residentHouseholds: snapshot.residentHouseholds?.map((household) => ({
        ...household,
        budgetPressure: 0.2,
        incomeStability: 0.8
      }))
    })).toEqual({});
  });
});

describe("buildTownCancelPolicyEffectsRequest", () => {
  it("targets active API policy effect ids", () => {
    const request = buildTownCancelPolicyEffectsRequest({
      ...createDraftTownSnapshot(0),
      policyLevers: [
        { activeEffectCount: 1, activeEffectIds: ["policy-effect:intent-service"], effectStatus: "active", id: "public-services", label: "Public services", remainingTicks: 2, source: "api", unit: "", value: 0.8 },
        { activeEffectCount: 1, activeEffectIds: ["policy-effect:intent-relief"], effectStatus: "active", id: "resident-relief", label: "Resident relief", remainingTicks: 1, source: "api", unit: "", value: 1 },
        { activeEffectCount: 1, activeEffectIds: ["policy-effect:intent-household-income"], effectStatus: "active", id: "household-income", label: "Household income", remainingTicks: 1, source: "api", unit: "", value: 0.575 },
        { id: "inventory-buffer", label: "Inventory buffer", unit: "h", value: 18 }
      ]
    });

    expect(request.intents?.[0]).toEqual({
      actionTypeId: "town.policy.cancel_effects",
      parameters: {
        effectIds: ["policy-effect:intent-service", "policy-effect:intent-relief", "policy-effect:intent-household-income"],
        focus: "active_policy_effects"
      },
      targetObjectIds: ["policy-effect:intent-service", "policy-effect:intent-relief", "policy-effect:intent-household-income"]
    });
  });

  it("returns a passive request when no active policy effects are exposed", () => {
    expect(buildTownCancelPolicyEffectsRequest(createDraftTownSnapshot(0))).toEqual({});
  });
});

describe("buildTownRecommendationRequest", () => {
  it("preserves recommendation evidence and priority score on the action intent", () => {
    const recommendation: TownRecommendation = {
      actionTypeId: "town.policy.resident_relief",
      confidence: 0.82,
      evidenceEventId: "event-rec",
      evidenceSource: "proposal_evidence",
      id: "rec-relief",
      parameters: {
        residentIds: ["resident-a"],
        reliefMultiplier: 1.3
      },
      priorityScore: 0.79,
      rationale: "Backend recommendation",
      targetObjectIds: ["resident-a"],
      title: "Resident relief"
    };

    expect(buildTownRecommendationRequest(recommendation).intents?.[0]).toEqual({
      actionTypeId: "town.policy.resident_relief",
      evidenceEventId: "event-rec",
      evidenceSource: "proposal_evidence",
      parameters: {
        residentIds: ["resident-a"],
        reliefMultiplier: 1.3
      },
      priorityScore: 0.79,
      targetObjectIds: ["resident-a"]
    });
  });
});

describe("targetObjectIdsFromTickRequest", () => {
  it("extracts unique target ids from all request intents", () => {
    expect(targetObjectIdsFromTickRequest({
      intents: [
        {
          actionTypeId: "town.policy.adjust_services",
          parameters: {},
          targetObjectIds: ["utility", "market"]
        },
        {
          actionTypeId: "town.policy.adjust_inventory",
          parameters: {},
          targetObjectIds: ["market", "homes"]
        }
      ]
    })).toEqual(["utility", "market", "homes"]);
  });

  it("returns an empty list for passive ticks", () => {
    expect(targetObjectIdsFromTickRequest({})).toEqual([]);
  });
});

function snapshotWithDistricts(districts: readonly TownDistrict[]): TownSimulationSnapshot {
  return {
    ...createDraftTownSnapshot(0),
    districts
  };
}

function district(id: string, kind: TownDistrict["kind"], stress: number): TownDistrict {
  return {
    employment: 0.5,
    health: 0.8,
    height: 100,
    id,
    kind,
    name: id,
    population: 100,
    stress,
    width: 100,
    x: 0,
    y: 0
  };
}
