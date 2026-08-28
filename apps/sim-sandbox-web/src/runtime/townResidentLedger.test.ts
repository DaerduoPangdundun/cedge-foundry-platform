import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownResidentLedger } from "./townResidentLedger";
import type { TownBranchHistoryEntry, TownResidentImpactTrace } from "./townSimulationTypes";

describe("buildTownResidentLedger", () => {
  it("combines current resident pressure with cumulative history impacts", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const trackedSnapshot = {
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((candidate) => (
        candidate.id === resident.id
          ? { ...candidate, serviceNeed: 0.8, stress: 0.8 }
          : { ...candidate, serviceNeed: 0.2, stress: 0.2 }
      ))
    };
    const history = [
      historyEntry("entry-2", 2, traceFor(resident, 0.04, 0.03)),
      historyEntry("entry-1", 1, traceFor(resident, 0.02, -0.01))
    ];

    const ledger = buildTownResidentLedger(trackedSnapshot, history);
    const entry = ledger.find((candidate) => candidate.resident.id === resident.id)!;

    expect(entry).toMatchObject({
      cumulativeServiceNeedDelta: 0.02,
      cumulativeStressDelta: 0.06,
      impactCount: 2,
      lastImpactTick: 2
    });
    expect(entry.recentImpacts.map((impact) => impact.tickTo)).toEqual([2, 1]);
    expect(entry.recentImpacts[0]).toMatchObject({
      actionTitle: "Resident event",
      stressDelta: 0.04,
      verdict: "mixed"
    });
    expect(ledger[0]?.resident.id).toBe(resident.id);
  });

  it("keeps recent lifecycle events in each resident ledger entry", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const history = [
      historyEntry("entry-2", 2, traceFor(resident, 0, 0), [{
        detail: "north-homes -> market-core",
        id: "2:resident:moved",
        residentId: resident.id,
        residentLabel: resident.name,
        severity: "info",
        tick: 2,
        type: "moved"
      }]),
      historyEntry("entry-3", 3, traceFor(resident, 0, 0), [{
        detail: "ontology:worker -> ontology:rewritten",
        id: "3:resident:identity_drift",
        residentId: resident.id,
        residentLabel: resident.name,
        severity: "risk",
        tick: 3,
        type: "identity_drift"
      }])
    ];

    const entry = buildTownResidentLedger(snapshot, history).find((candidate) => candidate.resident.id === resident.id)!;

    expect(entry.lastLifecycleTick).toBe(3);
    expect(entry.recentLifecycleEvents).toEqual([{
      actionTitle: "Resident event",
      detail: "ontology:worker -> ontology:rewritten",
      severity: "risk",
      tick: 3,
      type: "identity_drift"
    }, {
      actionTitle: "Resident event",
      detail: "north-homes -> market-core",
      severity: "info",
      tick: 2,
      type: "moved"
    }]);
  });

  it("marks residents by watch thresholds", () => {
    const snapshot = createDraftTownSnapshot(0);
    const criticalResidentId = snapshot.residentSamples[0]!.id;
    const critical = {
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === criticalResidentId
          ? { ...resident, serviceNeed: 0.84, stress: 0.77 }
          : { ...resident, serviceNeed: 0.2, stress: 0.2 }
      ))
    };

    expect(buildTownResidentLedger(critical, [])[0]).toMatchObject({
      resident: { id: criticalResidentId },
      status: "critical"
    });
  });
});

function historyEntry(
  id: string,
  tickTo: number,
  trace: TownResidentImpactTrace,
  residentLifecycleEvents: TownBranchHistoryEntry["residentLifecycleEvents"] = []
): TownBranchHistoryEntry {
  return {
    actionTitle: "Resident event",
    id,
    residentImpactTraces: [trace],
    residentLifecycleEvents,
    resourceDelta: 0,
    stressDelta: trace.stressDelta,
    strainedDistrictDelta: 0,
    targetObjectIds: [trace.id],
    tickFrom: tickTo - 1,
    tickTo,
    verdict: "mixed"
  };
}

function traceFor(
  resident: { readonly id: string; readonly kind: TownResidentImpactTrace["kind"]; readonly name: string; readonly ontologyTypeId?: string; readonly routinePhase: TownResidentImpactTrace["routinePhase"] },
  stressDelta: number,
  serviceNeedDelta: number
): TownResidentImpactTrace {
  return {
    id: resident.id,
    kind: resident.kind,
    name: resident.name,
    ontologyTypeId: resident.ontologyTypeId,
    routinePhase: resident.routinePhase,
    serviceNeedDelta,
    stressDelta
  };
}
