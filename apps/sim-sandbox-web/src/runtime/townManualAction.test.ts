import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownManualActionOptions, listTownManualActions, previewTownManualAction, recommendedTownManualActionIdForNextAction } from "./townManualAction";
import type { TownActionImpact } from "./townSimulationTypes";

describe("listTownManualActions", () => {
  it("describes executable manual actions from the current snapshot", () => {
    const actions = listTownManualActions(createDraftTownSnapshot(0));

    expect(actions.map((action) => action.id)).toEqual(["boost_services", "buffer_bottleneck", "buffer_inventory", "cancel_policy_effects", "household_income_support", "resident_dossier_review", "resident_relief"]);
    expect(actions[0]).toMatchObject({
      label: "Boost services",
      meta: "x1.5 output"
    });
    expect(actions[0]?.targetLabels).toContain("Utility edge residents");
    expect(actions[2]?.request.intents?.[0]?.actionTypeId).toBe("town.policy.adjust_inventory");
    expect(actions[4]?.request.intents?.[0]?.actionTypeId).toBe("town.policy.household_income_support");
    expect(actions[6]).toMatchObject({
      label: "Resident relief",
      meta: "3 residents"
    });
    expect(actions[6]?.request.intents?.[0]?.actionTypeId).toBe("town.policy.resident_relief");
  });

  it("keeps a passive action explainable when no request intent is available", () => {
    const actions = listTownManualActions({
      ...createDraftTownSnapshot(0),
      districts: []
    });

    expect(actions[2]).toMatchObject({
      label: "Buffer inventory",
      meta: "No-op",
      targetLabels: []
    });
  });

  it("builds a manual bottleneck buffer action from constrained facilities", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const actions = listTownManualActions({
      ...snapshot,
      facilities: snapshot.facilities.map((facility) => (
        facility.id === clinic.id ? { ...facility, load: 0.9 } : facility
      )),
      resources: snapshot.resources.map((resource) => (
        resource.kind === "water" ? { ...resource, current: 0 } : { ...resource, current: resource.capacity }
      ))
    });
    const bottleneck = actions.find((action) => action.id === "buffer_bottleneck")!;

    expect(bottleneck).toMatchObject({
      label: "Buffer bottleneck",
      meta: expect.stringMatching(/^\+\d+ water$/)
    });
    expect(bottleneck.request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.adjust_inventory",
      parameters: {
        focus: "facility_bottleneck",
        resourceId: "water"
      }
    });
    expect(bottleneck.targetLabels).toContain(clinic.name);
  });

  it("targets queued service facilities for the boost services manual action", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const actions = listTownManualActions({
      ...snapshot,
      facilities: snapshot.facilities.map((facility) => (
        facility.id === clinic.id
          ? { ...facility, serviceCapacity: 2, serviceDemandCount: 3, serviceQueueState: "watch", serviceServedCount: 2, serviceWaitingCount: 1 }
          : facility
      ))
    });
    const boostServices = actions.find((action) => action.id === "boost_services")!;

    expect(boostServices.meta).toBe("x1.35 output");
    expect(boostServices.targetLabels).toContain(clinic.name);
    expect(boostServices.request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.adjust_services",
      parameters: {
        facilityIds: [clinic.id],
        focus: "service_capacity_queue"
      },
      targetObjectIds: [clinic.id]
    });
  });

  it("uses prioritized resident ids for the resident relief action", () => {
    const snapshot = createDraftTownSnapshot(0);
    const priorityResident = snapshot.residentSamples.find((resident) => resident.kind === "worker")!;
    const actions = listTownManualActions({
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === priorityResident.id
          ? { ...resident, serviceNeed: 0.56, stress: 0.56 }
          : { ...resident, serviceNeed: 0.9, stress: 0.9 }
      ))
    }, {
      priorityResidentIds: [priorityResident.id]
    });

    const residentIds = actions.find((action) => action.id === "resident_relief")?.request.intents?.[0]?.parameters?.residentIds as readonly string[] | undefined;

    expect(residentIds?.[0]).toBe(priorityResident.id);
    expect(actions.find((action) => action.id === "resident_relief")?.targetLabels).toContain(priorityResident.name);
  });

  it("uses API recommendations as manual resident relief requests", () => {
    const snapshot = createDraftTownSnapshot(0, {
      label: "Simulation API",
      mode: "api",
      runId: "run-town"
    });
    const resident = snapshot.residentSamples[0]!;
    const actions = listTownManualActions({
      ...snapshot,
      recommendations: [{
        actionTypeId: "town.policy.resident_relief",
        confidence: 0.82,
        evidenceEventId: "event-relief",
        evidenceSource: "proposal_evidence",
        id: "rec-api-relief",
        parameters: {
          focus: "backend_recommendation",
          reliefMultiplier: 1.36,
          residentIds: [resident.id]
        },
        rationale: "Backend resident pressure recommendation",
        targetObjectIds: [resident.id],
        title: "Backend resident relief"
      }]
    });
    const residentRelief = actions.find((action) => action.id === "resident_relief")!;

    expect(residentRelief.meta).toBe("1 residents / x1.36");
    expect(residentRelief.targetLabels).toContain(resident.name);
    expect(residentRelief.request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      evidenceEventId: "event-relief",
      evidenceSource: "proposal_evidence",
      parameters: {
        focus: "backend_recommendation",
        reliefMultiplier: 1.36,
        residentIds: [resident.id]
      },
      targetObjectIds: [resident.id]
    });
  });

  it("describes household income support as a manual action", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const actions = listTownManualActions({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.82,
        incomeStability: 0.44
      }]
    });
    const action = actions.find((candidate) => candidate.id === "household_income_support")!;

    expect(action).toMatchObject({
      label: "Household income",
      meta: "1 households",
      title: "Household income support"
    });
    expect(action.request.intents?.[0]?.actionTypeId).toBe("town.policy.household_income_support");
    expect(action.targetLabels).toContain(household.name);
  });

  it("describes intensified resident relief when feedback control raises the multiplier", () => {
    const actions = listTownManualActions(createDraftTownSnapshot(0), {
      residentReliefMultiplier: 1.45
    });
    const residentRelief = actions.find((action) => action.id === "resident_relief")!;

    expect(residentRelief.meta).toBe("3 residents / x1.45");
    expect(residentRelief.request.intents?.[0]?.parameters?.reliefMultiplier).toBe(1.45);
  });

  it("describes active policy cancellation when API effect ids are available", () => {
    const actions = listTownManualActions({
      ...createDraftTownSnapshot(0),
      policyLevers: [
        { activeEffectCount: 1, activeEffectIds: ["policy-effect:intent-service"], effectStatus: "active", id: "public-services", label: "Public services", remainingTicks: 2, source: "api", unit: "", value: 0.8 }
      ]
    });
    const cancel = actions.find((action) => action.id === "cancel_policy_effects")!;

    expect(cancel).toMatchObject({
      label: "Cancel policies",
      meta: "1 effects",
      targetLabels: ["policy-effect:intent-service"],
      title: "Cancel active policy effects"
    });
    expect(cancel.request.intents?.[0]?.actionTypeId).toBe("town.policy.cancel_effects");
  });

  it("adds a resident dossier review action from dossier queue priorities", () => {
    const snapshot = createDraftTownSnapshot(0);
    const priorityResident = snapshot.residentSamples.find((resident) => resident.kind === "worker")!;
    const actions = listTownManualActions({
      ...snapshot,
      residentHouseholds: snapshot.residentHouseholds?.map((household) => ({
        ...household,
        budgetPressure: 0.2,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      })),
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === priorityResident.id
          ? { ...resident, serviceNeed: 0.2, stress: 0.2 }
          : { ...resident, serviceNeed: 0.2, stress: 0.2 }
      ))
    }, {
      priorityDossierResidentIds: [priorityResident.id],
      residentDossierReviewMultiplier: 1.18
    });
    const dossierReview = actions.find((action) => action.id === "resident_dossier_review")!;

    expect(dossierReview).toMatchObject({
      label: "Dossier review",
      meta: "1 residents / x1.18",
      title: "Resident dossier review"
    });
    expect(dossierReview.request.intents?.[0]).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      parameters: {
        reliefMultiplier: 1.18,
        residentIds: [priorityResident.id]
      }
    });
    expect(dossierReview.targetLabels).toContain(priorityResident.name);
  });

  it("targets backend selected residents in manual resident actions", () => {
    const snapshot = createDraftTownSnapshot(0);
    const backendResident = snapshot.residentSamples[1]!;
    const localResident = snapshot.residentSamples[0]!;
    const actions = listTownManualActions(snapshot, buildTownManualActionOptions({
      behaviorDossierResidentIds: [localResident.id],
      behaviorReliefResidentIds: [localResident.id],
      residentBehaviorCoverageIntensity: {
        dossierReviewMultiplier: 1.18
      },
      residentCareQueue: {
        topItems: []
      },
      residentDossierQueue: {
        queueState: "risk",
        topItems: []
      },
      residentReliefMultiplier: 1.35,
      residentSelection: {
        evidenceEventId: "event-selection-focus",
        evidenceSource: "policy_event",
        focusedResidentId: backendResident.id,
        manualActionId: "resident_dossier_review"
      }
    }));
    const dossierIntent = actions.find((action) => action.id === "resident_dossier_review")?.request.intents?.[0];
    const reliefIntent = actions.find((action) => action.id === "resident_relief")?.request.intents?.[0];
    const dossierResidentIds = dossierIntent?.parameters?.residentIds as readonly string[] | undefined;
    const reliefResidentIds = reliefIntent?.parameters?.residentIds as readonly string[] | undefined;

    expect(dossierResidentIds?.[0]).toBe(backendResident.id);
    expect(dossierIntent).toMatchObject({
      evidenceEventId: "event-selection-focus",
      evidenceSource: "policy_event"
    });
    expect(reliefResidentIds?.[0]).toBe(localResident.id);
  });

  it("attaches backend selection evidence to resident relief manual actions", () => {
    const snapshot = createDraftTownSnapshot(0, {
      label: "Simulation API",
      mode: "api",
      runId: "run-town"
    });
    const backendResident = snapshot.residentSamples[1]!;
    const actions = listTownManualActions(snapshot, buildTownManualActionOptions({
      residentBehaviorCoverageIntensity: {
        dossierReviewMultiplier: 1.08
      },
      residentCareQueue: {
        topItems: []
      },
      residentDossierQueue: {
        queueState: "clear",
        topItems: []
      },
      residentReliefMultiplier: 1.35,
      residentSelection: {
        evidenceEventId: "event-selection-relief",
        evidenceSource: "policy_event",
        focusedResidentId: backendResident.id,
        manualActionId: "resident_relief"
      }
    }));
    const reliefIntent = actions.find((action) => action.id === "resident_relief")?.request.intents?.[0];

    expect((reliefIntent?.parameters?.residentIds as readonly string[] | undefined)?.[0]).toBe(backendResident.id);
    expect(reliefIntent).toMatchObject({
      evidenceEventId: "event-selection-relief",
      evidenceSource: "policy_event"
    });
  });
});

