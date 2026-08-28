import { describe, expect, it } from "vitest";

import { mapSimulationLedgerToTownSnapshot } from "./simulationApiTownAdapter";
import type { SimulationLedgerSnapshot } from "./simulationApiClient";

describe("mapSimulationLedgerToTownSnapshot", () => {
  it("projects simulation ledger state into the town view model", () => {
    const snapshot = mapSimulationLedgerToTownSnapshot(ledger(), 3);

    expect(snapshot.id).toBe("run-town");
    expect(snapshot.source.mode).toBe("api");
    expect(snapshot.source).toMatchObject({
      authority: "backend_ledger",
      committedTicks: 7,
      lastCommittedTick: 7,
      runId: "run-town"
    });
    expect(snapshot.districts[0]?.id).toBe("district-north");
    expect(snapshot.districts[0]?.population).toBe(4200);
    expect(snapshot.residentCohorts[0]).toMatchObject({
      districtId: "district-north",
      health: 0.77,
      id: "cohort-workers",
      kind: "worker",
      objectTypeId: "town_resident_cohort",
      serviceNeed: 0.63,
      size: 640,
      stress: 0.58,
      workDistrictId: "market-core"
    });
    expect(snapshot.residentHouseholds?.[0]).toMatchObject({
      budgetPressure: 0.41,
      careNeed: 0.57,
      homeDistrictId: "district-north",
      id: "household-ada",
      objectTypeId: "town_resident_household",
      residentIds: ["resident-ada"],
      resourceNeed: 0.49,
      stress: 0.52
    });
    expect(snapshot.residentSamples[0]).toMatchObject({
      behaviorConfidence: 0.81,
      behaviorCoverage: "covered",
      behaviorIntent: "seek_care",
      behaviorPriority: "high",
      cohortId: "cohort-workers",
      currentDistrictId: "market-core",
      householdId: "household-ada",
      health: 0.74,
      id: "resident-ada",
      identityReadiness: "linked",
      kind: "worker",
      objectTypeId: "town_resident",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work",
      serviceFacilityId: "town-clinic",
      stress: 0.61,
      serviceOutcome: "served",
      serviceWaitPressure: 0,
      traits: expect.objectContaining({
        carePriority: 1.22,
        resourcePriority: "power",
        tags: ["operator", "night-shift"]
      })
    });
    expect(snapshot.resources.find((resource) => resource.kind === "water")?.current).toBe(214);
    expect(snapshot.facilities.find((facility) => facility.id === "grain-depot")).toMatchObject({
      id: "grain-depot",
      kind: "warehouse",
      load: 0.755,
      name: "Grain Depot"
    });
    expect(snapshot.facilities.find((facility) => facility.id === "town-clinic")).toMatchObject({
      id: "town-clinic",
      kind: "clinic",
      serviceCapacity: 2,
      serviceDemandCount: 3,
      serviceQueueState: "watch",
      serviceServedCount: 2,
      serviceWaitingCount: 1
    });
    expect(snapshot.facilityBottleneck).toMatchObject({
      bottleneckCount: 1,
      shortageResources: ["food"],
      state: "watch",
      topFacilityId: "grain-depot",
      topFacilityKind: "warehouse",
      topFacilityLabel: "Grain Depot (warehouse)",
      topLoadLoss: 0.12,
      topResourceKinds: ["food"],
      topScore: 0.34,
      totalLoadLoss: 0.12
    });
    expect(snapshot.events[0]?.severity).toBe("watch");
    expect(snapshot.events[0]?.detail).toBe("Boosted 1 service region; produced 8 units, unmet demand 0.");
    expect(snapshot.events[0]?.impactValue).toBe(0);
    expect(snapshot.events.some((event) => event.title === "Resident service: waiting")).toBe(true);
    expect(snapshot.events.find((event) => event.title === "Resident service: waiting")).toMatchObject({
      detail: "Waiting Resident waiting at town-clinic / wait 100%",
      districtId: "town-clinic",
      impactValue: 1,
      severity: "watch"
    });
    expect(snapshot.events.find((event) => event.title === "Resident focus: Risk Resident")).toMatchObject({
      detail: "Risk Resident -> resident_dossier_review / identity_risk / score 82",
      districtId: "resident-risk",
      impactValue: 0.82,
      severity: "risk"
    });
    expect(snapshot.events.find((event) => event.title === "Cancelled town.policy.household_income_support policy effect")).toMatchObject({
      districtId: "policy-effect:intent-household-income",
      severity: "watch"
    });
    expect(snapshot.recommendations[0]?.actionTypeId).toBe("town.policy.adjust_services");
    expect(snapshot.recommendations[0]?.targetObjectIds).toEqual(["utility"]);
    expect(snapshot.recommendations[0]?.strategy).toBe("aggressive");
    expect(snapshot.recommendations[0]?.expectedUnmetDemandReduction).toBe(6);
    expect(snapshot.recommendations[0]?.estimatedCost).toBe(9.6);
    expect(snapshot.recommendations[0]?.priorityScore).toBe(0.77);
    expect(snapshot.recommendations[1]).toMatchObject({
      actionTypeId: "town.policy.household_income_support",
      estimatedCost: 5.02,
      targetObjectIds: ["household-ada"],
      title: "Household income support"
    });
    expect(snapshot.recommendations[2]).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      estimatedCost: 2,
      targetObjectIds: ["resident-ada", "household-ada", "cohort-workers", "market-core"],
      title: "Resident relief"
    });
    expect(snapshot.recommendations[3]).toMatchObject({
      actionTypeId: "town.policy.adjust_inventory",
      estimatedCost: 4.8,
      targetObjectIds: ["grain-depot", "market-core"],
      title: "Buffer food for Grain Depot"
    });
    expect(snapshot.recommendations[3]?.parameters).toMatchObject({
      facilityIds: ["grain-depot"],
      focus: "facility_bottleneck",
      resourceId: "food"
    });
    expect(snapshot.recommendations[4]).toMatchObject({
      actionTypeId: "town.policy.adjust_services",
      estimatedCost: 3.2,
      targetObjectIds: ["town-clinic"],
      title: "Expand service capacity"
    });
    expect(snapshot.recommendations[4]?.parameters).toMatchObject({
      facilityIds: ["town-clinic"],
      focus: "service_capacity_queue",
      serviceWaitingCount: 1
    });
    expect(snapshot.policyAffordability).toMatchObject({
      affordableCount: 4,
      budgetCurrent: 318,
      budgetWarningLevel: 144,
      recommendationCount: 4,
      state: "clear",
      topCost: 9.6,
      totalCost: 21.42,
      unaffordableCount: 0
    });
    expect(snapshot.residentCareEffectiveness).toMatchObject({
      affectedTargets: 2,
      improvedTargets: 1,
      runsWithOutcome: 1,
      serviceNeedDelta: -0.04,
      state: "mixed",
      stressDelta: -0.03,
      worsenedTargets: 0
    });
    expect(snapshot.runHealth).toMatchObject({
      blockers: 0,
      score: 1,
      state: "ready",
      watches: 0
    });
    expect(snapshot.residentBehaviorIntent).toMatchObject({
      attentionState: "risk",
      highPriorityCount: 2,
      reviewIdentityCount: 1,
      seekCareCount: 1,
      stabilizeHouseholdCount: 1,
      totalResidents: 3,
      workOrCommuteCount: 0
    });
    expect(snapshot.residentBehaviorCoverage).toMatchObject({
      coveredCount: 1,
      highCoveredCount: 1,
      highIntentCount: 2,
      missedHighCount: 1,
      state: "partial",
      totalIntentCount: 3
    });
    expect(snapshot.residentCareQueue).toMatchObject({
      criticalCount: 1,
      queueState: "critical",
      residentCount: 3,
      watchCount: 1
    });
    expect(snapshot.residentDossierQueue).toMatchObject({
      activeCount: 1,
      queueState: "risk",
      quietCount: 1,
      riskCount: 1,
      reviewedRiskCount: 0,
      totalResidents: 3,
      unreviewedRiskCount: 2
    });
    expect(snapshot.residentHouseholdPressure).toMatchObject({
      criticalCount: 0,
      householdCount: 2,
      queueState: "watch",
      watchCount: 1
    });
    expect(snapshot.residentOntologyReadiness).toMatchObject({
      districtLinkedCount: 2,
      householdLinkedCount: 2,
      missingCount: 1,
      ontologyLinkedCount: 2,
      state: "watch",
      totalResidents: 3,
      traitReadyCount: 2,
      uniqueOntologyTypeCount: 2
    });
    expect(snapshot.residentStateView).toMatchObject({
      attentionState: "risk",
      linkedIdentityCount: 2,
      partialIdentityCount: 1,
      riskCount: 1,
      totalResidents: 3,
      unlinkedIdentityCount: 0,
      unreviewedRiskCount: 2,
      watchCount: 1
    });
    expect(snapshot.residentSelection).toMatchObject({
      attentionState: "risk",
      evidenceEventId: "event-9",
      evidenceSource: "policy_event",
      focusedResidentId: "resident-risk",
      focusedResidentLabel: "Risk Resident",
      manualActionId: "resident_dossier_review",
      pressureScore: 0.82,
      reason: "identity_risk"
    });
    expect(snapshot.residentIdentityContinuity).toMatchObject({
      enteredCount: 1,
      exitedCount: 1,
      householdChangedCount: 0,
      locationChangedCount: 0,
      ontologyChangedCount: 0,
      phaseChangedCount: 0,
      retainedCount: 2,
      state: "watch",
      totalResidents: 3,
      traitSeedChangedCount: 0
    });
    expect(snapshot.residentLifecycle).toMatchObject({
      enteredCount: 1,
      eventCount: 2,
      exitedCount: 1,
      identityDriftCount: 0,
      movedCount: 0,
      phaseChangedCount: 0,
      state: "risk"
    });
    expect(snapshot.residentServiceOutcome).toMatchObject({
      capacity: 2,
      demandCount: 3,
      evidenceEventCount: 3,
      evidenceState: "covered",
      missingEvidenceCount: 0,
      servedCount: 2,
      state: "queued",
      utilization: 1.5,
      waitingCount: 1
    });
    expect(snapshot.residentPolicyEffects).toMatchObject({
      activeCount: 3,
      householdIncomeCount: 1,
      residentReliefCount: 1,
      serviceCount: 1,
      state: "broad"
    });
    expect(snapshot.policyEffectEvidence).toMatchObject({
      activeEffectCount: 3,
      evidenceBackedEffectCount: 3,
      missingEvidenceEffectCount: 0,
      state: "covered"
    });
    expect(snapshot.policyLifecycle).toMatchObject({
      activeEffectCount: 3,
      averagePriorityScore: 0.837,
      maxRemainingTicks: 2,
      priorityScoredEffectCount: 3,
      state: "active"
    });
    expect(snapshot.policyLevers.find((lever) => lever.id === "public-services")).toMatchObject({
      activeEffectCount: 1,
      activeEffectEvidenceEventIds: ["event-2"],
      activeEffectEvidenceSources: ["proposal_evidence"],
      activeEffectIds: ["policy-effect:intent-service"],
      activeEffectPriorityScores: [0.82],
      effectStatus: "active",
      lastAppliedTick: 7,
      remainingTicks: 2,
      source: "api",
      value: 0.833
    });
    expect(snapshot.policyLevers.find((lever) => lever.id === "resident-relief")).toMatchObject({
      activeEffectCount: 1,
      activeEffectEvidenceEventIds: ["event-4"],
      activeEffectEvidenceSources: ["proposal_evidence"],
      activeEffectIds: ["policy-effect:intent-relief"],
      activeEffectPriorityScores: [0.91],
      remainingTicks: 1,
      source: "api",
      value: 1
    });
    expect(snapshot.policyLevers.find((lever) => lever.id === "household-income")).toMatchObject({
      activeEffectCount: 1,
      activeEffectEvidenceEventIds: ["event-5"],
      activeEffectEvidenceSources: ["policy_event"],
      activeEffectIds: ["policy-effect:intent-household-income"],
      activeEffectPriorityScores: [0.78],
      remainingTicks: 1,
      source: "api",
      value: 0.575
    });
  });

  it("prefers backend town resident tracking records over raw resident state rows", () => {
    const source = ledger();
    const townResidents = {
      ok: true as const,
      kind: "simulation_town_residents" as const,
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: source.run,
      residents: [{
        behaviorIntent: "stabilize_household",
        cohortId: "cohort-elders",
        currentRegionId: "south-homes",
        health: 0.55,
        homeRegionId: "south-homes",
        householdId: "household-lin",
        identityReadiness: "unlinked" as const,
        kind: "elder",
        label: "Lin Elder",
        mobility: 0.42,
        ontologyTypeId: "ontology:town.elder",
        residentId: "resident-lin",
        routinePhase: "service" as const,
        serviceNeed: 0.84,
        status: "risk" as const,
        stress: 0.82,
        traits: {
          behaviorSeed: 41,
          resourcePriority: "budget",
          tags: ["elder"]
        },
        updatedTickIndex: 7
      }],
      summary: {
        averageServiceNeed: 0.84,
        averageStress: 0.82,
        currentTick: 7,
        householdLinkedCount: 1,
        linkedOntologyCount: 1,
        residentCount: 1,
        riskCount: 1,
        runId: "run-town",
        traitReadyCount: 1,
        watchCount: 0
      }
    };
    const snapshot = mapSimulationLedgerToTownSnapshot({
      ...source,
      townResidents,
      townSnapshot: {
        ok: true,
        kind: "simulation_town_snapshot",
        generatedAt: "2026-06-29T00:00:00.000Z",
        readiness: {
          status: "watch",
          issues: [{
            code: "town_snapshot.residents_at_risk",
            message: "1 resident(s) are in risk state.",
            severity: "warning"
          }],
          nextActions: ["Review resident risk records before committing another policy tick."]
        },
        run: source.run,
        summary: {
          averageServiceNeed: 0.84,
          averageStress: 0.82,
          currentTick: 7,
          eventCount: source.events.events.length,
          householdCoverage: 1,
          metricCount: source.metrics.metrics.length,
          ontologyCoverage: 1,
          residentCount: 1,
          riskCount: 1,
          runId: "run-town",
          stateCount: source.state.states.length,
          traitCoverage: 1,
          watchCount: 0,
          workerQueue: {
            activeJobCount: 0,
            mode: "idle",
            nextTickIndex: 8
          }
        },
        townResidents,
        townStatus: {
          ok: true,
          kind: "simulation_town_status",
          generatedAt: "2026-06-29T00:00:00.000Z",
          run: source.run,
          state: source.state,
          metrics: source.metrics,
          events: source.events,
          summary: {
            currentTick: 7,
            districtCount: 1,
            eventCount: source.events.events.length,
            facilityCount: 0,
            metricCount: source.metrics.metrics.length,
            policyEffectCount: 0,
            recommendationCount: 0,
            residentCount: 1,
            resourceMetrics: [],
            residentRisk: {
              averageServiceNeed: 0.84,
              averageStress: 0.82,
              identityUnlinkedCount: 1,
              serviceNeedWatchCount: 1,
              stressWatchCount: 1
            },
            runId: "run-town",
            stateCount: source.state.states.length,
            workerQueue: {
              activeJobCount: 0,
              mode: "idle",
              nextTickIndex: 8
            }
          }
        }
      }
    }, 3);

    expect(snapshot.residentSamples).toHaveLength(1);
    expect(snapshot.residentSamples[0]).toMatchObject({
      behaviorCoverage: "open",
      behaviorIntent: "stabilize_household",
      behaviorPriority: "high",
      currentDistrictId: "south-homes",
      householdId: "household-lin",
      id: "resident-lin",
      identityReadiness: "unlinked",
      kind: "elder",
      name: "Lin Elder",
      ontologyTypeId: "ontology:town.elder",
      routinePhase: "service",
      serviceNeed: 0.84,
      stress: 0.82,
      traits: expect.objectContaining({
        behaviorSeed: 41,
        resourcePriority: "budget",
        tags: ["elder"]
      })
    });
    expect(snapshot.source.detail).toContain("1 tracked residents");
    expect(snapshot.source.detail).toContain("readiness watch(1)");
  });

  it("prefers backend town-world projection rows for map resources and facilities", () => {
    const source = ledger();
    const snapshot = mapSimulationLedgerToTownSnapshot({
      ...source,
      townWorld: {
        ok: true,
        kind: "simulation_town_world",
        generatedAt: "2026-06-29T00:00:00.000Z",
        run: source.run,
        readiness: {
          status: "watch",
          issues: [],
          nextActions: []
        },
        summary: {
          currentTick: 7,
          districtCount: 1,
          facilityCount: 1,
          policyEffectCount: 0,
          recommendationCount: 0,
          residentCount: 0,
          resourceCount: 1,
          riskCount: 0,
          runId: "run-town",
          stateCount: 2,
          watchCount: 0
        },
        districts: [{
          districtId: "world-district",
          employment: 0.72,
          health: 0.83,
          kind: "market",
          label: "World District",
          population: 888,
          position: { x: 44, y: 55 },
          size: { height: 77, width: 66 },
          state: {},
          stress: 0.31,
          updatedTickIndex: 7
        }],
        facilities: [{
          facilityId: "world-clinic",
          kind: "clinic",
          label: "World Clinic",
          load: 0.42,
          position: { x: 111, y: 222 },
          state: {
            serviceCapacity: 5,
            serviceDemandCount: 4,
            serviceQueueState: "clear",
            serviceServedCount: 4,
            serviceWaitingCount: 0
          },
          updatedTickIndex: 7
        }],
        policyEffects: [],
        recommendations: [],
        residents: [],
        resources: [{
          capacity: 260,
          metricKey: "town.resource.water",
          metricValue: 199,
          resourceKind: "water",
          tickIndex: 7,
          trendPerHour: -3,
          unit: "m3/h"
        }]
      }
    }, 3);

    expect(snapshot.districts[0]).toMatchObject({
      employment: 0.72,
      health: 0.83,
      height: 77,
      id: "world-district",
      kind: "market",
      name: "World District",
      population: 888,
      stress: 0.31,
      width: 66,
      x: 44,
      y: 55
    });
    expect(snapshot.facilities[0]).toMatchObject({
      id: "world-clinic",
      kind: "clinic",
      load: 0.42,
      name: "World Clinic",
      serviceCapacity: 5,
      serviceQueueState: "clear",
      x: 111,
      y: 222
    });
    expect(snapshot.resources.find((resource) => resource.kind === "water")).toMatchObject({
      current: 199,
      trendPerHour: -3,
      unit: "m3/h"
    });
    expect(snapshot.source.detail).toContain("world 0 residents/1 districts/1 facilities");
  });

  it("derives policy lifecycle from effect state rows when metrics lag", () => {
    const base = ledger();
    const snapshot = mapSimulationLedgerToTownSnapshot({
      ...base,
      events: {
        ...base.events,
        events: []
      },
      metrics: {
        ...base.metrics,
        metrics: []
      },
      state: {
        ...base.state,
        states: [{
          runId: "run-town",
          objectId: "policy-effect:intent-expiring",
          objectTypeId: "town_policy_effect",
          tickIndex: 9,
          state: {
            actionTypeId: "town.policy.adjust_services",
            durationTicks: 3,
            effectKind: "service",
            effectiveIntensity: 0.4,
            expiresAtTick: 10,
            intensity: 1.2,
            intentId: "intent-expiring",
            lastAppliedTick: 9,
            priorityScore: 0.4,
            remainingTicks: 1,
            status: "active",
            targetObjectIds: ["town-clinic"]
          },
          derivedMetrics: {
            effectiveIntensity: 0.4,
            remainingTicks: 1
          },
          updatedAt: "2026-06-26T00:00:00.000Z"
        }]
      }
    }, 3);

    expect(snapshot.policyEffectEvidence).toMatchObject({
      activeEffectCount: 1,
      evidenceBackedEffectCount: 0,
      missingEvidenceEffectCount: 1,
      state: "missing"
    });
    expect(snapshot.policyLifecycle).toMatchObject({
      activeEffectCount: 1,
      averagePriorityScore: 0.4,
      maxRemainingTicks: 1,
      priorityScoredEffectCount: 1,
      state: "expiring"
    });
    expect(snapshot.policyLevers.find((lever) => lever.id === "public-services")).toMatchObject({
      activeEffectCount: 1,
      effectStatus: "active",
      remainingTicks: 1,
      value: 0.4
    });
  });

  it("merges same-tick policy summary metrics from multiple runners", () => {
    const base = ledger();
    const snapshot = mapSimulationLedgerToTownSnapshot({
      ...base,
      events: {
        ...base.events,
        events: []
      },
      metrics: {
        ...base.metrics,
        metrics: [
          policyMetric("resource", "town.policy.effects.active", 1, {
            activeEffectCount: 1,
            evidenceBackedEffectCount: 1,
            maxRemainingTicks: 3,
            missingEvidenceEffectCount: 0,
            priorityScoredEffectCount: 1,
            totalEffectiveIntensity: 0.8
          }),
          policyMetric("resident", "town.policy.effects.active", 2, {
            activeEffectCount: 2,
            evidenceBackedEffectCount: 1,
            maxRemainingTicks: 1,
            missingEvidenceEffectCount: 1,
            priorityScoredEffectCount: 2,
            totalEffectiveIntensity: 1.4
          }),
          policyMetric("resource", "town.policy.effects.evidence_backed_count", 1, { state: "covered" }),
          policyMetric("resident", "town.policy.effects.evidence_backed_count", 1, { state: "missing" }),
          policyMetric("resource", "town.policy.effects.missing_evidence_count", 0, { state: "covered" }),
          policyMetric("resident", "town.policy.effects.missing_evidence_count", 1, { state: "missing" }),
          policyMetric("resource", "town.policy.effects.evidence_coverage_state", 2, {
            activeEffectCount: 1,
            evidenceBackedEffectCount: 1,
            missingEvidenceEffectCount: 0,
            state: "covered"
          }),
          policyMetric("resident", "town.policy.effects.evidence_coverage_state", 1, {
            activeEffectCount: 2,
            evidenceBackedEffectCount: 1,
            missingEvidenceEffectCount: 1,
            state: "missing"
          }),
          policyMetric("resource", "town.policy.lifecycle.state", 2, {
            activeEffectCount: 1,
            averagePriorityScore: 0.9,
            maxRemainingTicks: 3,
            priorityScoredEffectCount: 1,
            state: "active"
          }),
          policyMetric("resident", "town.policy.lifecycle.state", 1, {
            activeEffectCount: 2,
            averagePriorityScore: 0.6,
            maxRemainingTicks: 1,
            priorityScoredEffectCount: 2,
            state: "expiring"
          }),
          policyMetric("resource", "town.policy.lifecycle.max_remaining_ticks", 3, { state: "active" }),
          policyMetric("resident", "town.policy.lifecycle.max_remaining_ticks", 1, { state: "expiring" }),
          policyMetric("resource", "town.policy.lifecycle.priority_scored_count", 1, { state: "active" }),
          policyMetric("resident", "town.policy.lifecycle.priority_scored_count", 2, { state: "expiring" }),
          policyMetric("resource", "town.policy.lifecycle.average_priority_score", 0.9, { state: "active" }),
          policyMetric("resident", "town.policy.lifecycle.average_priority_score", 0.6, { state: "expiring" })
        ]
      },
      state: {
        ...base.state,
        states: []
      }
    }, 3);

    expect(snapshot.policyEffectEvidence).toMatchObject({
      activeEffectCount: 3,
      evidenceBackedEffectCount: 2,
      missingEvidenceEffectCount: 1,
      state: "missing"
    });
    expect(snapshot.policyLifecycle).toMatchObject({
      activeEffectCount: 3,
      averagePriorityScore: 0.7,
      maxRemainingTicks: 3,
      priorityScoredEffectCount: 3,
      state: "active"
    });
  });

  it("prefers proposal evidence actions when mapping backend recommendations", () => {
    const snapshot = mapSimulationLedgerToTownSnapshot({
      ...ledger(),
      proposalEvidence: {
        kind: "simulation_proposal_evidence",
        limit: 20,
        runId: "run-town",
        evidence: {
          eventIds: ["event-7"],
          generatedAt: "2026-06-26T00:00:00.000Z",
          metricIds: [],
          objectStateRefs: [],
          proposalActions: [{
            actionTypeId: "town.policy.adjust_services",
            confidence: 0.9,
            estimatedCost: 3.6,
            eventId: "event-7",
            parameters: {
              facilityIds: ["town-clinic"],
              focus: "backend_evidence",
              serviceCapacity: 4
            },
            strategy: "conservative",
            targetObjectIds: ["town-clinic"],
            title: "Evidence capacity expansion"
          }],
          runId: "run-town",
          scenarioId: "scenario-town"
        }
      }
    }, 3);

    expect(snapshot.recommendations[0]).toMatchObject({
      actionTypeId: "town.policy.adjust_services",
      confidence: 0.9,
      evidenceEventId: "event-7",
      evidenceSource: "proposal_evidence",
      estimatedCost: 3.6,
      expectedUnmetDemandReduction: 1,
      id: "event-7",
      rationale: "Town Clinic has 1 residents waiting against capacity 2.",
      targetObjectIds: ["town-clinic"],
      title: "Evidence capacity expansion"
    });
    expect(snapshot.recommendations[0]?.parameters).toMatchObject({
      focus: "backend_evidence",
      serviceCapacity: 4
    });
  });
});

