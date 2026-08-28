import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownResidentLedger } from "./townResidentLedger";
import { buildTownResidentStateViews, summarizeTownResidentStateViews, townResidentStateViewSignal } from "./townResidentStateView";
import type { TownBranchHistoryEntry, TownResidentImpactTrace, TownSimulationSnapshot } from "./townSimulationTypes";

describe("buildTownResidentStateViews", () => {
  it("projects residents into ontology-aware state views", () => {
    const snapshot = createDraftTownSnapshot(0);
    const views = buildTownResidentStateViews(
      buildTownResidentLedger(snapshot, []),
      snapshot.residentHouseholds
    );

    expect(views[0]).toMatchObject({
      householdLinked: true,
      identityReadiness: "linked",
      ontologyLinked: true,
      traitsLinked: true
    });
    expect(views[0]?.traitSignature).toContain(`${views[0]?.traitSeed}`);

    const summary = summarizeTownResidentStateViews(views);
    expect(summary).toMatchObject({
      attentionState: "stable",
      linkedIdentityCount: snapshot.residentSamples.length,
      totalResidents: snapshot.residentSamples.length,
      unreviewedRiskCount: 0
    });
    expect(townResidentStateViewSignal(summary)).toMatchObject({
      label: "Resident state views",
      tone: "good"
    });
  });

  it("marks residents with missing ontology identity as partial", () => {
    const snapshot = withoutFirstResidentOntology(createDraftTownSnapshot(0));
    const views = buildTownResidentStateViews(
      buildTownResidentLedger(snapshot, []),
      snapshot.residentHouseholds
    );
    const missing = views.find((view) => view.id === snapshot.residentSamples[0]?.id)!;

    expect(missing).toMatchObject({
      identityReadiness: "partial",
      ontologyLinked: false
    });

    const summary = summarizeTownResidentStateViews(views);
    expect(summary).toMatchObject({
      attentionState: "watch",
      partialIdentityCount: 1
    });
    expect(townResidentStateViewSignal(summary).tone).toBe("neutral");
  });

  it("prioritizes residents with unreviewed ontology risk", () => {
    const snapshot = createDraftTownSnapshot(0);
    const riskResident = snapshot.residentSamples[1]!;
    const views = buildTownResidentStateViews(
      buildTownResidentLedger(snapshot, [{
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
      }]),
      snapshot.residentHouseholds
    );

    const summary = summarizeTownResidentStateViews(views);

    expect(summary).toMatchObject({
      attentionState: "risk",
      riskCount: 1,
      unreviewedRiskCount: 1
    });
    expect(summary.topViews[0]).toMatchObject({
      attentionState: "risk",
      id: riskResident.id,
      unreviewedRiskCount: 1
    });
    expect(townResidentStateViewSignal(summary).value).toContain("1 unreviewed risk");
  });

  it("uses backend resident state-view summary while keeping local top views", () => {
    const snapshot = withoutFirstResidentOntology(createDraftTownSnapshot(0));
    const views = buildTownResidentStateViews(
      buildTownResidentLedger(snapshot, []),
      snapshot.residentHouseholds
    );
    const summary = summarizeTownResidentStateViews(views, {
      attentionState: "risk",
      linkedIdentityCount: 7,
      partialIdentityCount: 2,
      riskCount: 3,
      totalResidents: 9,
      unlinkedIdentityCount: 0,
      unreviewedRiskCount: 4,
      watchCount: 1
    });

    expect(summary).toMatchObject({
      attentionState: "risk",
      linkedIdentityCount: 7,
      partialIdentityCount: 2,
      riskCount: 3,
      totalResidents: 9,
      unreviewedRiskCount: 4,
      watchCount: 1
    });
    expect(summary.topViews.length).toBeGreaterThan(0);
    expect(townResidentStateViewSignal(summary)).toMatchObject({
      tone: "warn",
      value: "risk:7/9 linked / 4 unreviewed risk / 1 watch"
    });
  });
});

function withoutFirstResidentOntology(snapshot: TownSimulationSnapshot): TownSimulationSnapshot {
  const firstResidentId = snapshot.residentSamples[0]?.id;
  return {
    ...snapshot,
    residentSamples: snapshot.residentSamples.map((resident) => (
      resident.id === firstResidentId
        ? { ...resident, ontologyTypeId: undefined }
        : resident
    ))
  };
}

function historyEntry(tickTo: number, trace: TownResidentImpactTrace): TownBranchHistoryEntry {
  return {
    actionTitle: "Resident event",
    id: `entry-${tickTo}`,
    residentImpactTraces: [trace],
    residentLifecycleEvents: [],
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
