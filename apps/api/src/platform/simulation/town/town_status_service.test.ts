import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationTickRunnerOutput } from "../simulation_adapters.js";
import { createPlatformSimulationService } from "../platform_simulation.js";
import { loadTownStatus } from "./town_status_service.js";

const SCOPE = {
  projectId: "project-town",
  resourceId: "resource-town",
  resourceType: "simulation-sandbox"
} as const;

describe("town status service", () => {
  it("loads a backend town read model with supplemented resource metrics and worker queue summary", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: {
          mode: "inline",
          async advance(): Promise<SimulationTickRunnerOutput> {
            return {
              diagnostics: [],
              events: [{
                eventType: "town.policy.recommendation",
                payload: {
                  actionTypeId: "town.policy.adjust_services",
                  title: "service watch"
                },
                subjectObjectId: "clinic",
                subjectObjectTypeId: "town_facility"
              }],
              metrics: [
                {
                  dimensions: {
                    capacity: 260,
                    resourceKind: "water",
                    trendPerHour: -2.5
                  },
                  metricKey: "town.resource.water",
                  metricValue: 204,
                  scopeType: "run" as const,
                  unit: "m3/h"
                },
                {
                  dimensions: { source: "test" },
                  metricKey: "town.zzz.other",
                  metricValue: 1,
                  scopeType: "run" as const
                }
              ],
              statePatches: [
                {
                  objectId: "district-one",
                  objectTypeId: "town_district",
                  state: { name: "District one" }
                },
                {
                  objectId: "resident-one",
                  objectTypeId: "town_resident",
                  state: {
                    identityReadiness: "unlinked",
                    serviceNeed: 0.75,
                    stress: 0.7
                  }
                }
              ]
            };
          }
        }
      }
    });

    await simulation.createScenario({
      name: "Town service test",
      profile: "city",
      scenarioId: "scenario-town-status"
    }, SCOPE);
    await simulation.createRun("scenario-town-status", {
      clockMode: "manual",
      runId: "run-town-status"
    }, SCOPE);
    await simulation.advanceRunTick("run-town-status", {}, SCOPE);
    const run = await simulation.getRun("run-town-status", SCOPE);
    assert.ok(run);

    const status = await loadTownStatus(simulation, run, SCOPE, {
      eventLimit: 5,
      metricLimit: 1,
      recommendationLimit: 5,
      stateLimit: 10,
      workerJobQueries: {
        async listRunJobs(input) {
          assert.equal(input.runId, "run-town-status");
          assert.equal(input.tickIndex, 2);
          assert.deepEqual(input.status, ["queued", "leased", "retry_wait"]);
          return {
            jobs: [{
              jobId: "job-next",
              status: "queued",
              updatedAt: "2026-06-29T00:00:00.000Z"
            }]
          };
        }
      }
    });

    assert.equal(status.kind, "simulation_town_status");
    assert.equal(status.summary.currentTick, 1);
    assert.equal(status.summary.districtCount, 1);
    assert.equal(status.summary.residentCount, 1);
    assert.equal(status.summary.recommendationCount, 1);
    assert.equal(status.summary.residentRisk.identityUnlinkedCount, 1);
    assert.equal(status.summary.residentRisk.serviceNeedWatchCount, 1);
    assert.equal(status.summary.residentRisk.stressWatchCount, 1);
    assert.equal(status.summary.workerQueue.mode, "active");
    assert.equal(status.summary.workerQueue.activeJobCount, 1);
    assert.equal(status.summary.workerQueue.latestJobId, "job-next");
    assert.equal(status.summary.resourceMetrics.some((metric) =>
      metric.resourceKind === "water" &&
      metric.metricValue === 204 &&
      metric.capacity === 260 &&
      metric.trendPerHour === -2.5
    ), true);
  });
});
