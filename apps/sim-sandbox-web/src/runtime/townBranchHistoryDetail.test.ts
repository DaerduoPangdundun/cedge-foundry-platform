import { describe, expect, it } from "vitest";

import { describeTownBranchHistoryEntry, townBranchHistoryHighlightObjectIds } from "./townBranchHistoryDetail";
import { createDraftTownSnapshot } from "./draftTownScenario";
import type { TownBranchHistoryEntry, TownSimulationSnapshot } from "./townSimulationTypes";

describe("describeTownBranchHistoryEntry", () => {
  it("formats selected history detail for the side panel", () => {
    expect(describeTownBranchHistoryEntry(historyEntry())).toEqual({
      commandSummary: undefined,
      decisionSignals: [],
      decisionSummary: undefined,
      householdImpactSummary: undefined,
      householdImpactTraceSummaries: [],
      maintenanceSummary: undefined,
      previewSummary: "dry run score 82",
      residentCareOutcomeSummary: undefined,
      residentImpactSummary: undefined,
      residentLayerSummary: undefined,
      residentLifecycleEventSummaries: [],
      residentLifecycleEvents: [],
      residentLifecycleSummary: undefined,
      residentImpactTraceSummaries: [],
      residentImpactTraces: [],
      roadmapSummary: undefined,
      rows: [
        { label: "Score", value: "82" },
        { label: "Predicted", value: "-0.18" },
        { label: "Stress", value: "-0.2" },
        { label: "Error", value: "-0.02" },
        { label: "Resources", value: "+3" },
        { label: "Watch", value: "-1" }
      ],
      schedulerSummary: undefined,
      subtitle: "Tick 4 -> 5 / aggressive",
      targetLabels: ["district-a", "district-b"],
      targetSummary: "2 targets",
      title: "Surge services",
      traceAction: undefined,
      traceCompletionSteps: [],
      traceSummary: undefined,
      verdict: "improved"
    });
  });

  it("resolves target labels from the current town snapshot", () => {
    const snapshot: TownSimulationSnapshot = {
      ...createDraftTownSnapshot(0),
      districts: [{
        ...createDraftTownSnapshot(0).districts[0]!,
        id: "district-a",
        name: "North homes"
      }],
      facilities: [{
        ...createDraftTownSnapshot(0).facilities[0]!,
        id: "district-b",
        name: "Water plant"
      }]
    };

    expect(describeTownBranchHistoryEntry(historyEntry(), snapshot)?.targetLabels).toEqual(["North homes", "Water plant"]);
  });

  it("resolves resident cohort target labels from the current town snapshot", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      targetObjectIds: ["cohort-elder-utility-ring"]
    }, createDraftTownSnapshot(0));

    expect(detail?.targetLabels).toEqual(["Utility edge residents"]);
  });

  it("resolves resident sample target labels from the current town snapshot", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      targetObjectIds: ["resident-worker-north-homes-1"]
    }, createDraftTownSnapshot(0));

    expect(detail?.targetLabels).toEqual(["North service workers #1"]);
  });

  it("resolves resident household target labels from the current town snapshot", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      targetObjectIds: [household.id]
    }, snapshot);

    expect(detail?.targetLabels).toEqual([household.name]);
  });

  it("returns undefined without a selected history entry", () => {
    expect(describeTownBranchHistoryEntry(undefined)).toBeUndefined();
  });

  it("marks history without preview evidence", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      previewScore: undefined,
      previewSource: undefined,
      previewStressDelta: undefined
    });

    expect(detail?.previewSummary).toBe("no preview");
    expect(detail?.rows.find((row) => row.label === "Error")?.value).toBe("--");
  });

  it("labels backend preview and client projection preview sources", () => {
    expect(describeTownBranchHistoryEntry({
      ...historyEntry(),
      previewSource: "backend_preview"
    })?.previewSummary).toBe("backend preview score 82");

    expect(describeTownBranchHistoryEntry({
      ...historyEntry(),
      previewSource: "client_projection"
    })?.previewSummary).toBe("client projection score 82");
  });

  it("includes action type and focus metadata when branch history carries them", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      actionEvidenceEventId: "event-7",
      actionEvidenceSource: "proposal_evidence",
      actionParameters: {
        facilityIds: ["town-clinic"],
        focus: "service_capacity_queue"
      },
      actionTypeId: "town.policy.adjust_services"
    });

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Action type", value: "town.policy.adjust_services" },
      { label: "Action evidence", value: "proposal evidence" },
      { label: "Evidence event", value: "event-7" },
      { label: "Action focus", value: "service_capacity_queue" }
    ]));
  });

  it("labels committed branch authority when history carries it", () => {
    expect(describeTownBranchHistoryEntry({
      ...historyEntry(),
      commitAuthority: "backend_ledger"
    })?.rows).toEqual(expect.arrayContaining([
      { label: "Commit authority", value: "backend ledger" }
    ]));

    expect(describeTownBranchHistoryEntry({
      ...historyEntry(),
      commitAuthority: "client_projection"
    })?.rows).toEqual(expect.arrayContaining([
      { label: "Commit authority", value: "client projection" }
    ]));
  });

  it("describes resident focus selection evidence for manual resident actions", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      actionEvidenceEventId: "event-selection-focus",
      actionEvidenceSource: "policy_event",
      actionParameters: {
        focus: "stressed_residents",
        residentIds: ["resident-risk", "resident-watch"]
      },
      actionTypeId: "town.policy.resident_relief"
    });

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Action evidence", value: "policy event" },
      { label: "Evidence event", value: "event-selection-focus" },
      { label: "Evidence role", value: "resident focus selection" },
      { label: "Action residents", value: "resident-risk, resident-watch" }
    ]));
  });

  it("describes cancelled policy effects in branch history metadata", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      actionParameters: {
        effectIds: ["policy-effect:intent-service", "policy-effect:intent-relief", "policy-effect:intent-household-income"],
        focus: "active_policy_effects"
      },
      actionTypeId: "town.policy.cancel_effects"
    });

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Action type", value: "town.policy.cancel_effects" },
      { label: "Action focus", value: "active_policy_effects" },
      { label: "Policy effects", value: "policy-effect:intent-service, policy-effect:intent-relief, policy-effect:intent-household-income" }
    ]));
  });

  it("resolves cancelled policy effects from current policy levers", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      actionParameters: {
        effectIds: ["policy-effect:intent-service", "policy-effect:intent-household-income"]
      },
      actionTypeId: "town.policy.cancel_effects"
    }, {
      ...createDraftTownSnapshot(0),
      policyLevers: [
        { activeEffectIds: ["policy-effect:intent-service"], id: "public-services", label: "Public services", unit: "", value: 0.8 },
        { activeEffectIds: ["policy-effect:intent-household-income"], id: "household-income", label: "Household income", unit: "", value: 0.575 }
      ]
    });

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Policy effects", value: "Public services (policy-effect:intent-service), Household income (policy-effect:intent-household-income)" }
    ]));
  });

  it("resolves resident focus action residents from the current snapshot", () => {
    const snapshot = createDraftTownSnapshot(0);
    const residents = snapshot.residentSamples.slice(0, 2);
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      actionEvidenceEventId: "event-selection-focus",
      actionEvidenceSource: "policy_event",
      actionParameters: {
        focus: "stressed_residents",
        residentIds: residents.map((resident) => resident.id)
      },
      actionTypeId: "town.policy.resident_relief"
    }, snapshot);

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Action residents", value: residents.map((resident) => resident.name).join(", ") }
    ]));
  });

  it("includes resident impact rows when branch history carries them", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      residentServiceNeedDelta: -0.2,
      residentStressDelta: -0.18,
      strainedResidentDelta: -1
    });

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Resident stress", value: "-0.18" },
      { label: "Resident need", value: "-0.2" },
      { label: "Resident watch", value: "-1" }
    ]));
    expect(detail?.decisionSignals).toEqual([{
      label: "Resident impact",
      tone: "good",
      value: "improved:aggregate / stress -0.18 / need -0.2 / watch -1"
    }]);
    expect(detail?.residentImpactSummary).toBe("resident impact: improved:aggregate / stress -0.18 / need -0.2 / watch -1");
  });

  it("includes household impact rows and traces when branch history carries them", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      householdCareNeedDelta: -0.22,
      householdImpactTraces: [{
        id: "household-a",
        name: "North homes household 1",
        careNeedDelta: -0.18,
        resourceNeedDelta: -0.12,
        stressDelta: -0.24
      }],
      householdResourceNeedDelta: -0.14,
      householdStressDelta: -0.26,
      strainedHouseholdDelta: -1
    });

    expect(detail?.rows).toEqual(expect.arrayContaining([
      { label: "Household stress", value: "-0.26" },
      { label: "Household care", value: "-0.22" },
      { label: "Household resource", value: "-0.14" },
      { label: "Household watch", value: "-1" }
    ]));
    expect(detail?.householdImpactSummary).toBe("household impact: stress -0.26 / care -0.22 / resource -0.14 / budget 0 / income 0 / watch -1");
    expect(detail?.householdImpactTraceSummaries).toEqual([
      "North homes household 1: stress -0.24 / care -0.18 / resource -0.12 / budget 0 / income 0"
    ]);
  });

  it("exposes resident impact traces for selected run detail", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      targetObjectIds: ["resident-1"],
      residentImpactTraces: [{
        id: "resident-1",
        kind: "elder",
        name: "Utility edge residents #1",
        ontologyTypeId: "ontology:elder",
        routinePhase: "service",
        serviceNeedDelta: -0.2,
        stressDelta: -0.18
      }]
    });

    expect(detail?.residentImpactTraces).toEqual([{
      id: "resident-1",
      kind: "elder",
      name: "Utility edge residents #1",
      ontologyTypeId: "ontology:elder",
      routinePhase: "service",
      serviceNeedDelta: -0.2,
      stressDelta: -0.18
    }]);
    expect(detail?.residentImpactSummary).toBe("resident impact: neutral:1 resident / stress 0 / need 0 / watch 0");
    expect(detail?.residentCareOutcomeSummary).toBe("care outcome: 1/1 improved targets / stress -0.18 / need -0.2");
    expect(detail?.decisionSignals).toEqual([{
      label: "Resident impact",
      tone: "neutral",
      value: "neutral:1 resident / stress 0 / need 0 / watch 0"
    }, {
      label: "Care outcome",
      tone: "good",
      value: "1/1 improved targets / stress -0.18 / need -0.2"
    }]);
    expect(detail?.residentImpactTraceSummaries).toEqual([
      "Utility edge residents #1 (elder, service / ontology:elder): stress -0.18 / need -0.2"
    ]);
  });

  it("exposes resident lifecycle events for selected run detail", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      residentLifecycleEvents: [{
        detail: "north-homes -> market-core",
        id: "2:resident-1:moved",
        residentId: "resident-1",
        residentLabel: "Market worker #1",
        severity: "info",
        tick: 2,
        type: "moved"
      }, {
        detail: "ontology:worker -> ontology:rewritten",
        id: "2:resident-2:identity_drift",
        residentId: "resident-2",
        residentLabel: "Utility planner #1",
        severity: "risk",
        tick: 2,
        type: "identity_drift"
      }]
    });

    expect(detail?.residentLifecycleSummary).toBe("resident lifecycle: 2 events / 1 risk / 0 watch");
    expect(detail?.residentLifecycleEventSummaries).toEqual([
      "Market worker #1: moved / north-homes -> market-core",
      "Utility planner #1: identity_drift / ontology:worker -> ontology:rewritten"
    ]);
    expect(detail?.residentLifecycleEvents).toHaveLength(2);
  });

  it("formats decision trace when a run was selected by automation", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Surge services is ready for automated execution.",
          isExecutable: true,
          label: "Surge services",
          source: "execution_plan"
        },
        reason: "Ready with calibrated strong score 84.",
        signals: [{ label: "Score", tone: "good", value: "84 / 72" }]
      }
    });

    expect(detail?.decisionSummary).toBe("autopilot: Ready with calibrated strong score 84.");
    expect(detail?.commandSummary).toBe("command executed (plan): Surge services");
    expect(detail?.rows.slice(-4)).toEqual([
      { label: "Command source", value: "plan" },
      { label: "Command review", value: "not required" },
      { label: "Command id", value: "rec-surge" },
      { label: "Command evidence", value: "Surge services is ready for automated execution." }
    ]);
    expect(detail?.decisionSignals).toEqual([
      { label: "Score", tone: "good", value: "84 / 72" }
    ]);
    expect(detail?.traceSummary).toMatchObject({
      label: "Trace partial",
      tone: "watch"
    });
    expect(detail?.traceAction).toEqual({
      detail: "Add missing trace signals: Roadmap, Run outcome, Scheduler, Trace quality.",
      label: "Complete trace signals",
      missingLabels: ["Roadmap", "Run outcome", "Scheduler", "Trace quality"],
      tone: "watch"
    });
    expect(detail?.traceCompletionSteps.map((step) => step.label)).toEqual([
      "Add Roadmap",
      "Add Run outcome",
      "Add Scheduler",
      "Add Trace quality",
      "Add Maintenance"
    ]);
  });

  it("surfaces scheduler intent from decision signals", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Scheduler executed the current run control intent.",
          isExecutable: true,
          label: "Surge services",
          source: "execution_plan"
        },
        reason: "The run scheduler selected the execution plan.",
        signals: [
          { label: "Scheduler", tone: "good", value: "execute:autopilot:Surge services" },
          { label: "Score", tone: "good", value: "84 / 72" }
        ]
      }
    });

    expect(detail?.schedulerSummary).toBe("scheduler: execute:autopilot:Surge services");
  });

  it("surfaces roadmap state from decision signals", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Roadmap was clear enough for automated execution.",
          isExecutable: true,
          label: "Surge services",
          source: "execution_plan"
        },
        reason: "Roadmap signal was included in the execution trace.",
        signals: [
          { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Score", tone: "good", value: "84 / 72" }
        ]
      }
    });

    expect(detail?.roadmapSummary).toBe("roadmap: 3 done / 1 active / 0 watch / 0 pending");
  });

  it("surfaces resident render layer state from decision signals", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "manual",
        command: {
          actionId: "resident_relief",
          detail: "Resident layer was under watch when relief executed.",
          isExecutable: true,
          label: "Resident relief",
          source: "execution_plan"
        },
        reason: "Resident pressure triggered a manual intervention.",
        signals: [
          { label: "Resident layer", tone: "warn", value: "8 points / 2 highlighted / 2 stress watch / 1 need watch" },
          { label: "Scheduler", tone: "good", value: "manual_action:primary_action:Run resident relief" }
        ]
      }
    });

    expect(detail?.residentLayerSummary).toBe("resident layer: 8 points / 2 highlighted / 2 stress watch / 1 need watch");
  });

  it("surfaces explained trace coverage from decision signals", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Trace coverage was complete when the branch executed.",
          isExecutable: true,
          label: "Surge services",
          source: "execution_plan"
        },
        reason: "Core trace dimensions were covered.",
        signals: [
          { label: "Roadmap", tone: "good", value: "3 done / 1 active / 0 watch / 0 pending" },
          { label: "Run outcome", tone: "good", value: "compare" },
          { label: "Scheduler", tone: "good", value: "execute:autopilot:Surge services" },
          { label: "Trace quality", tone: "good", value: "plan-backed" }
        ]
      }
    });

    expect(detail?.traceSummary).toEqual({
      detail: "4 signals present with roadmap, outcome, scheduler, and trace quality covered.",
      label: "Trace explained",
      missingLabels: [],
      presentLabels: ["Roadmap", "Run outcome", "Scheduler", "Trace quality"],
      tone: "ready"
    });
    expect(detail?.traceAction).toBeUndefined();
    expect(detail?.traceCompletionSteps).toEqual([{
      detail: "Attach the maintenance controller state that was active for this run.",
      label: "Add Maintenance",
      signalLabel: "Maintenance",
      source: "maintenance"
    }]);
  });

  it("surfaces repaired command provenance for review", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Recovered from executed run 4->5; source command evidence was reconstructed from branch history.",
          isExecutable: true,
          label: "Surge services",
          source: "history_repair"
        },
        reason: "Recovered command evidence after audit repair.",
        signals: []
      }
    });

    expect(detail?.commandSummary).toBe("command executed (repair pending): Surge services");
    expect(detail?.rows.slice(-4)).toEqual([
      { label: "Command source", value: "repair pending" },
      { label: "Command review", value: "pending" },
      { label: "Command id", value: "rec-surge" },
      { label: "Command evidence", value: "Recovered from executed run 4->5; source command evidence was reconstructed from branch history." }
    ]);
  });

  it("marks repaired command provenance after review", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        command: {
          actionId: "rec-surge",
          detail: "Recovered from executed run 4->5; source command evidence was reconstructed from branch history.",
          isExecutable: true,
          label: "Surge services",
          provenanceReviewed: true,
          source: "history_repair"
        },
        reason: "Reviewed repaired command evidence.",
        signals: []
      }
    });

    expect(detail?.rows.find((row) => row.label === "Command review")).toEqual({
      label: "Command review",
      value: "reviewed"
    });
    expect(detail?.commandSummary).toBe("command executed (repair reviewed): Surge services");
  });

  it("marks autopilot history when command trace is missing", () => {
    const detail = describeTownBranchHistoryEntry({
      ...historyEntry(),
      decisionTrace: {
        actor: "autopilot",
        reason: "Ready with calibrated strong score 84.",
        signals: [
          { label: "Score", tone: "good", value: "84 / 72" },
          { label: "Maintenance", tone: "neutral", value: "hold:Maintenance standby" }
        ]
      }
    });

    expect(detail?.decisionSummary).toBe("autopilot: Ready with calibrated strong score 84.");
    expect(detail?.commandSummary).toBe("command trace missing");
    expect(detail?.maintenanceSummary).toBe("maintenance: hold:Maintenance standby");
    expect(detail?.rows.at(-1)).toEqual({ label: "Command source", value: "missing" });
  });
});

