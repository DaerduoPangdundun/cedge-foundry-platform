import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import { createTownResourceNetworkTickRunner } from "../platform/simulation/rule-runners/town_resource_network_tick_runner.js";
import type {
  SimulationWorkerJobEnqueueRouteService,
  SimulationWorkerJobQueryRouteService
} from "./simulation.js";
import {
  authService,
  type JsonObject,
  projectService,
  withSimulationApi
} from "./simulation_worker_closed_loop_test_helpers.js";

describe("simulation town loop routes", () => {
  it("bootstraps a town run through the simulation ledger", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });
    const backgroundAdvanceCalls: JsonObject[] = [];
    const workerJobEnqueues: SimulationWorkerJobEnqueueRouteService = {
      async enqueueNextTickJob(input) {
        backgroundAdvanceCalls.push({
          actor: input.actor,
          runId: input.runId,
          projectId: input.scope.projectId,
          tickIndex: input.body.tickIndex
        });
        return {
          created: true,
          kind: "simulation_worker_job_enqueue",
          job: {
            attempt: 0,
            createdAt: "2026-06-29T00:00:00.000Z",
            jobId: "town-background-job",
            maxAttempts: 3,
            runId: input.runId,
            scenarioId: "town-scenario",
            status: "queued",
            tickIndex: input.body.tickIndex ?? 5,
            updatedAt: "2026-06-29T00:00:00.000Z"
          }
        };
      }
    };
    const workerJobQueries: SimulationWorkerJobQueryRouteService = {
      async getJob() {
        return {
          job: null,
          kind: "simulation_worker_job"
        };
      },
      async listRunJobs(input) {
        return {
          jobs: backgroundAdvanceCalls.map((call, index) => ({
            attempt: 0,
            createdAt: "2026-06-29T00:00:00.000Z",
            jobId: `town-background-job-${index + 1}`,
            maxAttempts: 3,
            runId: String(call.runId),
            scenarioId: "town-scenario",
            status: "queued" as const,
            tickIndex: Number(call.tickIndex ?? input.tickIndex ?? 0),
            updatedAt: "2026-06-29T00:00:00.000Z"
          })).filter((job) => input.tickIndex === undefined || job.tickIndex === input.tickIndex),
          kind: "simulation_worker_jobs",
          limit: input.limit ?? 10,
          runId: input.runId
        };
      }
    };

    await withSimulationApi(async ({ request }) => {
      const bootstrap = await request("/api/simulations/town-bootstrap?projectId=project-one", {
        method: "POST",
        body: {}
      });

      assert.equal(bootstrap.status, 200);
      assert.equal(bootstrap.body.kind, "simulation_town_bootstrap");
      const scenario = ((bootstrap.body.scenario as JsonObject).scenario as JsonObject);
      assert.equal((scenario.parameters as JsonObject).label, "小镇推演沙盘");
      assert.deepEqual((scenario.allowedActionTypeIds as unknown[]).includes("town.policy.resident_relief"), true);
      assert.deepEqual((scenario.allowedActionTypeIds as unknown[]).includes("town.policy.cancel_effects"), true);
      assert.deepEqual((scenario.allowedActionTypeIds as unknown[]).includes("town.policy.household_income_support"), true);
      const run = ((bootstrap.body.run as JsonObject).run as JsonObject);
      assert.equal(run.projectId, "project-one");
      assert.equal(run.currentTick, 1);
      assert.equal((run.parameters as JsonObject).label, "小镇推演沙盘");
      assert.equal(((run.parameters as JsonObject).townResourceNetworkScenario as JsonObject).kind, "resource_network_regional_scenario");
      assert.equal((((run.parameters as JsonObject).townResidentBehavior as JsonObject).residents as unknown[]).length, 4);

      assert.equal(((bootstrap.body.townSnapshot as JsonObject).kind), "simulation_town_snapshot");
      assert.equal((((bootstrap.body.townSnapshot as JsonObject).summary as JsonObject).runId), run.runId);
      assert.equal((((bootstrap.body.townSnapshot as JsonObject).summary as JsonObject).currentTick), 1);
      assert.equal((((bootstrap.body.townStatus as JsonObject).summary as JsonObject).runId), run.runId);
      assert.equal((((bootstrap.body.townResidents as JsonObject).summary as JsonObject).runId), run.runId);
      assert.equal(((bootstrap.body.townWorld as JsonObject).kind), "simulation_town_world");
      assert.equal((((bootstrap.body.townWorld as JsonObject).summary as JsonObject).runId), run.runId);
      assert.equal((((bootstrap.body.townWorld as JsonObject).summary as JsonObject).currentTick), 1);

      const state = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectTypeId=town_district`);
      assert.equal(state.status, 200);
      const stateRows = state.body.items as JsonObject[];
      assert.equal(stateRows.length, 6);
      assert.equal(stateRows[0]?.objectTypeId, "town_district");
      assert.equal((stateRows.find((row) => row.objectId === "north-homes")?.state as JsonObject).name, "North Homes");

      const residentState = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectTypeId=town_resident`);
      assert.equal(residentState.status, 200);
      const residentRows = residentState.body.items as JsonObject[];
      assert.equal(residentRows.length, 4);
      const linState = residentRows.find((row) => row.objectId === "resident-lin")?.state as JsonObject;
      const chenState = residentRows.find((row) => row.objectId === "resident-chen")?.state as JsonObject;
      assert.equal(linState.behaviorIntent, "seek_care");
      assert.equal(linState.cohortId, "cohort-elders");
      assert.equal(linState.kind, "elder");
      assert.equal(linState.homeRegionId, "south-homes");
      assert.equal(chenState.behaviorIntent, "review_identity");

      const cohorts = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectTypeId=town_resident_cohort`);
      assert.equal(cohorts.status, 200);
      assert.equal((cohorts.body.items as JsonObject[]).length, 4);
      assert.equal(((cohorts.body.items as JsonObject[]).find((row) => row.objectId === "cohort-merchants")?.state as JsonObject).kind, "merchant");

      const households = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectTypeId=town_resident_household`);
      assert.equal(households.status, 200);
      assert.equal((households.body.items as JsonObject[]).length, 4);
      assert.deepEqual(((households.body.items as JsonObject[]).find((row) => row.objectId === "household-south-lin")?.state as JsonObject).residentIds, ["resident-lin"]);

      const metrics = await request(`/api/simulation-runs/${run.runId}/metrics?projectId=project-one&metricKey=town.resource.water`);
      assert.equal(metrics.status, 200);
      const metricRows = metrics.body.items as JsonObject[];
      assert.equal(metricRows[0]?.metricValue, 204);

      const residentMetrics = await request(`/api/simulation-runs/${run.runId}/metrics?projectId=project-one&metricKey=town.resident.behavior.high_priority_total`);
      assert.equal(residentMetrics.status, 200);
      assert.equal((residentMetrics.body.items as JsonObject[])[0]?.metricValue, 2);

      const events = await request(`/api/simulation-runs/${run.runId}/events?projectId=project-one&eventType=town.bootstrap.ready`);
      assert.equal(events.status, 200);
      assert.equal((events.body.items as JsonObject[])[0]?.eventType, "town.bootstrap.ready");
      assert.equal(((events.body.items as JsonObject[])[0]?.payload as JsonObject).title, "小镇运行态已生成");

      const residentEvents = await request(`/api/simulation-runs/${run.runId}/events?projectId=project-one&eventType=town.resident.behavior.intent`);
      assert.equal(residentEvents.status, 200);
      assert.equal((residentEvents.body.items as JsonObject[]).length, 4);

      const townStatus = await request(`/api/simulation-runs/${run.runId}/town-status?projectId=project-one&stateLimit=80&metricLimit=80&eventLimit=40`);
      assert.equal(townStatus.status, 200);
      assert.equal(townStatus.body.kind, "simulation_town_status");
      assert.equal(((townStatus.body.run as JsonObject).run as JsonObject).runId, run.runId);
      assert.equal((townStatus.body.state as JsonObject).kind, "simulation_state");
      assert.equal((townStatus.body.metrics as JsonObject).kind, "simulation_metrics");
      assert.equal((townStatus.body.events as JsonObject).kind, "simulation_events");
      const townStatusSummary = townStatus.body.summary as JsonObject;
      assert.equal(townStatusSummary.runId, run.runId);
      assert.equal(townStatusSummary.currentTick, 1);
      assert.equal(townStatusSummary.districtCount, 6);
      assert.equal(townStatusSummary.residentCount, 4);
      assert.equal(townStatusSummary.stateCount, ((townStatus.body.state as JsonObject).items as unknown[]).length);
      const townResourceMetrics = townStatusSummary.resourceMetrics as JsonObject[];
      assert.equal(townResourceMetrics.some((metric) => metric.resourceKind === "water" && typeof metric.metricValue === "number"), true);
      assert.equal(typeof (townStatusSummary.residentRisk as JsonObject).averageStress, "number");

      const townResidents = await request(`/api/simulation-runs/${run.runId}/town-residents?projectId=project-one&limit=20`);
      assert.equal(townResidents.status, 200);
      assert.equal(townResidents.body.kind, "simulation_town_residents");
      const townResidentSummary = townResidents.body.summary as JsonObject;
      assert.equal(townResidentSummary.runId, run.runId);
      assert.equal(townResidentSummary.currentTick, 1);
      assert.equal(townResidentSummary.residentCount, 4);
      assert.equal(typeof townResidentSummary.linkedOntologyCount, "number");
      const trackedResidents = townResidents.body.residents as JsonObject[];
      const trackedLin = trackedResidents.find((resident) => resident.residentId === "resident-lin");
      assert.ok(trackedLin);
      assert.equal(["stable", "watch", "risk"].includes(String(trackedLin.status)), true);

      const townSnapshot = await request(`/api/simulation-runs/${run.runId}/town-snapshot?projectId=project-one&stateLimit=80&metricLimit=80&eventLimit=40&residentLimit=20`);
      assert.equal(townSnapshot.status, 200);
      assert.equal(townSnapshot.body.kind, "simulation_town_snapshot");
      assert.equal(((townSnapshot.body.run as JsonObject).run as JsonObject).runId, run.runId);
      const townSnapshotSummary = townSnapshot.body.summary as JsonObject;
      assert.equal(townSnapshotSummary.runId, run.runId);
      assert.equal(townSnapshotSummary.currentTick, 1);
      assert.equal(townSnapshotSummary.residentCount, 4);
      assert.equal(townSnapshotSummary.stateCount, townStatusSummary.stateCount);
      assert.equal(typeof townSnapshotSummary.ontologyCoverage, "number");
      assert.equal(((townSnapshotSummary.workerQueue as JsonObject).mode), "idle");
      assert.equal(((townSnapshot.body.townWorld as JsonObject).kind), "simulation_town_world");
      assert.equal((((townSnapshot.body.townWorld as JsonObject).summary as JsonObject).currentTick), 1);
      assert.equal((((townSnapshot.body.townWorld as JsonObject).summary as JsonObject).districtCount), 6);
      const townSnapshotReadiness = townSnapshot.body.readiness as JsonObject;
      assert.equal(townSnapshotReadiness.status, "watch");
      assert.equal((townSnapshotReadiness.issues as JsonObject[]).some((issue) => String(issue.code).startsWith("town_snapshot.")), true);
      assert.equal((townSnapshotReadiness.nextActions as string[]).length > 0, true);
      assert.equal((((townSnapshot.body.townStatus as JsonObject).summary as JsonObject).runId), run.runId);
      assert.equal((((townSnapshot.body.townResidents as JsonObject).summary as JsonObject).residentCount), 4);
      assert.equal((((townSnapshot.body.townStatus as JsonObject).state as JsonObject).items as JsonObject[]).some((row) => row.objectId === "resident-lin"), true);

      const townWorld = await request(`/api/simulation-runs/${run.runId}/town-world?projectId=project-one`);
      assert.equal(townWorld.status, 200);
      assert.equal(townWorld.body.kind, "simulation_town_world");
      assert.equal(((townWorld.body.summary as JsonObject).currentTick), 1);
      assert.equal(((townWorld.body.summary as JsonObject).residentCount), 4);
      assert.equal(((townWorld.body.summary as JsonObject).districtCount), 6);
      assert.equal(((townWorld.body.summary as JsonObject).facilityCount), 5);
      assert.equal(((townWorld.body.readiness as JsonObject).status), "watch");
      assert.equal((townWorld.body.residents as JsonObject[]).some((resident) => resident.residentId === "resident-lin"), true);
      assert.equal((townWorld.body.districts as JsonObject[]).some((district) => district.districtId === "north-homes" && district.label === "North Homes"), true);
      assert.equal((townWorld.body.facilities as JsonObject[]).some((facility) => facility.facilityId === "clinic"), true);
      assert.equal((townWorld.body.resources as JsonObject[]).some((resource) => resource.resourceKind === "water"), true);

      const residentDetail = await request(`/api/simulation-runs/${run.runId}/town-residents/resident-lin?projectId=project-one`);
      assert.equal(residentDetail.status, 200);
      assert.equal(residentDetail.body.kind, "simulation_town_resident_detail");
      assert.equal(((residentDetail.body.resident as JsonObject).residentId), "resident-lin");
      assert.equal(((residentDetail.body.summary as JsonObject).status), "risk");
      assert.equal(((residentDetail.body.household as JsonObject).objectId), "household-south-lin");
      assert.equal(((residentDetail.body.cohort as JsonObject).objectId), "cohort-elders");
      assert.equal(((residentDetail.body.currentDistrict as JsonObject).objectId), "south-homes");
      assert.equal((residentDetail.body.recentEvents as JsonObject[]).some((event) => event.eventType === "town.resident.behavior.intent"), true);

      const missingResidentDetail = await request(`/api/simulation-runs/${run.runId}/town-residents/missing-resident?projectId=project-one`);
      assert.equal(missingResidentDetail.status, 404);
      assert.equal(missingResidentDetail.body.error, "simulation town resident not found");

      const preview = await request(`/api/simulation-runs/${run.runId}/ticks/preview?projectId=project-one`, {
        method: "POST",
        body: {}
      });
      assert.equal(preview.status, 200);
      assert.equal(preview.body.kind, "simulation_tick_preview");
      assert.equal(preview.body.committed, false);
      assert.equal(((preview.body.run as JsonObject).currentTick), 2);

      const runAfterPreview = await request(`/api/simulation-runs/${run.runId}?projectId=project-one`);
      assert.equal(runAfterPreview.status, 200);
      assert.equal(((runAfterPreview.body.run as JsonObject).currentTick), 1);

      const nextTick = await request(`/api/simulation-runs/${run.runId}/ticks?projectId=project-one`, {
        method: "POST",
        body: {
          intents: [{
            actionTypeId: "town.policy.resident_relief",
            parameters: {
              reliefMultiplier: 1.2
            },
            targetObjectIds: ["resident-lin"]
          }]
        }
      });
      assert.equal(nextTick.status, 200);
      assert.equal(((nextTick.body.run as JsonObject).currentTick), 2);
      const relievedResident = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=resident-lin`);
      assert.equal(relievedResident.status, 200);
      const relievedLinState = ((relievedResident.body.items as JsonObject[])[0]?.state as JsonObject);
      assert.equal(relievedLinState.behaviorCoverage, "covered");
      assert.equal(relievedLinState.serviceNeed, 0.616);
      assert.equal(relievedLinState.stress, 0.525);
      const advancedMetrics = await request(`/api/simulation-runs/${run.runId}/metrics?projectId=project-one&metricKey=town.resource.food`);
      assert.equal(advancedMetrics.status, 200);
      const advancedFood = (advancedMetrics.body.items as JsonObject[]).find((metric) => metric.tickIndex === 2);
      assert.equal(advancedFood?.metricValue, 32);

      const followupTick = await request(`/api/simulation-runs/${run.runId}/ticks?projectId=project-one`, {
        method: "POST",
        body: {
          intents: [{
            actionTypeId: "town.policy.resident_relief",
            parameters: {
              reliefMultiplier: 1.2
            },
            targetObjectIds: ["resident-lin"]
          }]
        }
      });
      assert.equal(followupTick.status, 200);
      assert.equal(((followupTick.body.run as JsonObject).currentTick), 3);
      const followupResident = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=resident-lin`);
      assert.equal(followupResident.status, 200);
      const followupLinState = ((followupResident.body.items as JsonObject[])[0]?.state as JsonObject);
      assert.equal(followupLinState.serviceNeed, 0.341);
      assert.equal(followupLinState.stress, 0.143);

      const followupHousehold = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=household-south-lin`);
      assert.equal(followupHousehold.status, 200);
      const followupHouseholdState = ((followupHousehold.body.items as JsonObject[])[0]?.state as JsonObject);
      assert.equal(followupHouseholdState.careNeed, 0.341);
      assert.equal(followupHouseholdState.stress, 0.143);

      const followupCohort = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=cohort-elders`);
      assert.equal(followupCohort.status, 200);
      const followupCohortState = ((followupCohort.body.items as JsonObject[])[0]?.state as JsonObject);
      assert.equal(followupCohortState.serviceNeed, 0.341);
      assert.equal(followupCohortState.stress, 0.143);

      const townAdvance = await request(`/api/simulation-runs/${run.runId}/town-advance?projectId=project-one`, {
        method: "POST",
        body: {}
      });
      assert.equal(townAdvance.status, 200);
      assert.equal(townAdvance.body.kind, "simulation_town_advance");
      const townAdvanceTick = townAdvance.body.tick as JsonObject;
      assert.equal((townAdvanceTick.run as JsonObject).currentTick, 4);
      assert.equal((((townAdvanceTick.tick as JsonObject).diagnostics as JsonObject[])[0]?.rulePackId), "town-resource-network-inline");
      assert.equal((townAdvanceTick.metrics as JsonObject[]).some((metric) => metric.metricKey === "town.resource.food" && metric.tickIndex === 4), true);
      assert.equal((townAdvanceTick.events as JsonObject[]).some((event) => event.eventType === "town.resident.behavior.intent"), true);
      assert.equal((townAdvanceTick.states as JsonObject[]).some((statePatch) => statePatch.objectId === "resident-lin"), true);
      assert.equal(((townAdvance.body.townSnapshot as JsonObject).kind), "simulation_town_snapshot");
      assert.equal((((townAdvance.body.townSnapshot as JsonObject).summary as JsonObject).currentTick), 4);
      assert.equal(((townAdvance.body.townSnapshot as JsonObject).readiness as JsonObject).status, "watch");
      assert.equal(((townAdvance.body.townStatus as JsonObject).summary as JsonObject).currentTick, 4);
      assert.equal(((townAdvance.body.townResidents as JsonObject).summary as JsonObject).currentTick, 4);
      assert.equal(((townAdvance.body.townWorld as JsonObject).kind), "simulation_town_world");
      assert.equal((((townAdvance.body.townWorld as JsonObject).summary as JsonObject).currentTick), 4);
      assert.equal((((townAdvance.body.townWorld as JsonObject).summary as JsonObject).districtCount), 6);
      assert.equal((((townAdvance.body.townStatus as JsonObject).state as JsonObject).items as JsonObject[]).some((row) => row.objectId === "resident-lin"), true);

      const runAfterTownAdvance = await request(`/api/simulation-runs/${run.runId}?projectId=project-one`);
      assert.equal(runAfterTownAdvance.status, 200);
      assert.equal(((runAfterTownAdvance.body.run as JsonObject).currentTick), 4);

      const townSnapshotAfterAdvance = await request(`/api/simulation-runs/${run.runId}/town-snapshot?projectId=project-one&stateLimit=80&metricLimit=80&eventLimit=40&residentLimit=20`);
      assert.equal(townSnapshotAfterAdvance.status, 200);
      assert.equal(townSnapshotAfterAdvance.body.kind, "simulation_town_snapshot");
      assert.equal(((townSnapshotAfterAdvance.body.summary as JsonObject).runId), run.runId);
      assert.equal(((townSnapshotAfterAdvance.body.summary as JsonObject).currentTick), 4);
      assert.equal(((townSnapshotAfterAdvance.body.summary as JsonObject).currentTick), (((townAdvance.body.townSnapshot as JsonObject).summary as JsonObject).currentTick));
      assert.equal((((townSnapshotAfterAdvance.body.townWorld as JsonObject).summary as JsonObject).runId), run.runId);
      assert.equal((((townSnapshotAfterAdvance.body.townWorld as JsonObject).summary as JsonObject).currentTick), 4);
      assert.equal((((townSnapshotAfterAdvance.body.townStatus as JsonObject).summary as JsonObject).currentTick), 4);
      assert.equal((((townSnapshotAfterAdvance.body.townResidents as JsonObject).summary as JsonObject).currentTick), 4);

      const townWorldAfterAdvance = await request(`/api/simulation-runs/${run.runId}/town-world?projectId=project-one`);
      assert.equal(townWorldAfterAdvance.status, 200);
      assert.equal(townWorldAfterAdvance.body.kind, "simulation_town_world");
      assert.equal(((townWorldAfterAdvance.body.summary as JsonObject).runId), run.runId);
      assert.equal(((townWorldAfterAdvance.body.summary as JsonObject).currentTick), 4);
      assert.deepEqual(
        (townWorldAfterAdvance.body.residents as JsonObject[]).map((resident) => resident.residentId).sort(),
        (((townSnapshotAfterAdvance.body.townWorld as JsonObject).residents as JsonObject[]).map((resident) => resident.residentId).sort())
      );

      const backgroundAdvance = await request(`/api/simulation-runs/${run.runId}/town-background-advance?projectId=project-one`, {
        method: "POST",
        body: {
          tickIndex: 5
        }
      });
      assert.equal(backgroundAdvance.status, 200);
      assert.equal(backgroundAdvance.body.kind, "simulation_town_background_advance");
      assert.equal(((backgroundAdvance.body.job as JsonObject).job as JsonObject).status, "queued");
      assert.equal(((backgroundAdvance.body.townSnapshot as JsonObject).kind), "simulation_town_snapshot");
      assert.equal((((backgroundAdvance.body.townSnapshot as JsonObject).summary as JsonObject).currentTick), 4);
      assert.equal((((backgroundAdvance.body.townSnapshot as JsonObject).summary as JsonObject).workerQueue as JsonObject).mode, "active");
      assert.equal(((backgroundAdvance.body.townWorld as JsonObject).kind), "simulation_town_world");
      assert.equal((((backgroundAdvance.body.townWorld as JsonObject).summary as JsonObject).currentTick), 4);
      assert.equal((((backgroundAdvance.body.townWorld as JsonObject).summary as JsonObject).facilityCount), 5);
      assert.equal(((backgroundAdvance.body.townStatus as JsonObject).summary as JsonObject).currentTick, 4);
      assert.equal(((backgroundAdvance.body.townResidents as JsonObject).summary as JsonObject).currentTick, 4);
      assert.equal((((backgroundAdvance.body.townStatus as JsonObject).summary as JsonObject).workerQueue as JsonObject).mode, "active");
      assert.equal((((backgroundAdvance.body.townStatus as JsonObject).summary as JsonObject).workerQueue as JsonObject).activeJobCount, 1);
      assert.deepEqual(backgroundAdvanceCalls, [{
        actor: "member_user",
        projectId: "project-one",
        runId: run.runId,
        tickIndex: 5
      }]);

      const householdBeforeIncomeSupport = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=household-south-lin`);
      assert.equal(householdBeforeIncomeSupport.status, 200);
      const householdBeforeIncomeSupportState = ((householdBeforeIncomeSupport.body.items as JsonObject[])[0]?.state as JsonObject);
      const incomeSupportTick = await request(`/api/simulation-runs/${run.runId}/ticks?projectId=project-one`, {
        method: "POST",
        body: {
          intents: [{
            actionTypeId: "town.policy.household_income_support",
            parameters: {
              supportMultiplier: 1.15
            },
            targetObjectIds: ["household-south-lin"]
          }]
        }
      });
      assert.equal(incomeSupportTick.status, 200);
      const householdAfterIncomeSupport = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=household-south-lin`);
      assert.equal(householdAfterIncomeSupport.status, 200);
      const householdAfterIncomeSupportState = ((householdAfterIncomeSupport.body.items as JsonObject[])[0]?.state as JsonObject);
      assert.equal((incomeSupportTick.body.events as JsonObject[]).some((event) => event.eventType === "town.policy.effect_active"), true);
      assert.equal(Number(householdAfterIncomeSupportState.budgetPressure) <= Number(householdBeforeIncomeSupportState.budgetPressure), true);
      assert.equal(Number(householdAfterIncomeSupportState.incomeStability) >= Number(householdBeforeIncomeSupportState.incomeStability), true);

      const policyEffects = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectTypeId=town_policy_effect`);
      assert.equal(policyEffects.status, 200);
      const activePolicyEffect = (policyEffects.body.items as JsonObject[]).find((item) => ((item.state as JsonObject).status) === "active");
      assert.ok(activePolicyEffect);
      const cancelTick = await request(`/api/simulation-runs/${run.runId}/ticks?projectId=project-one`, {
        method: "POST",
        body: {
          intents: [{
            actionTypeId: "town.policy.cancel_effects",
            targetObjectIds: [String(activePolicyEffect?.objectId)]
          }]
        }
      });
      assert.equal(cancelTick.status, 200);
      assert.equal((cancelTick.body.events as JsonObject[]).some((event) => event.eventType === "town.policy.effect_cancelled"), true);
      const cancelledPolicyEffect = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectId=${encodeURIComponent(String(activePolicyEffect?.objectId))}`);
      assert.equal(cancelledPolicyEffect.status, 200);
      assert.equal((((cancelledPolicyEffect.body.items as JsonObject[])[0]?.state as JsonObject).status), "cancelled");
    }, {
      simulation,
      auth: authService("member_user"),
      projects: projectService("member", "member_user"),
      workerJobEnqueues,
      workerJobQueries
    });
  });

});