describe("buildTownManualActionOptions", () => {
  it("merges behavior and queue priorities into stable unique manual action targets", () => {
    const options = buildTownManualActionOptions({
      behaviorDossierResidentIds: ["resident-a", "resident-b"],
      behaviorReliefResidentIds: ["resident-c", "resident-d"],
      residentBehaviorCoverageIntensity: {
        dossierReviewMultiplier: 1.24
      },
      residentCareQueue: {
        topItems: [{ id: "resident-d" }, { id: "resident-e" }]
      },
      residentDossierQueue: {
        queueState: "risk",
        topItems: [{ id: "resident-b" }, { id: "resident-f" }]
      },
      residentReliefMultiplier: 1.55
    });

    expect(options).toEqual({
      priorityDossierResidentIds: ["resident-a", "resident-b", "resident-f"],
      priorityResidentIds: ["resident-c", "resident-d", "resident-e"],
      residentDossierReviewMultiplier: 1.24,
      residentReliefMultiplier: 1.55
    });
  });

  it("keeps the dossier queue risk floor when behavior coverage is only baseline", () => {
    const options = buildTownManualActionOptions({
      residentBehaviorCoverageIntensity: {
        dossierReviewMultiplier: 1.08
      },
      residentCareQueue: {
        topItems: []
      },
      residentDossierQueue: {
        queueState: "risk",
        topItems: []
      },
      residentReliefMultiplier: 1.2
    });

    expect(options.residentDossierReviewMultiplier).toBe(1.18);
    expect(options.priorityDossierResidentIds).toEqual([]);
    expect(options.priorityResidentIds).toEqual([]);
  });

  it("places backend resident selection ahead of local queue priorities", () => {
    const options = buildTownManualActionOptions({
      behaviorDossierResidentIds: ["resident-local-dossier"],
      behaviorReliefResidentIds: ["resident-local-relief"],
      residentBehaviorCoverageIntensity: {
        dossierReviewMultiplier: 1.08
      },
      residentCareQueue: {
        topItems: [{ id: "resident-care" }]
      },
      residentDossierQueue: {
        queueState: "active",
        topItems: [{ id: "resident-dossier" }]
      },
      residentReliefMultiplier: 1.35,
      residentSelection: {
        focusedResidentId: "resident-backend",
        manualActionId: "resident_relief"
      }
    });

    expect(options.priorityResidentIds).toEqual(["resident-backend", "resident-local-relief", "resident-care"]);
    expect(options.priorityDossierResidentIds).toEqual(["resident-local-dossier", "resident-dossier"]);
  });

  it("routes backend identity-risk selection into dossier review priorities", () => {
    const options = buildTownManualActionOptions({
      behaviorDossierResidentIds: ["resident-local-dossier"],
      behaviorReliefResidentIds: ["resident-local-relief"],
      residentBehaviorCoverageIntensity: {
        dossierReviewMultiplier: 1.18
      },
      residentCareQueue: {
        topItems: [{ id: "resident-care" }]
      },
      residentDossierQueue: {
        queueState: "risk",
        topItems: [{ id: "resident-dossier" }]
      },
      residentReliefMultiplier: 1.35,
      residentSelection: {
        focusedResidentId: "resident-backend",
        manualActionId: "resident_dossier_review"
      }
    });

    expect(options.priorityDossierResidentIds).toEqual(["resident-backend", "resident-local-dossier", "resident-dossier"]);
    expect(options.priorityResidentIds).toEqual(["resident-local-relief", "resident-care"]);
  });
});

