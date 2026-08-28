import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentDossierQueue, townResidentDossierQueueSignal } from "./townResidentDossierQueue";
import { buildTownResidentLedger } from "./townResidentLedger";
import type { TownBranchHistoryEntry, TownResidentImpactTrace } from "./townSimulationTypes";

describe("summarizeTownResidentDossierQueue", () => {
  it("stays clear when all resident dossiers are quiet", () => {
    const summary = summarizeTownResidentDossierQueue(buildTownResidentLedger(createDraftTownSnapshot(0), []));

    expect(summary).toMatchObject({
      activeCount: 0,
      queueState: "clear",
      riskCount: 0,
      reviewedRiskCount: 0,
      topItems: [],
      unreviewedRiskCount: 0
    });
    expect(townResidentDossierQueueSignal(summary)).toMatchObject({
      label: "Resident dossier queue",
      tone: "good"
    });
  });

  it("surfaces active resident dossiers from recent activity", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const summary = summarizeTownResidentDossierQueue(buildTownResidentLedger(snapshot, [
      historyEntry(2, traceFor(resident, -0.04, -0.02))
    ]));

    expect(summary).toMatchObject({
      activeCount: 1,
      queueState: "active",
      riskCount: 0
    });
    expect(summary.topItems[0]).toMatchObject({
      id: resident.id,
      reason: "recent activity",
      state: "active"
    });
  });

  it("prioritizes identity-risk dossiers over normal activity", () => {
    const snapshot = createDraftTownSnapshot(0);
    const activeResident = snapshot.residentSamples[0]!;
    const riskResident = snapshot.residentSamples[1]!;
    const summary = summarizeTownResidentDossierQueue(buildTownResidentLedger(snapshot, [
      historyEntry(2, traceFor(activeResident, -0.04, -0.02)),
      {
        ...historyEntry(3, traceFor(riskResident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "ontology:worker -> ontology:rewritten",
          id: "3:resident:identity_drift",
          residentId: riskResident.id,
          residentLabel: riskResident.name,
          severity: "risk",
          tick: 3,
          type: "identity_drift"
        }]
      }
    ]));

    expect(summary).toMatchObject({
      activeCount: 1,
      queueState: "risk",
      riskCount: 1,
      reviewedRiskCount: 0,
      unreviewedRiskCount: 1
    });
    expect(summary.topItems[0]).toMatchObject({
      id: riskResident.id,
      reason: "identity risk unreviewed",
      state: "risk",
      unreviewedRiskCount: 1
    });
    expect(townResidentDossierQueueSignal(summary)).toMatchObject({
      tone: "warn",
      value: expect.stringContaining("1 risk")
    });
  });

  it("keeps reviewed identity-risk dossiers visible with review coverage", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const summary = summarizeTownResidentDossierQueue(buildTownResidentLedger(snapshot, [
      {
        ...historyEntry(4, traceFor(resident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "Dossier review reviewed resident dossier",
          id: "4:resident:dossier_reviewed",
          residentId: resident.id,
          residentLabel: resident.name,
          severity: "info",
          tick: 4,
          type: "dossier_reviewed"
        }]
      },
      {
        ...historyEntry(3, traceFor(resident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "ontology:worker -> ontology:rewritten",
          id: "3:resident:identity_drift",
          residentId: resident.id,
          residentLabel: resident.name,
          severity: "risk",
          tick: 3,
          type: "identity_drift"
        }]
      }
    ]));

    expect(summary).toMatchObject({
      queueState: "risk",
      reviewedRiskCount: 1,
      riskCount: 1,
      unreviewedRiskCount: 0
    });
    expect(summary.topItems[0]).toMatchObject({
      id: resident.id,
      reason: "identity risk reviewed",
      reviewedRiskCount: 1,
      unreviewedRiskCount: 0
    });
    expect(townResidentDossierQueueSignal(summary).value).toContain("1 reviewed");
  });

  it("prioritizes unreviewed identity-risk over already reviewed risk", () => {
    const snapshot = createDraftTownSnapshot(0);
    const reviewedResident = snapshot.residentSamples[0]!;
    const unreviewedResident = snapshot.residentSamples[1]!;
    const summary = summarizeTownResidentDossierQueue(buildTownResidentLedger(snapshot, [
      {
        ...historyEntry(8, traceFor(reviewedResident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "Dossier review reviewed resident dossier",
          id: "8:resident:dossier_reviewed",
          residentId: reviewedResident.id,
          residentLabel: reviewedResident.name,
          severity: "info",
          tick: 8,
          type: "dossier_reviewed"
        }]
      },
      {
        ...historyEntry(7, traceFor(reviewedResident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "ontology:worker -> ontology:reviewed",
          id: "7:resident:identity_drift",
          residentId: reviewedResident.id,
          residentLabel: reviewedResident.name,
          severity: "risk",
          tick: 7,
          type: "identity_drift"
        }]
      },
      {
        ...historyEntry(3, traceFor(unreviewedResident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "ontology:worker -> ontology:unreviewed",
          id: "3:resident:identity_drift",
          residentId: unreviewedResident.id,
          residentLabel: unreviewedResident.name,
          severity: "risk",
          tick: 3,
          type: "identity_drift"
        }]
      }
    ]));

    expect(summary).toMatchObject({
      reviewedRiskCount: 1,
      unreviewedRiskCount: 1
    });
    expect(summary.topItems[0]).toMatchObject({
      id: unreviewedResident.id,
      reason: "identity risk unreviewed",
      unreviewedRiskCount: 1
    });
  });

  it("prefers backend dossier counts while retaining local queue items", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const summary = summarizeTownResidentDossierQueue(buildTownResidentLedger(snapshot, [
      {
        ...historyEntry(3, traceFor(resident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "ontology:worker -> ontology:rewritten",
          id: "3:resident:identity_drift",
          residentId: resident.id,
          residentLabel: resident.name,
          severity: "risk",
          tick: 3,
          type: "identity_drift"
        }]
      }
    ]), {
      activeCount: 2,
      queueState: "risk",
      quietCount: 7,
      riskCount: 3,
      reviewedRiskCount: 1,
      totalResidents: 12,
      unreviewedRiskCount: 2
    });

    expect(summary).toMatchObject({
      activeCount: 2,
      queueState: "risk",
      quietCount: 7,
      riskCount: 3,
      reviewedRiskCount: 1,
      totalResidents: 12,
      unreviewedRiskCount: 2
    });
    expect(summary.topItems[0]?.id).toBe(resident.id);
  });
});

function historyEntry(tickTo: number, trace: TownResidentImpactTrace): TownBranchHistoryEntry {
  return {
    actionTitle: "Resident event",
    id: `entry-${tickTo}`,
    residentImpactTraces: [trace],
    residentLifecycleEvents: [{
      detail: "north-homes -> market-core",
      id: `${tickTo}:resident:moved`,
      residentId: trace.id,
      residentLabel: trace.name,
      severity: "info",
      tick: tickTo,
      type: "moved"
    }],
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
