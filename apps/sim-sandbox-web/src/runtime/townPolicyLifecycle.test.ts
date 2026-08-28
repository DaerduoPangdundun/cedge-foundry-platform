import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownPolicyLifecycle, townPolicyLifecycleSignal } from "./townPolicyLifecycle";

describe("summarizeTownPolicyLifecycle", () => {
  it("summarizes active policy effects from API levers", () => {
    const summary = summarizeTownPolicyLifecycle({
      policyLevers: [
        { activeEffectCount: 1, activeEffectEvidenceEventIds: ["event-service"], activeEffectPriorityScores: [0.8], effectStatus: "active", id: "public-services", label: "Public services", remainingTicks: 3, source: "api", unit: "", value: 0.8 },
        { activeEffectCount: 2, activeEffectEvidenceEventIds: ["event-relief-a", "event-relief-b"], activeEffectPriorityScores: [0.6, 0.7], effectStatus: "active", id: "resident-relief", label: "Resident relief", remainingTicks: 1, source: "api", unit: "", value: 1.1 },
        { id: "inventory-buffer", label: "Inventory buffer", unit: "h", value: 18 }
      ]
    });

    expect(summary).toMatchObject({
      activeEffectCount: 3,
      activeLeverCount: 2,
      evidenceBackedEffectCount: 3,
      averagePriorityScore: 0.7,
      maxRemainingTicks: 3,
      missingEvidenceEffectCount: 0,
      priorityScoredEffectCount: 3,
      state: "active"
    });
    expect(summary.topLevers.map((lever) => lever.id)).toEqual(["public-services", "resident-relief"]);
    expect(townPolicyLifecycleSignal(summary)).toEqual({
      label: "Policy lifecycle",
      tone: "neutral",
      value: "active:3 active / 3 ticks left / evidence 3/3 / priority 70"
    });
  });

  it("warns when active policy effects do not have evidence provenance", () => {
    const summary = summarizeTownPolicyLifecycle({
      policyLevers: [
        { activeEffectCount: 2, activeEffectEvidenceEventIds: ["event-service"], effectStatus: "active", id: "public-services", label: "Public services", remainingTicks: 3, source: "api", unit: "", value: 0.8 }
      ]
    });

    expect(summary).toMatchObject({
      activeEffectCount: 2,
      evidenceBackedEffectCount: 1,
      missingEvidenceEffectCount: 1,
      state: "active"
    });
    expect(townPolicyLifecycleSignal(summary)).toEqual({
      label: "Policy lifecycle",
      tone: "warn",
      value: "active:2 active / 3 ticks left / evidence 1/2"
    });
  });

  it("uses backend policy evidence metrics when available", () => {
    const summary = summarizeTownPolicyLifecycle({
      policyEffectEvidence: {
        activeEffectCount: 2,
        evidenceBackedEffectCount: 0,
        missingEvidenceEffectCount: 2,
        state: "missing"
      },
      policyLevers: [
        { activeEffectCount: 2, activeEffectEvidenceEventIds: ["local-event-a", "local-event-b"], effectStatus: "active", id: "public-services", label: "Public services", remainingTicks: 2, source: "api", unit: "", value: 0.8 }
      ]
    });

    expect(summary).toMatchObject({
      activeEffectCount: 2,
      evidenceBackedEffectCount: 0,
      missingEvidenceEffectCount: 2,
      state: "active"
    });
    expect(townPolicyLifecycleSignal(summary)).toMatchObject({
      tone: "warn",
      value: "active:2 active / 2 ticks left / evidence 0/2"
    });
  });

  it("uses backend lifecycle metrics when available", () => {
    const summary = summarizeTownPolicyLifecycle({
      policyLifecycle: {
        activeEffectCount: 4,
        averagePriorityScore: 0.91,
        maxRemainingTicks: 1,
        priorityScoredEffectCount: 3,
        state: "expiring"
      },
      policyLevers: [
        { activeEffectCount: 1, activeEffectEvidenceEventIds: ["event-service"], activeEffectPriorityScores: [0.2], effectStatus: "active", id: "public-services", label: "Public services", remainingTicks: 5, source: "api", unit: "", value: 0.8 }
      ]
    });

    expect(summary).toMatchObject({
      activeEffectCount: 4,
      averagePriorityScore: 0.91,
      maxRemainingTicks: 1,
      priorityScoredEffectCount: 3,
      state: "expiring"
    });
    expect(townPolicyLifecycleSignal(summary)).toEqual({
      label: "Policy lifecycle",
      tone: "warn",
      value: "expiring:4 active / 1 ticks left / evidence 1/4 / priority 91"
    });
  });

  it("warns when every active effect is about to expire", () => {
    const summary = summarizeTownPolicyLifecycle({
      policyLevers: [
        { activeEffectCount: 1, effectStatus: "active", id: "resident-relief", label: "Resident relief", remainingTicks: 1, source: "api", unit: "", value: 1 }
      ]
    });

    expect(summary.state).toBe("expiring");
    expect(townPolicyLifecycleSignal(summary).tone).toBe("warn");
  });

  it("stays clear for draft snapshots without API policy effects", () => {
    const summary = summarizeTownPolicyLifecycle(createDraftTownSnapshot(0));

    expect(summary).toMatchObject({
      activeEffectCount: 0,
      activeLeverCount: 0,
      evidenceBackedEffectCount: 0,
      maxRemainingTicks: 0,
      missingEvidenceEffectCount: 0,
      state: "clear"
    });
  });
});
