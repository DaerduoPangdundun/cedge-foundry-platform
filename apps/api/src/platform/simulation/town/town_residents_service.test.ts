import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationTickRunnerOutput } from "../simulation_adapters.js";
import { createPlatformSimulationService } from "../platform_simulation.js";
import { loadTownResidents } from "./town_residents_service.js";

const SCOPE = {
  projectId: "project-town",
  resourceId: "resource-town",
  resourceType: "simulation-sandbox"
} as const;

describe("town residents service", () => {
  it("loads backend resident tracking records from current simulation state", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: {
          mode: "inline",
          async advance(): Promise<SimulationTickRunnerOutput> {
            return {
              diagnostics: [],
              events: [],
              metrics: [],
              statePatches: [{
                objectId: "resident-stable",
                objectTypeId: "town_resident",
                state: {
                  cohortId: "cohort-workers",
                  householdId: "household-stable",
                  identityReadiness: "linked",
                  ontologyTypeId: "ontology:town.worker",
                  serviceNeed: 0.25,
                  stress: 0.31,
                  traits: {
                    behaviorSeed: 11,
                    tags: ["worker"]
                  }
                }
              }, {
                objectId: "resident-watch",
                objectTypeId: "town_resident",
                state: {
                  behaviorIntent: "seek_care",
                  identityReadiness: "partial",
                  serviceNeed: 0.74,
                  stress: 0.67
                }
              }, {
                objectId: "resident-risk",
                objectTypeId: "town_resident",
                state: {
                  identityReadiness: "unlinked",
                  serviceNeed: 0.84,
                  stress: 0.82,
                  unreviewedIdentityRisk: 1
                }
              }]
            };
          }
        }
      }
    });

    await simulation.createScenario({
      name: "Town residents service test",
      profile: "city",
      scenarioId: "scenario-town-residents"
    }, SCOPE);
    await simulation.createRun("scenario-town-residents", {
      clockMode: "manual",
      runId: "run-town-residents"
    }, SCOPE);
    await simulation.advanceRunTick("run-town-residents", {}, SCOPE);
    const run = await simulation.getRun("run-town-residents", SCOPE);
    assert.ok(run);

    const response = await loadTownResidents(simulation, run, SCOPE);

    assert.equal(response.kind, "simulation_town_residents");
    assert.equal(response.summary.runId, "run-town-residents");
    assert.equal(response.summary.currentTick, 1);
    assert.equal(response.summary.residentCount, 3);
    assert.equal(response.summary.linkedOntologyCount, 1);
    assert.equal(response.summary.householdLinkedCount, 1);
    assert.equal(response.summary.traitReadyCount, 1);
    assert.equal(response.summary.watchCount, 1);
    assert.equal(response.summary.riskCount, 1);
    assert.equal(response.residents[0]?.residentId, "resident-risk");
    assert.equal(response.residents[0]?.status, "risk");
    assert.equal(response.residents[1]?.residentId, "resident-watch");
    assert.equal(response.residents[1]?.status, "watch");
    assert.equal(response.residents[2]?.residentId, "resident-stable");
    assert.equal(response.residents[2]?.traits?.behaviorSeed, 11);
  });
});
