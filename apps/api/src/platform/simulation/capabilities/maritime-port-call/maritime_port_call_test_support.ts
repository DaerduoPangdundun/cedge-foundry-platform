import type { MaritimePortCallDecisionScenario } from "./maritime_port_call_input.js";
import type { MaritimePortCallScenarioPerturbations } from "./maritime_port_call_ontology_materializer.js";

export function maritimePortCallScenarioFixture(
  patch: Partial<MaritimePortCallDecisionScenario> = {}
): MaritimePortCallDecisionScenario {
  return {
    version: 2,
    dataClass: "mixed_real_baseline_synthetic_scenario",
    baseline: {
      dataClass: "licensed_current_baseline",
      portCallId: "name:tenaga-baru-i:id:2026-07-21T23:59:00+08:00:SGSIN:WJFP",
      vesselId: "name:tenaga-baru-i:id",
      arrivalPortId: "SGSIN",
      originLocationId: "DISEMB-GRD-EAST-BOUND",
      destinationLocationId: "JURONG-FISHING-PORT",
      sourceSavedObjectSetId: "saved-object-set:port-calls",
      membershipVersion: "membership-port-calls-v1",
      frozenAt: "2026-07-22T00:00:00.000Z"
    },
    vesselAssumptions: {
      dataClass: "scenario_assumption",
      draughtMeters: 8.5,
      vesselLengthMeters: 145
    },
    weather: {
      thunderstormProbability: 0.8,
      crosswindKnots: 26,
      visibilityNauticalMiles: 1.8,
      currentKnots: 2.1,
      safeAfterMinutes: 90,
      thresholds: {
        maxThunderstormProbability: 0.55,
        maxCrosswindKnots: 22,
        minVisibilityNauticalMiles: 2.5,
        maxCurrentKnots: 2.5
      }
    },
    berthPlan: {
      plannedBerthId: "berth-planned",
      releaseDelayMinutes: 150,
      candidates: [{
        berthId: "berth-planned",
        availableInMinutes: 150,
        maxDraughtMeters: 9.6,
        maxVesselLengthMeters: 180,
        compatible: true
      }, {
        berthId: "berth-alternative",
        availableInMinutes: 125,
        maxDraughtMeters: 10.4,
        maxVesselLengthMeters: 210,
        compatible: true,
        serviceRescheduleMinutes: 120
      }]
    },
    tideWindows: [{
      windowId: "tide-window-one",
      startMinute: 90,
      endMinute: 180,
      maxDraughtMeters: 9.2,
      safetyMarginMeters: 0.7
    }, {
      windowId: "tide-window-two",
      startMinute: 240,
      endMinute: 360,
      maxDraughtMeters: 9.6,
      safetyMarginMeters: 1.1
    }],
    documents: {
      missingEvidenceIds: ["evidence:mandatory-port-call-document"],
      resolutionMinutes: 80
    },
    services: {
      pilotAvailableInMinutes: 95,
      tugAvailableInMinutes: 100,
      conflictCount: 2,
      rescheduleMinutes: 20
    },
    queue: {
      anchorageWaitMinutes: 70,
      vesselsAhead: 3,
      downstreamPortCallIds: ["downstream-1", "downstream-2", "downstream-3", "downstream-4"],
      reorderable: true
    },
    economics: {
      delayCostSgdPerHour: 4200,
      fuelTonnesPerHourWaiting: 0.42,
      co2eTonnesPerFuelTonne: 3.114
    },
    governance: {
      licensedUseAllowed: true,
      dataConfidenceScore: 0.84,
      minDataConfidenceScore: 0.65,
      snapshotObjectVersions: {
        "PortCall:name:tenaga-baru-i:id:2026-07-21T23:59:00+08:00:SGSIN:WJFP": "object-version:port-call-1",
        "Vessel:name:tenaga-baru-i:id": "object-version:vessel-1",
        "Port:SGSIN": "object-version:port-1"
      }
    },
    ...patch
  };
}

export function maritimePortCallPerturbationsFixture(): MaritimePortCallScenarioPerturbations {
  const scenario = maritimePortCallScenarioFixture();
  return {
    vesselAssumptions: scenario.vesselAssumptions,
    weather: scenario.weather,
    berthPlan: scenario.berthPlan,
    tideWindows: scenario.tideWindows,
    documents: scenario.documents,
    services: scenario.services,
    queue: scenario.queue,
    economics: scenario.economics,
    dataConfidenceScore: scenario.governance.dataConfidenceScore,
    minDataConfidenceScore: scenario.governance.minDataConfidenceScore
  };
}