describe("previewTownManualAction", () => {
  it("converts dry-run impact into a manual action preview", () => {
    const action = listTownManualActions(createDraftTownSnapshot(0))[0]!;

    expect(previewTownManualAction(action, impact())).toMatchObject({
      label: "Boost services dry-run",
      score: 0.76,
      source: "dry_run",
      stressDelta: -0.12,
      tickTo: 4,
      verdict: "strong"
    });
  });
});

describe("recommendedTownManualActionIdForNextAction", () => {
  it("maps resident guard guidance to the resident relief action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Pause autopilot and test a resident-focused relief branch before the next automated action."
    )).toBe("resident_relief");
  });

  it("maps identity dossier guidance to the dossier review action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Resident dossier queue risk: identity risk requires review."
    )).toBe("resident_dossier_review");
  });

  it("maps resource guidance to the inventory buffer action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Prefer buffer or conservative actions until resource cost stabilizes."
    )).toBe("buffer_inventory");
  });

  it("maps bottleneck guidance to the bottleneck buffer action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Facility bottleneck: clinic constrained by water."
    )).toBe("buffer_bottleneck");
  });

  it("maps household economy guidance to the income support action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Household economy watch: budget pressure is rising while income stability falls."
    )).toBe("household_income_support");
  });

  it("maps policy lifecycle guidance to the cancel policies action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Policy lifecycle expiring; cancel policy effects before the next automated branch."
    )).toBe("cancel_policy_effects");
  });

  it("maps policy budget guidance to the inventory buffer action", () => {
    expect(recommendedTownManualActionIdForNextAction(
      "Policy budget critical; buffer policy budget before choosing a high-cost branch."
    )).toBe("buffer_inventory");
  });
});

function impact(): TownActionImpact {
  return {
    actionTitle: "Boost services",
    id: "impact-1",
    resourceDelta: 2,
    stressDelta: -0.12,
    strainedDistrictDelta: -1,
    tickFrom: 3,
    tickTo: 4,
    verdict: "improved"
  };
}
