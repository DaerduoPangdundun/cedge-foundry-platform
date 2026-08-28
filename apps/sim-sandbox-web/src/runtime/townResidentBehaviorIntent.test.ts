import { describe, expect, it } from "vitest";

import {
  buildTownResidentBehaviorIntents,
  residentDossierPriorityIdsFromBehaviorIntents,
  residentReliefPriorityIdsFromBehaviorIntents,
  townResidentBehaviorIntentSignal
} from "./townResidentBehaviorIntent";
import type { TownResidentStateView } from "./townResidentStateView";

describe("buildTownResidentBehaviorIntents", () => {
  it("prioritizes unreviewed identity risk for review", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ id: "resident-risk", label: "Risk Resident", unreviewedRiskCount: 1 }),
      stateView({ id: "resident-work", label: "Work Resident", routinePhase: "work" })
    ]);

    expect(summary).toMatchObject({
      attentionState: "risk",
      highPriorityCount: 1,
      reviewIdentityCount: 1
    });
    expect(summary.intents[0]).toMatchObject({
      priority: "high",
      residentId: "resident-risk",
      type: "review_identity"
    });
    expect(townResidentBehaviorIntentSignal(summary)).toMatchObject({
      label: "Resident behavior intents",
      tone: "warn",
      value: expect.stringContaining("1 identity")
    });
  });

  it("uses partial identity readiness as a medium review intent", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ identityReadiness: "partial", label: "Partial Resident", ontologyLinked: false })
    ]);

    expect(summary).toMatchObject({
      attentionState: "watch",
      highPriorityCount: 0,
      reviewIdentityCount: 1
    });
    expect(summary.intents[0]).toMatchObject({
      priority: "medium",
      type: "review_identity"
    });
  });

  it("routes high pressure residents toward care", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ id: "resident-care", label: "Care Resident", pressureScore: 0.86, serviceNeed: 0.82, status: "critical", stress: 0.78 })
    ]);

    expect(summary).toMatchObject({
      attentionState: "risk",
      seekCareCount: 1
    });
    expect(summary.intents[0]).toMatchObject({
      priority: "high",
      type: "seek_care"
    });
  });

  it("uses Simulation API resident behavior when it is present on the state view", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({
        behaviorConfidence: 0.81,
        behaviorCoverage: "covered",
        behaviorIntent: "seek_care",
        behaviorPriority: "high",
        id: "resident-api",
        label: "API Resident",
        serviceNeed: 0.2,
        stress: 0.2
      })
    ]);

    expect(summary).toMatchObject({
      attentionState: "risk",
      highPriorityCount: 1,
      seekCareCount: 1
    });
    expect(summary.intents[0]).toMatchObject({
      confidence: 0.81,
      detail: expect.stringContaining("Simulation API"),
      priority: "high",
      residentId: "resident-api",
      type: "seek_care"
    });
  });

  it("keeps backend review identity intent ahead of local care pressure", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({
        behaviorIntent: "review_identity",
        behaviorPriority: "high",
        id: "resident-review-api",
        label: "Review API Resident",
        serviceNeed: 0.9,
        stress: 0.9
      })
    ]);

    expect(summary).toMatchObject({
      highPriorityCount: 1,
      reviewIdentityCount: 1,
      seekCareCount: 0
    });
    expect(summary.intents[0]?.type).toBe("review_identity");
  });

  it("keeps household pressure distinct from direct care", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ householdBudgetPressure: 0.7, householdCareNeed: 0.64, label: "Household Resident" })
    ]);

    expect(summary).toMatchObject({
      attentionState: "watch",
      stabilizeHouseholdCount: 1
    });
    expect(summary.intents[0]).toMatchObject({
      priority: "medium",
      type: "stabilize_household"
    });
  });

  it("keeps stable residents on routine intents", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ id: "resident-commute", label: "Commuter", routinePhase: "commute" }),
      stateView({ id: "resident-work", label: "Worker", routinePhase: "work" })
    ]);

    expect(summary).toMatchObject({
      attentionState: "watch",
      workOrCommuteCount: 2
    });
    expect(summary.intents.map((intent) => intent.type)).toEqual(["commute", "work"]);
  });

  it("exposes relief and dossier priority residents from behavior intents", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ id: "resident-identity", identityReadiness: "partial", label: "Identity Resident", ontologyLinked: false }),
      stateView({ id: "resident-care", label: "Care Resident", pressureScore: 0.86, serviceNeed: 0.82, status: "critical", stress: 0.78 }),
      stateView({ id: "resident-household", householdBudgetPressure: 0.72, label: "Household Resident" })
    ]);

    expect(residentDossierPriorityIdsFromBehaviorIntents(summary.intents)).toEqual(["resident-identity"]);
    expect(residentReliefPriorityIdsFromBehaviorIntents(summary.intents)).toEqual(["resident-care", "resident-household"]);
  });

  it("prefers backend summary counts while keeping local intent targets", () => {
    const summary = buildTownResidentBehaviorIntents([
      stateView({ id: "resident-local", label: "Local Resident", routinePhase: "work" })
    ], {
      attentionState: "risk",
      highPriorityCount: 4,
      reviewIdentityCount: 2,
      seekCareCount: 1,
      stabilizeHouseholdCount: 1,
      totalResidents: 12,
      workOrCommuteCount: 3
    });

    expect(summary).toMatchObject({
      attentionState: "risk",
      highPriorityCount: 4,
      reviewIdentityCount: 2,
      seekCareCount: 1,
      stabilizeHouseholdCount: 1,
      totalResidents: 12,
      workOrCommuteCount: 3
    });
    expect(summary.intents[0]?.residentId).toBe("resident-local");
  });
});

function stateView(overrides: Partial<TownResidentStateView> = {}): TownResidentStateView {
  return {
    attentionState: "stable",
    carePriority: 0.5,
    currentDistrictId: "district-current",
    dossierState: "quiet",
    health: 0.9,
    homeDistrictId: "district-home",
    householdBudgetPressure: 0.2,
    householdCareNeed: 0.2,
    householdId: "household-1",
    householdLinked: true,
    id: "resident-1",
    identityReadiness: "linked",
    identityRiskCount: 0,
    kind: "worker",
    label: "Resident One",
    mobility: 0.7,
    ontologyLinked: true,
    ontologyTypeId: "ontology:worker",
    pressureScore: 0.32,
    resourcePriority: "food",
    reviewState: "none",
    routinePhase: "home",
    serviceNeed: 0.3,
    status: "stable",
    stress: 0.3,
    tags: ["steady"],
    traitSeed: 42,
    traitsLinked: true,
    traitSignature: "food:42:steady",
    unreviewedRiskCount: 0,
    workDistrictId: "district-work",
    ...overrides
  };
}