function policyMetric(
  source: string,
  metricKey: string,
  metricValue: number,
  dimensions: Record<string, number | string>
): SimulationLedgerSnapshot["metrics"]["metrics"][number] {
  return {
    metricId: `metric-${source}-${metricKey}`,
    runId: "run-town",
    tickId: "tick-7",
    tickIndex: 7,
    simTime: "2026-06-26T06:00:00.000Z",
    scopeType: "run",
    metricKey,
    metricValue,
    dimensions,
    createdAt: "2026-06-26T00:00:00.000Z"
  };
}

function ledger(): SimulationLedgerSnapshot {
  return {
    loadedAt: "2026-06-26T00:00:00.000Z",
    run: {
      ok: true,
      kind: "simulation_run",
      generatedAt: "2026-06-26T00:00:00.000Z",
      run: {
        runId: "run-town",
        scenarioId: "scenario-town",
        status: "running",
        clockMode: "manual",
        currentTick: 7,
        ledger: {
          authority: "backend_ledger",
          committedTicks: 7,
          lastCommittedTick: 7,
          updatedAt: "2026-06-26T00:00:00.000Z"
        },
        snapshot: {},
        parameters: {
          label: "API town"
        },
        createdAt: "2026-06-26T00:00:00.000Z",
        updatedAt: "2026-06-26T00:00:00.000Z",
        startedAt: "2026-06-26T06:00:00.000Z"
      }
    },
    state: {
      ok: true,
      kind: "simulation_state",
      generatedAt: "2026-06-26T00:00:00.000Z",
      runId: "run-town",
      states: [{
        runId: "run-town",
        objectId: "district-north",
        objectTypeId: "town_district",
        tickIndex: 7,
      state: {
        name: "North district",
        kind: "residential",
        population: 4200,
        stress: 0.44,
        health: 0.91
      },
      derivedMetrics: {},
      updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "cohort-workers",
        objectTypeId: "town_resident_cohort",
        tickIndex: 7,
        state: {
          name: "Worker cohort",
          kind: "worker",
          districtId: "district-north",
          homeDistrictId: "district-north",
          workDistrictId: "market-core",
          size: 640,
          stress: 0.58,
          health: 0.77,
          mobility: 0.69,
          serviceNeed: 0.63
        },
        derivedMetrics: {},
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "household-ada",
        objectTypeId: "town_resident_household",
        tickIndex: 7,
        state: {
          name: "Ada household",
          homeDistrictId: "district-north",
          residentIds: ["resident-ada"],
          budgetPressure: 0.41,
          careNeed: 0.57,
          incomeStability: 0.66,
          resourceNeed: 0.49,
          stress: 0.52
        },
        derivedMetrics: {},
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "resident-ada",
        objectTypeId: "town_resident",
        tickIndex: 7,
        state: {
          name: "Ada Worker",
          kind: "worker",
          ontologyTypeId: "ontology:worker.operator",
          householdId: "household-ada",
          cohortId: "cohort-workers",
          homeDistrictId: "district-north",
          currentDistrictId: "market-core",
          workDistrictId: "market-core",
          behaviorConfidence: 0.81,
          behaviorCoverage: "covered",
          behaviorIntent: "seek_care",
          behaviorPriority: "high",
          identityReadiness: "linked",
          routinePhase: "work",
          stress: 0.61,
          health: 0.74,
          mobility: 0.71,
          serviceFacilityId: "town-clinic",
          serviceNeed: 0.44,
          serviceOutcome: "served",
          serviceWaitPressure: 0,
          unreviewedIdentityRisk: 0,
          traits: {
            behaviorSeed: 9001,
            carePriority: 1.22,
            mobilityPreference: 0.93,
            resourcePriority: "power",
            serviceDemandWeight: 1.08,
            stressSensitivity: 0.88,
            tags: ["operator", "night-shift"]
          }
        },
        derivedMetrics: {},
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "town-clinic",
        objectTypeId: "town_facility",
        tickIndex: 7,
        state: {
          kind: "clinic",
          load: 1,
          name: "Town Clinic",
          serviceCapacity: 2,
          serviceDemandCount: 3,
          serviceQueueState: "watch",
          serviceServedCount: 2,
          serviceWaitingCount: 1,
          x: 392,
          y: 196
        },
        derivedMetrics: {
          load: 1,
          serviceDemandCount: 3,
          serviceServedCount: 2,
          serviceWaitingCount: 1
        },
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "grain-depot",
        objectTypeId: "town_facility",
        tickIndex: 7,
        state: {
          kind: "warehouse",
          load: 0.755,
          name: "Grain Depot",
          resourcePressure: 0,
          x: 472,
          y: 244
        },
        derivedMetrics: {
          load: 0.755,
          policyRelief: 0.12,
          resourcePressure: 0
        },
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "policy-effect:intent-service",
        objectTypeId: "town_policy_effect",
        tickIndex: 7,
        state: {
          actionTypeId: "town.policy.adjust_services",
          effectKind: "service",
          effectiveIntensity: 0.833,
          evidenceEventId: "event-2",
          evidenceSource: "proposal_evidence",
          durationTicks: 3,
          expiresAtTick: 9,
          intensity: 1.25,
          intentId: "intent-service",
          lastAppliedTick: 7,
          priorityScore: 0.82,
          remainingTicks: 2,
          status: "active",
          targetObjectIds: ["utility"]
        },
        derivedMetrics: {
          effectiveIntensity: 0.833,
          estimatedCost: 10,
          intensity: 1.25,
          remainingTicks: 2,
          targetCount: 1
        },
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "policy-effect:intent-relief",
        objectTypeId: "town_policy_effect",
        tickIndex: 7,
        state: {
          actionTypeId: "town.policy.resident_relief",
          effectKind: "resident_relief",
          effectiveIntensity: 1,
          evidenceEventId: "event-4",
          evidenceSource: "proposal_evidence",
          durationTicks: 2,
          expiresAtTick: 8,
          intensity: 2,
          intentId: "intent-relief",
          lastAppliedTick: 7,
          priorityScore: 0.91,
          remainingTicks: 1,
          status: "active",
          targetObjectIds: ["resident-ada"]
        },
        derivedMetrics: {
          effectiveIntensity: 1,
          estimatedCost: 6,
          intensity: 2,
          remainingTicks: 1,
          targetCount: 1
        },
        updatedAt: "2026-06-26T00:00:00.000Z"
      }, {
        runId: "run-town",
        objectId: "policy-effect:intent-household-income",
        objectTypeId: "town_policy_effect",
        tickIndex: 7,
        state: {
          actionTypeId: "town.policy.household_income_support",
          effectKind: "household_income",
          effectiveIntensity: 0.575,
          evidenceEventId: "event-5",
          evidenceSource: "policy_event",
          durationTicks: 2,
          expiresAtTick: 8,
          intensity: 1.15,
          intentId: "intent-household-income",
          lastAppliedTick: 7,
          priorityScore: 0.78,
          remainingTicks: 1,
          status: "active",
          targetObjectIds: ["household-ada"]
        },
        derivedMetrics: {
          effectiveIntensity: 0.575,
          estimatedCost: 4.6,
          intensity: 1.15,
          remainingTicks: 1,
          targetCount: 1
        },
        updatedAt: "2026-06-26T00:00:00.000Z"
      }]
    },
    metrics: {
      ok: true,
      kind: "simulation_metrics",
      generatedAt: "2026-06-26T00:00:00.000Z",
      runId: "run-town",
      metrics: [{
        metricId: "metric-water",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resource.water",
        metricValue: 214,
        unit: "m3/h",
        dimensions: {
          capacity: 280
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-affordable",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.affordable_count",
        metricValue: 4,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-budget-current",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.budget_current",
        metricValue: 318,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-budget-warning",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.budget_warning_level",
        metricValue: 144,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-recommendations",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.recommendation_count",
        metricValue: 4,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-top-cost",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.top_cost",
        metricValue: 9.6,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-total-cost",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.total_cost",
        metricValue: 21.42,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-unaffordable",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.unaffordable_count",
        metricValue: 0,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.affordability.state",
        metricValue: 0,
        dimensions: { state: "clear" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-run-health-blockers",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.run.health.blockers",
        metricValue: 0,
        dimensions: { state: "ready" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-run-health-score",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.run.health.score",
        metricValue: 1,
        dimensions: { state: "ready" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-run-health-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.run.health.state",
        metricValue: 0,
        dimensions: { state: "ready" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-run-health-watches",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.run.health.watches",
        metricValue: 0,
        dimensions: { state: "ready" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-attention",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.attention_state",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-high",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.high_priority_count",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-residents",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.resident_count",
        metricValue: 3,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-review",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.review_identity_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-care",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.seek_care_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-household",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.stabilize_household_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-intent-routine",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.intent.work_or_commute_count",
        metricValue: 0,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-coverage-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.coverage_state",
        metricValue: 2,
        dimensions: { state: "partial" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-covered",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.covered_count",
        metricValue: 1,
        dimensions: { state: "partial" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-high-covered",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.high_priority_covered",
        metricValue: 1,
        dimensions: { state: "partial" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-high-missed",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.high_priority_missed",
        metricValue: 1,
        dimensions: { state: "partial" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-high-total",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.high_priority_total",
        metricValue: 2,
        dimensions: { state: "partial" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-behavior-total",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.behavior.total_intent_count",
        metricValue: 3,
        dimensions: { state: "partial" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-care-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_queue.state",
        metricValue: 2,
        dimensions: { state: "critical" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-care-critical",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_queue.critical_count",
        metricValue: 1,
        dimensions: { state: "critical" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-care-residents",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_queue.resident_count",
        metricValue: 3,
        dimensions: { state: "critical" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-care-watch",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_queue.watch_count",
        metricValue: 1,
        dimensions: { state: "critical" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.state",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-active",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.active_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-quiet",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.quiet_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-reviewed",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.reviewed_risk_count",
        metricValue: 0,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-risk",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.risk_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-total",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.total_residents",
        metricValue: 3,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-dossier-unreviewed",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.dossier_queue.unreviewed_risk_count",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-districts",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.district_linked_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-households",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.household_linked_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-missing",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.missing_count",
        metricValue: 1,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-linked",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.ontology_linked_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.state",
        metricValue: 1,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-total",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.total_residents",
        metricValue: 3,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-traits",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.trait_ready_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-ontology-types",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.ontology.unique_type_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-attention",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.attention_state",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-linked",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.linked_identity_count",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-partial",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.partial_identity_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-risk",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.risk_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-total",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.total_residents",
        metricValue: 3,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-unlinked",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.unlinked_identity_count",
        metricValue: 0,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-unreviewed",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.unreviewed_risk_count",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-state-view-watch",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.state_view.watch_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-selection-focus",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.selection.focus",
        metricValue: 0.82,
        dimensions: {
          attentionState: "risk",
          manualActionId: "resident_dossier_review",
          reason: "identity_risk",
          residentId: "resident-risk",
          residentLabel: "Risk Resident"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-entered",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.entered_count",
        metricValue: 1,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-exited",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.exited_count",
        metricValue: 1,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-household",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.household_changed_count",
        metricValue: 0,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-location",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.location_changed_count",
        metricValue: 0,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-ontology",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.ontology_changed_count",
        metricValue: 0,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-phase",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.phase_changed_count",
        metricValue: 0,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-retained",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.retained_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.state",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-total",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.total_residents",
        metricValue: 3,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-identity-continuity-seed",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.identity_continuity.trait_seed_changed_count",
        metricValue: 0,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-entered",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.entered_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-events",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.event_count",
        metricValue: 2,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-exited",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.exited_count",
        metricValue: 1,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-identity",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.identity_drift_count",
        metricValue: 0,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-moved",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.moved_count",
        metricValue: 0,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-phase",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.phase_changed_count",
        metricValue: 0,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-lifecycle-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.lifecycle.state",
        metricValue: 3,
        dimensions: { state: "risk" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-facility-bottleneck-count",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.facility_bottleneck.count",
        metricValue: 1,
        dimensions: {
          shortageResources: "food",
          state: "watch",
          topFacilityId: "grain-depot",
          topFacilityKind: "warehouse",
          topFacilityLabel: "Grain Depot (warehouse)",
          topResourceKinds: "food"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-facility-bottleneck-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.facility_bottleneck.state",
        metricValue: 1,
        dimensions: {
          shortageResources: "food",
          state: "watch",
          topFacilityId: "grain-depot",
          topFacilityKind: "warehouse",
          topFacilityLabel: "Grain Depot (warehouse)",
          topResourceKinds: "food"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-facility-bottleneck-top-loss",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.facility_bottleneck.top_load_loss",
        metricValue: 0.12,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-facility-bottleneck-top-score",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.facility_bottleneck.top_score",
        metricValue: 0.34,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-facility-bottleneck-total-loss",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.facility_bottleneck.total_load_loss",
        metricValue: 0.12,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-affected",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.affected_targets",
        metricValue: 2,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-improved",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.improved_targets",
        metricValue: 1,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-runs",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.runs_with_outcome",
        metricValue: 1,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-need",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.service_need_delta",
        metricValue: -0.04,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.state",
        metricValue: 2,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-stress",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.stress_delta",
        metricValue: -0.03,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-care-effectiveness-worsened",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.care_effectiveness.worsened_targets",
        metricValue: 0,
        dimensions: { state: "mixed", targetObjectCount: 2 },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-capacity",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.capacity",
        metricValue: 2,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-demand",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.demand_count",
        metricValue: 3,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-evidence-events",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.evidence_event_count",
        metricValue: 3,
        dimensions: { state: "covered" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-evidence-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.evidence_state",
        metricValue: 2,
        dimensions: {
          demandCount: 3,
          evidenceEventCount: 3,
          missingEvidenceCount: 0,
          state: "covered"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-missing-evidence",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.missing_evidence_count",
        metricValue: 0,
        dimensions: { state: "covered" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-served",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.served_count",
        metricValue: 2,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.state",
        metricValue: 2,
        dimensions: { state: "queued" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-utilization",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.utilization",
        metricValue: 1.5,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-service-waiting",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.service_outcome.waiting_count",
        metricValue: 1,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-effects-active",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.effects.active",
        metricValue: 2,
        dimensions: {
          evidenceBackedEffectCount: 2,
          evidenceCoverageState: "covered",
          missingEvidenceEffectCount: 0
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-effects-evidence-backed",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.effects.evidence_backed_count",
        metricValue: 2,
        dimensions: { state: "covered" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-effects-missing-evidence",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.effects.missing_evidence_count",
        metricValue: 0,
        dimensions: { state: "covered" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-effects-evidence-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.effects.evidence_coverage_state",
        metricValue: 2,
        dimensions: { state: "covered" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-lifecycle-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.lifecycle.state",
        metricValue: 2,
        dimensions: {
          activeEffectCount: 2,
          averagePriorityScore: 0.865,
          maxRemainingTicks: 2,
          priorityScoredEffectCount: 2,
          state: "active"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-lifecycle-max-remaining",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.lifecycle.max_remaining_ticks",
        metricValue: 2,
        dimensions: { state: "active" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-lifecycle-priority-scored",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.lifecycle.priority_scored_count",
        metricValue: 2,
        dimensions: { state: "active" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-policy-lifecycle-average-priority",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.policy.lifecycle.average_priority_score",
        metricValue: 0.865,
        dimensions: { state: "active" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-policy-effects-active",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.policy_effects.active_count",
        metricValue: 3,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-policy-effects-income",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.policy_effects.household_income_count",
        metricValue: 1,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-policy-effects-relief",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.policy_effects.resident_relief_count",
        metricValue: 1,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-policy-effects-service",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.policy_effects.service_count",
        metricValue: 1,
        dimensions: {},
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-resident-policy-effects-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.policy_effects.state",
        metricValue: 2,
        dimensions: { state: "broad" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-household-pressure-state",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.household_pressure.state",
        metricValue: 1,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-household-pressure-critical",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.household_pressure.critical_count",
        metricValue: 0,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-household-pressure-households",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.household_pressure.household_count",
        metricValue: 2,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        metricId: "metric-household-pressure-watch",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        simTime: "2026-06-26T06:00:00.000Z",
        scopeType: "run",
        metricKey: "town.resident.household_pressure.watch_count",
        metricValue: 1,
        dimensions: { state: "watch" },
        createdAt: "2026-06-26T00:00:00.000Z"
      }]
    },
    events: {
      ok: true,
      kind: "simulation_events",
      generatedAt: "2026-06-26T00:00:00.000Z",
      runId: "run-town",
      events: [{
        eventId: "event-1",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 0,
        eventType: "town.water.watch",
        subjectObjectId: "district-north",
        subjectObjectTypeId: "town_district",
        payload: {
          impactSummary: "Boosted 1 service region; produced 8 units, unmet demand 0.",
          title: "Water buffer moved",
          severity: "watch",
          totalProduced: 8,
          totalUnmetDemand: 0
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-2",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 1,
        eventType: "town.policy.recommendation",
        subjectObjectId: "district-north",
        subjectObjectTypeId: "town_district",
        payload: {
          actionTypeId: "town.policy.adjust_services",
          confidence: 0.72,
          estimatedCost: 9.6,
          expectedUnmetDemandAfter: 0,
          expectedUnmetDemandReduction: 6,
          parameters: {
            outputMultiplier: 1.5
          },
          priorityScore: 0.77,
          rationale: "Increase utility service output.",
          strategy: "aggressive",
          targetObjectIds: ["utility"],
          title: "Recommended service boost"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-3",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 2,
        eventType: "town.policy.recommendation",
        subjectObjectId: "household-ada",
        subjectObjectTypeId: "town_resident_household",
        payload: {
          actionTypeId: "town.policy.household_income_support",
          confidence: 0.81,
          estimatedCost: 5.02,
          expectedUnmetDemandAfter: 0,
          expectedUnmetDemandReduction: 0.82,
          parameters: {
            householdIds: ["household-ada"],
            supportMultiplier: 1.255
          },
          rationale: "Stabilize household income for Household A.",
          strategy: "conservative",
          targetObjectIds: ["household-ada"],
          title: "Household income support"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-4",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 3,
        eventType: "town.policy.recommendation",
        subjectObjectId: "resident-ada",
        subjectObjectTypeId: "town_resident",
        payload: {
          actionTypeId: "town.policy.resident_relief",
          confidence: 0.7,
          estimatedCost: 2,
          expectedUnmetDemandAfter: 1,
          expectedUnmetDemandReduction: 1.3,
          parameters: {
            focus: "stressed_residents",
            householdIds: ["household-ada"],
            regionIds: ["market-core"],
            reliefMultiplier: 1.22,
            residentCohortIds: ["cohort-workers"],
            residentIds: ["resident-ada"],
            serviceNeedThreshold: 0.55
          },
          rationale: "1 stress watch / 0 need watch residents / 1 household watch / 1 behavior-priority residents; target direct relief before automation resumes.",
          strategy: "conservative",
          targetObjectIds: ["resident-ada", "household-ada", "cohort-workers", "market-core"],
          title: "Resident relief"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-5",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 4,
        eventType: "town.policy.recommendation",
        subjectObjectId: "grain-depot",
        subjectObjectTypeId: "town_facility",
        payload: {
          actionTypeId: "town.policy.adjust_inventory",
          confidence: 0.69,
          estimatedCost: 4.8,
          expectedUnmetDemandAfter: 0,
          expectedUnmetDemandReduction: 4,
          parameters: {
            amount: 4,
            facilityIds: ["grain-depot"],
            focus: "facility_bottleneck",
            regionIds: ["market-core"],
            resourceId: "food"
          },
          rationale: "Grain Depot constrained by food; buffer food before facility load degrades residents.",
          strategy: "buffer",
          targetObjectIds: ["grain-depot", "market-core"],
          title: "Buffer food for Grain Depot"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-cancel-household-income",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 5,
        eventType: "town.policy.effect_cancelled",
        subjectObjectId: "policy-effect:intent-household-income",
        subjectObjectTypeId: "town_policy_effect",
        payload: {
          actionTypeId: "town.policy.household_income_support",
          remainingTicks: 0,
          severity: "watch",
          status: "cancelled",
          title: "Cancelled town.policy.household_income_support policy effect"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-6",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 6,
        eventType: "town.policy.effect_expired",
        subjectObjectId: "policy-effect:intent-old",
        subjectObjectTypeId: "town_policy_effect",
        payload: {
          actionTypeId: "town.policy.adjust_services",
          remainingTicks: 0,
          severity: "info",
          status: "expired",
          title: "Expired town.policy.adjust_services policy effect"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-7",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 7,
        eventType: "town.policy.recommendation",
        subjectObjectId: "town-clinic",
        subjectObjectTypeId: "town_facility",
        payload: {
          actionTypeId: "town.policy.adjust_services",
          confidence: 0.72,
          estimatedCost: 3.2,
          expectedUnmetDemandAfter: 0,
          expectedUnmetDemandReduction: 1,
          parameters: {
            facilityIds: ["town-clinic"],
            focus: "service_capacity_queue",
            outputMultiplier: 1.35,
            serviceCapacity: 2,
            serviceDemandCount: 3,
            serviceQueueState: "watch",
            serviceWaitingCount: 1
          },
          rationale: "Town Clinic has 1 residents waiting against capacity 2.",
          strategy: "conservative",
          targetObjectIds: ["town-clinic"],
          title: "Expand service capacity"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-8",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 7,
        eventType: "town.resident.service_outcome",
        subjectObjectId: "resident-wait",
        subjectObjectTypeId: "town_resident",
        payload: {
          facilityId: "town-clinic",
          impactSummary: "Waiting Resident waiting at town-clinic",
          residentId: "resident-wait",
          residentLabel: "Waiting Resident",
          serviceNeed: 0.86,
          severity: "watch",
          stress: 0.84,
          title: "Resident service: waiting",
          type: "waiting",
          waitPressure: 1
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }, {
        eventId: "event-9",
        runId: "run-town",
        tickId: "tick-7",
        tickIndex: 7,
        eventIndex: 8,
        eventType: "town.resident.selection.focus",
        subjectObjectId: "resident-risk",
        subjectObjectTypeId: "town_resident",
        payload: {
          attentionState: "risk",
          impactSummary: "Risk Resident selected for dossier review (identity_risk).",
          manualActionId: "resident_dossier_review",
          pressureScore: 0.82,
          reason: "identity_risk",
          residentId: "resident-risk",
          residentLabel: "Risk Resident",
          severity: "risk",
          title: "Resident focus: Risk Resident"
        },
        createdAt: "2026-06-26T00:00:00.000Z"
      }]
    }
  };
}
