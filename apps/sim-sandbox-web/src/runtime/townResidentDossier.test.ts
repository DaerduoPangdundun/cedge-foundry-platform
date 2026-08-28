import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentDossier, townResidentDossierSignal } from "./townResidentDossier";
import { buildTownResidentLedger } from "./townResidentLedger";
import type { TownBranchHistoryEntry, TownResidentImpactTrace } from "./townSimulationTypes";

describe("summarizeTownResidentDossier", () => {
  it("keeps a resident quiet when no history pressure exists", () => {
    const snapshot = createDraftTownSnapshot(0);
    const entry = buildTownResidentLedger(snapshot, [])[0]!;

    const dossier = summarizeTownResidentDossier(entry);

    expect(dossier).toMatchObject({
      activityCount: 0,
      identityRiskCount: 0,
      impactCount: 0,
      lifecycleEventCount: 0,
      reviewedRiskCount: 0,
      reviewState: "none",
      state: "quiet",
      unreviewedRiskCount: 0
    });
    expect(townResidentDossierSignal(dossier)).toMatchObject({
      label: "Resident dossier",
      tone: "good"
    });
  });

  it("marks residents with impacts or lifecycle events as active", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const entry = buildTownResidentLedger(snapshot, [
      historyEntry(2, traceFor(resident, -0.04, -0.03))
    ]).find((candidate) => candidate.resident.id === resident.id)!;

    const dossier = summarizeTownResidentDossier(entry);

    expect(dossier).toMatchObject({
      activityCount: 2,
      impactCount: 1,
      lastTick: 2,
      lifecycleEventCount: 1,
      state: "active"
    });
    expect(dossier.headline).toContain("recent simulated activity");
  });

  it("marks identity drift as a resident dossier risk", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const entry = buildTownResidentLedger(snapshot, [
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
    ]).find((candidate) => candidate.resident.id === resident.id)!;

    const dossier = summarizeTownResidentDossier(entry);

    expect(dossier).toMatchObject({
      identityRiskCount: 1,
      reviewedRiskCount: 0,
      reviewState: "none",
      state: "risk",
      unreviewedRiskCount: 1
    });
    expect(townResidentDossierSignal(dossier)).toMatchObject({
      tone: "warn",
      value: expect.stringContaining("1 unreviewed")
    });
  });

  it("marks identity-risk evidence as reviewed after dossier review", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const entry = buildTownResidentLedger(snapshot, [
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
    ]).find((candidate) => candidate.resident.id === resident.id)!;

    const dossier = summarizeTownResidentDossier(entry);

    expect(dossier).toMatchObject({
      identityRiskCount: 1,
      reviewedRiskCount: 1,
      reviewState: "reviewed",
      state: "risk",
      unreviewedRiskCount: 0
    });
    expect(dossier.headline).toContain("reviewed identity-risk");
    expect(townResidentDossierSignal(dossier).value).toContain("1 reviewed");
  });

  it("keeps partially reviewed identity-risk evidence actionable", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resident = snapshot.residentSamples[0]!;
    const entry = buildTownResidentLedger(snapshot, [
      {
        ...historyEntry(5, traceFor(resident, 0, 0)),
        residentLifecycleEvents: [{
          detail: "ontology:worker -> ontology:rewritten-again",
          id: "5:resident:identity_drift",
          residentId: resident.id,
          residentLabel: resident.name,
          severity: "risk",
          tick: 5,
          type: "identity_drift"
        }]
      },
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
    ]).find((candidate) => candidate.resident.id === resident.id)!;

    const dossier = summarizeTownResidentDossier(entry);

    expect(dossier).toMatchObject({
      identityRiskCount: 2,
      reviewedRiskCount: 1,
      reviewState: "partial",
      state: "risk",
      unreviewedRiskCount: 1
    });
    expect(dossier.headline).toContain("partially reviewed identity-risk");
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