describe("townBranchHistoryHighlightObjectIds", () => {
  it("combines explicit targets with impacted resident samples", () => {
    expect(townBranchHistoryHighlightObjectIds({
      householdImpactTraces: [{
        id: "household-1",
        name: "Household #1",
        careNeedDelta: -0.1,
        resourceNeedDelta: -0.1,
        stressDelta: -0.1
      }],
      residentImpactTraces: [{
        id: "resident-1",
        kind: "elder",
        name: "Resident #1",
        routinePhase: "service",
        serviceNeedDelta: -0.2,
        stressDelta: -0.1
      }, {
        id: "district-a",
        kind: "worker",
        name: "Resident #2",
        routinePhase: "work",
        serviceNeedDelta: -0.1,
        stressDelta: -0.05
      }],
      targetObjectIds: ["district-a", "cohort-1"]
    })).toEqual(["district-a", "cohort-1", "household-1", "resident-1"]);
  });

  it("returns an empty list without selected history", () => {
    expect(townBranchHistoryHighlightObjectIds(undefined)).toEqual([]);
  });
});

function historyEntry(): TownBranchHistoryEntry {
  return {
    actionId: "rec-surge",
    actionTitle: "Surge services",
    id: "history-1",
    previewScore: 0.82,
    previewSource: "dry_run",
    previewStressDelta: -0.18,
    resourceDelta: 3,
    stressDelta: -0.2,
    strainedDistrictDelta: -1,
    strategy: "aggressive",
    targetObjectIds: ["district-a", "district-b"],
    tickFrom: 4,
    tickTo: 5,
    verdict: "improved"
  };
}
