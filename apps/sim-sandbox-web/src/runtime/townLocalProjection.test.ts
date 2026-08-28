import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { projectTownLocalTick } from "./townLocalProjection";
import { buildTownBoostServicesRequest, buildTownResidentReliefRequest } from "./townPolicyIntent";
import { buildTownHouseholdIncomeSupportRecommendation, buildTownResidentReliefRecommendation } from "./townResidentRecommendation";
import { tickRequestForRecommendation } from "./useTownSimulation";

describe("projectTownLocalTick", () => {
  it("applies service relief to targeted resident cohorts and samples", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before, buildTownBoostServicesRequest(before));

    const beforeCohort = before.residentCohorts.find((cohort) => cohort.id === "cohort-elder-utility-ring")!;
    const afterCohort = after.residentCohorts.find((cohort) => cohort.id === beforeCohort.id)!;
    const beforeResident = before.residentSamples.find((resident) => resident.cohortId === beforeCohort.id)!;
    const afterResident = after.residentSamples.find((resident) => resident.id === beforeResident.id)!;

    expect(after.tick).toBe(before.tick + 1);
    expect(after.source.label).toBe("Draft projection");
    expect(after.source.authority).toBe("client_projection");
    expect(after.source.committedTicks).toBeUndefined();
    expect(afterCohort.stress).toBeLessThan(beforeCohort.stress);
    expect(afterCohort.serviceNeed).toBeLessThan(beforeCohort.serviceNeed);
    expect(afterResident.stress).toBeLessThan(beforeResident.stress);
    expect(afterResident.serviceNeed).toBeLessThan(beforeResident.serviceNeed);
  });

  it("buffers inventory and relieves residents connected to the target district", () => {
    const before = createDraftTownSnapshot(0);
    const targetResident = before.residentSamples.find((resident) => resident.currentDistrictId === "market-core" || resident.workDistrictId === "market-core")!;

    const after = projectTownLocalTick(before, {
      intents: [{
        actionTypeId: "town.policy.adjust_inventory",
        parameters: {
          amount: 24,
          regionIds: ["market-core"],
          resourceId: "food"
        },
        targetObjectIds: ["market-core"]
      }]
    });

    const afterResident = after.residentSamples.find((resident) => resident.id === targetResident.id)!;

    expect(after.resources.find((resource) => resource.kind === "food")?.current).toBeGreaterThan(before.resources.find((resource) => resource.kind === "food")!.current);
    expect(afterResident.serviceNeed).toBeLessThan(targetResident.serviceNeed);
    expect(afterResident.stress).toBeLessThan(targetResident.stress);
  });

  it("drains resources from projected facility load during local ticks", () => {
    const before = createDraftTownSnapshot(0);
    const flatResources = before.resources.map((resource) => ({
      ...resource,
      current: resource.capacity,
      trendPerHour: 0
    }));
    const highLoadFacilities = before.facilities.map((facility) => ({
      ...facility,
      load: 0.95
    }));

    const after = projectTownLocalTick({
      ...before,
      facilities: highLoadFacilities,
      resources: flatResources
    });

    expect(after.resources.find((resource) => resource.kind === "power")?.current).toBeLessThan(flatResources.find((resource) => resource.kind === "power")!.current);
    expect(after.resources.find((resource) => resource.kind === "water")?.current).toBeLessThan(flatResources.find((resource) => resource.kind === "water")!.current);
  });

  it("uses resident kind and routine phase to weight service relief", () => {
    const before = createDraftTownSnapshot(0);
    const elder = before.residentSamples.find((resident) => resident.kind === "elder")!;
    const merchant = before.residentSamples.find((resident) => resident.kind === "merchant")!;

    const after = projectTownLocalTick(before, {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        parameters: {
          outputMultiplier: 1.5,
          residentIds: [elder.id, merchant.id]
        },
        targetObjectIds: [elder.id, merchant.id]
      }]
    });

    const elderAfter = after.residentSamples.find((resident) => resident.id === elder.id)!;
    const merchantAfter = after.residentSamples.find((resident) => resident.id === merchant.id)!;

    expect(stressRelief(elder, elderAfter)).toBeGreaterThan(stressRelief(merchant, merchantAfter));
  });

  it("projects facility-targeted service capacity into local queue and resident relief", () => {
    const before = createDraftTownSnapshot(0);
    const elder = before.residentSamples.find((resident) => resident.kind === "elder")!;
    const waitingResident = {
      ...elder,
      id: "resident-waiting-at-clinic",
      serviceFacilityId: "clinic",
      serviceNeed: 0.8,
      serviceOutcome: "waiting" as const,
      serviceWaitPressure: 1,
      stress: 0.82
    };
    const queuedClinic = {
      ...before.facilities.find((facility) => facility.id === "clinic")!,
      serviceCapacity: 2,
      serviceDemandCount: 5,
      serviceQueueState: "critical" as const,
      serviceServedCount: 2,
      serviceWaitingCount: 3
    };

    const after = projectTownLocalTick({
      ...before,
      facilities: before.facilities.map((facility) => (facility.id === queuedClinic.id ? queuedClinic : facility)),
      residentSamples: [waitingResident],
      simulatedHour: 9.75
    }, buildTownBoostServicesRequest({
      ...before,
      facilities: before.facilities.map((facility) => (facility.id === queuedClinic.id ? queuedClinic : facility))
    }));

    const clinicAfter = after.facilities.find((facility) => facility.id === "clinic")!;
    const residentAfter = after.residentSamples.find((resident) => resident.id === waitingResident.id)!;

    expect(clinicAfter.serviceCapacity).toBeGreaterThan(queuedClinic.serviceCapacity);
    expect(clinicAfter.serviceWaitingCount).toBeLessThan(queuedClinic.serviceWaitingCount);
    expect(residentAfter.serviceOutcome).toBe("served");
    expect(residentAfter.serviceWaitPressure).toBeLessThan(waitingResident.serviceWaitPressure);
    expect(residentAfter.stress).toBeLessThan(waitingResident.stress);
  });

  it("uses resource kind to weight inventory relief by resident need profile", () => {
    const before = createDraftTownSnapshot(0);
    const child = before.residentSamples.find((resident) => resident.kind === "child")!;
    const planner = before.residentSamples.find((resident) => resident.kind === "planner")!;

    const after = projectTownLocalTick(before, {
      intents: [{
        actionTypeId: "town.policy.adjust_inventory",
        parameters: {
          amount: 20,
          residentIds: [child.id, planner.id],
          resourceId: "food"
        },
        targetObjectIds: [child.id, planner.id]
      }]
    });

    const childAfter = after.residentSamples.find((resident) => resident.id === child.id)!;
    const plannerAfter = after.residentSamples.find((resident) => resident.id === planner.id)!;

    expect(needRelief(child, childAfter)).toBeGreaterThan(needRelief(planner, plannerAfter));
  });

  it("projects natural resident drift from ontology profile, resources, district pressure, and routine", () => {
    const before = createDraftTownSnapshot(0);
    const base = before.residentSamples[0]!;
    const patient = {
      ...base,
      id: "resident-patient-chronic",
      kind: "worker" as const,
      name: "Chronic patient",
      ontologyTypeId: "ontology:patient.chronic",
      currentDistrictId: "utility-ring",
      routinePhase: "work" as const,
      serviceNeed: 0.4,
      stress: 0.4
    };
    const worker = {
      ...base,
      id: "resident-worker-operator",
      kind: "worker" as const,
      name: "Utility operator",
      ontologyTypeId: "ontology:worker.operator",
      currentDistrictId: "utility-ring",
      routinePhase: "work" as const,
      serviceNeed: 0.4,
      stress: 0.4
    };

    const after = projectTownLocalTick({
      ...before,
      districts: before.districts.map((district) => (
        district.id === "utility-ring" ? { ...district, stress: 0.82 } : district
      )),
      resources: before.resources.map((resource) => ({ ...resource, current: 0 })),
      simulatedHour: 8.75,
      residentSamples: [patient, worker]
    });

    const patientAfter = after.residentSamples.find((resident) => resident.id === patient.id)!;
    const workerAfter = after.residentSamples.find((resident) => resident.id === worker.id)!;

    expect(patientAfter.stress).toBeGreaterThan(patient.stress);
    expect(patientAfter.serviceNeed).toBeGreaterThan(patient.serviceNeed);
    expect(stressIncrease(patient, patientAfter)).toBeGreaterThan(stressIncrease(worker, workerAfter));
    expect(needIncrease(patient, patientAfter)).toBeGreaterThan(needIncrease(worker, workerAfter));
  });

  it("uses individual traits when two residents share the same ontology type", () => {
    const before = createDraftTownSnapshot(0);
    const base = before.residentSamples.find((resident) => resident.kind === "worker")!;
    const steady = {
      ...base,
      id: "resident-steady-worker",
      currentDistrictId: "utility-ring",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work" as const,
      serviceNeed: 0.4,
      stress: 0.4,
      traits: {
        behaviorSeed: 1,
        carePriority: 0.8,
        mobilityPreference: 0.9,
        resourcePriority: "labor" as const,
        serviceDemandWeight: 0.75,
        stressSensitivity: 0.75,
        tags: ["worker"]
      }
    };
    const fragile = {
      ...steady,
      id: "resident-fragile-worker",
      traits: {
        ...steady.traits,
        behaviorSeed: 2,
        resourcePriority: "water" as const,
        serviceDemandWeight: 1.35,
        stressSensitivity: 1.35,
        tags: ["worker", "care_sensitive"]
      }
    };

    const after = projectTownLocalTick({
      ...before,
      districts: before.districts.map((district) => (
        district.id === "utility-ring" ? { ...district, stress: 0.82 } : district
      )),
      resources: before.resources.map((resource) => ({ ...resource, current: 0 })),
      simulatedHour: 8.75,
      residentSamples: [steady, fragile]
    });

    const steadyAfter = after.residentSamples.find((resident) => resident.id === steady.id)!;
    const fragileAfter = after.residentSamples.find((resident) => resident.id === fragile.id)!;

    expect(stressIncrease(fragile, fragileAfter)).toBeGreaterThan(stressIncrease(steady, steadyAfter));
    expect(needIncrease(fragile, fragileAfter)).toBeGreaterThan(needIncrease(steady, steadyAfter));
  });

  it("advances resident routine location during local ticks", () => {
    const before = createDraftTownSnapshot(0);
    const worker = before.residentSamples.find((resident) => resident.kind === "worker" && resident.workDistrictId)!;
    const after = projectTownLocalTick({
      ...before,
      simulatedHour: 7.75,
      residentSamples: [{
        ...worker,
        currentDistrictId: worker.homeDistrictId,
        routinePhase: "commute"
      }]
    });

    expect(after.simulatedHour).toBe(8);
    expect(after.residentSamples[0]).toMatchObject({
      currentDistrictId: worker.workDistrictId,
      routinePhase: "work"
    });
  });

  it("feeds scheduled resident occupancy back into district stress", () => {
    const before = createDraftTownSnapshot(0);
    const worker = before.residentSamples.find((resident) => resident.kind === "worker" && resident.workDistrictId === "market-core")!;
    const commuters = Array.from({ length: 5 }, (_, index) => ({
      ...worker,
      id: `market-commuter-${index}`,
      currentDistrictId: worker.homeDistrictId,
      homeDistrictId: "north-homes",
      routinePhase: "commute" as const
    }));
    const marketBefore = before.districts.find((district) => district.id === "market-core")!;

    const after = projectTownLocalTick({
      ...before,
      districts: before.districts.map((district) => (
        district.id === "market-core" ? { ...district, stress: 0.4, health: 0.8 } : district
      )),
      simulatedHour: 8.75,
      residentSamples: commuters
    });
    const marketAfter = after.districts.find((district) => district.id === "market-core")!;

    expect(marketAfter.stress).toBeGreaterThan(0.4);
    expect(marketAfter.health).toBeLessThan(0.8);
    expect(marketAfter.stress).toBeGreaterThan(marketBefore.stress - 0.2);
  });

  it("feeds scheduled resident activity back into facility load", () => {
    const before = createDraftTownSnapshot(0);
    const elder = before.residentSamples.find((resident) => resident.kind === "elder")!;
    const clinicBefore = before.facilities.find((facility) => facility.kind === "clinic")!;
    const serviceResidents = Array.from({ length: 4 }, (_, index) => ({
      ...elder,
      id: `clinic-visitor-${index}`,
      currentDistrictId: elder.homeDistrictId,
      routinePhase: "home" as const
    }));

    const after = projectTownLocalTick({
      ...before,
      facilities: before.facilities.map((facility) => (
        facility.id === clinicBefore.id ? { ...facility, load: 0.42 } : facility
      )),
      simulatedHour: 9.75,
      residentSamples: serviceResidents
    });
    const clinicAfter = after.facilities.find((facility) => facility.id === clinicBefore.id)!;

    expect(clinicAfter.load).toBeGreaterThan(0.42);
  });

  it("constrains facility load when resources fall below warning levels", () => {
    const before = createDraftTownSnapshot(0);
    const elder = before.residentSamples.find((resident) => resident.kind === "elder")!;
    const clinic = before.facilities.find((facility) => facility.kind === "clinic")!;
    const serviceResidents = Array.from({ length: 5 }, (_, index) => ({
      ...elder,
      id: `shortage-clinic-visitor-${index}`,
      currentDistrictId: elder.homeDistrictId,
      routinePhase: "home" as const
    }));

    const healthy = projectTownLocalTick({
      ...before,
      facilities: before.facilities.map((facility) => (
        facility.id === clinic.id ? { ...facility, load: 0.7 } : facility
      )),
      resources: before.resources.map((resource) => ({ ...resource, current: resource.capacity, trendPerHour: 0 })),
      simulatedHour: 9.75,
      residentSamples: serviceResidents
    });
    const constrained = projectTownLocalTick({
      ...before,
      facilities: before.facilities.map((facility) => (
        facility.id === clinic.id ? { ...facility, load: 0.7 } : facility
      )),
      resources: before.resources.map((resource) => (
        resource.kind === "water" || resource.kind === "budget"
          ? { ...resource, current: 0, trendPerHour: 0 }
          : { ...resource, current: resource.capacity, trendPerHour: 0 }
      )),
      simulatedHour: 9.75,
      residentSamples: serviceResidents
    });

    expect(constrained.facilities.find((facility) => facility.id === clinic.id)?.load)
      .toBeLessThan(healthy.facilities.find((facility) => facility.id === clinic.id)!.load);
  });

  it("applies resident relief to stressed tracked residents", () => {
    const before = createDraftTownSnapshot(0);
    const request = buildTownResidentReliefRequest(before);
    const targetIds = new Set(request.intents?.[0]?.parameters?.residentIds as readonly string[]);
    const targetResident = before.residentSamples.find((resident) => targetIds.has(resident.id))!;
    const nonTargetResident = before.residentSamples.find((resident) => !targetIds.has(resident.id))!;

    const after = projectTownLocalTick(before, request);
    const targetAfter = after.residentSamples.find((resident) => resident.id === targetResident.id)!;
    const nonTargetAfter = after.residentSamples.find((resident) => resident.id === nonTargetResident.id)!;

    expect(targetAfter.stress).toBeLessThan(targetResident.stress);
    expect(targetAfter.serviceNeed).toBeLessThan(targetResident.serviceNeed);
    expect(stressRelief(targetResident, targetAfter)).toBeGreaterThanOrEqual(stressRelief(nonTargetResident, nonTargetAfter));
  });

  it("applies resident relief from a recommendation tick request", () => {
    const before = createDraftTownSnapshot(0);
    const recommendation = {
      ...buildTownResidentReliefRecommendation(before)!,
      evidenceEventId: "event-resident-relief",
      evidenceSource: "proposal_evidence" as const,
      priorityScore: 0.78
    };
    const request = tickRequestForRecommendation(recommendation);
    const targetIds = new Set(request.intents?.[0]?.parameters?.residentIds as readonly string[]);
    const targetResident = before.residentSamples.find((resident) => targetIds.has(resident.id))!;

    const after = projectTownLocalTick(before, request);
    const targetAfter = after.residentSamples.find((resident) => resident.id === targetResident.id)!;

    expect(request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      evidenceEventId: "event-resident-relief",
      evidenceSource: "proposal_evidence",
      priorityScore: 0.78,
      targetObjectIds: recommendation.targetObjectIds
    });
    expect(targetAfter.stress).toBeLessThan(targetResident.stress);
    expect(targetAfter.serviceNeed).toBeLessThan(targetResident.serviceNeed);
  });

  it("updates household pressure from member state and relief intents", () => {
    const before = createDraftTownSnapshot(0);
    const household = before.residentHouseholds![0]!;
    const memberIds = new Set(household.residentIds);
    const pressured = {
      ...before,
      resources: before.resources.map((resource) => ({ ...resource, current: 0 })),
      residentHouseholds: [{
        ...household,
        resourceNeed: 0.3,
        stress: 0.3
      }],
      residentSamples: before.residentSamples.map((resident) => (
        memberIds.has(resident.id)
          ? { ...resident, serviceNeed: 0.72, stress: 0.74 }
          : resident
      ))
    };

    const after = projectTownLocalTick(pressured);
    const relieved = projectTownLocalTick(pressured, {
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        parameters: {
          householdIds: [household.id]
        },
        targetObjectIds: [household.id]
      }]
    });

    expect(after.residentHouseholds?.[0]?.stress).toBeGreaterThan(pressured.residentHouseholds[0]!.stress);
    expect(after.residentHouseholds?.[0]?.resourceNeed).toBeGreaterThan(pressured.residentHouseholds[0]!.resourceNeed);
    expect(relieved.residentHouseholds?.[0]?.stress).toBeLessThan(after.residentHouseholds![0]!.stress);
    expect(relieved.residentHouseholds?.[0]?.careNeed).toBeLessThan(after.residentHouseholds![0]!.careNeed);
  });

  it("projects household budget pressure from budget and labor scarcity", () => {
    const before = createDraftTownSnapshot(0);
    const household = before.residentHouseholds![0]!;
    const after = projectTownLocalTick({
      ...before,
      resources: before.resources.map((resource) => (
        resource.kind === "budget" || resource.kind === "labor"
          ? { ...resource, current: 0, warningAt: 0.55 }
          : { ...resource, current: resource.capacity }
      )),
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.24,
        incomeStability: 0.62,
        resourceNeed: 0.3,
        stress: 0.3
      }]
    });

    expect(after.residentHouseholds?.[0]?.budgetPressure).toBeGreaterThan(0.24);
    expect(after.residentHouseholds?.[0]?.incomeStability).toBeLessThan(0.62);
  });

  it("applies household income support from a recommendation tick request", () => {
    const before = createDraftTownSnapshot(0);
    const household = before.residentHouseholds![0]!;
    const pressured = {
      ...before,
      resources: before.resources.map((resource) => (
        resource.kind === "budget"
          ? { ...resource, current: 80, warningAt: 0.55 }
          : resource.kind === "labor"
            ? { ...resource, current: 0, warningAt: 0.55 }
          : { ...resource, current: resource.capacity }
      )),
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.72,
        incomeStability: 0.44,
        resourceNeed: 0.42,
        stress: 0.42
      }]
    };
    const recommendation = buildTownHouseholdIncomeSupportRecommendation(pressured)!;

    const passive = projectTownLocalTick(pressured);
    const after = projectTownLocalTick(pressured, tickRequestForRecommendation(recommendation));

    expect(recommendation.actionTypeId).toBe("town.policy.household_income_support");
    expect(after.residentHouseholds?.[0]?.budgetPressure).toBeLessThan(passive.residentHouseholds![0]!.budgetPressure);
    expect(after.residentHouseholds?.[0]?.incomeStability).toBeGreaterThan(passive.residentHouseholds![0]!.incomeStability);
    expect(after.resources.find((resource) => resource.kind === "budget")?.current).toBeLessThan(passive.resources.find((resource) => resource.kind === "budget")!.current);
  });
});

function stressRelief(
  before: { readonly stress: number },
  after: { readonly stress: number }
): number {
  return before.stress - after.stress;
}

function needRelief(
  before: { readonly serviceNeed: number },
  after: { readonly serviceNeed: number }
): number {
  return before.serviceNeed - after.serviceNeed;
}

function stressIncrease(
  before: { readonly stress: number },
  after: { readonly stress: number }
): number {
  return after.stress - before.stress;
}

function needIncrease(
  before: { readonly serviceNeed: number },
  after: { readonly serviceNeed: number }
): number {
  return after.serviceNeed - before.serviceNeed;
}
