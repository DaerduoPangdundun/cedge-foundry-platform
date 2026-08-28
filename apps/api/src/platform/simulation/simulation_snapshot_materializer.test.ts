import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationScenario } from "#shared/simulation";
import { createPlatformSimulationService, SimulationServiceError } from "./platform_simulation.js";
import {
  createManualSimulationSnapshotMaterializer,
  materializeManualSimulationSnapshot
} from "./simulation_snapshot_materializer.js";

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";

describe("simulation snapshot materializer", () => {
  it("fills manual snapshot lineage without reading real object services", async () => {
    const materializer = createManualSimulationSnapshotMaterializer({
      materializerId: "test-manual-materializer",
      materializerVersion: "v1",
      now: () => T1
    });

    const snapshot = await materializer.materialize({
      scenario: scenarioFixture(),
      runId: "run-manual",
      snapshot: {
        snapshotId: "snapshot-manual",
        objectCount: 2,
        linkCount: 1,
        lineage: {
          sourceVersion: "external-v1"
        }
      },
      scope: {
        projectId: "project-one",
        resourceId: "simulation-sandbox-one"
      },
      actor: "user-one"
    });

    assert.equal(materializer.mode, "manual");
    assert.equal(snapshot.snapshotId, "snapshot-manual");
    assert.equal(snapshot.sourceSavedObjectSetId, "object-set-one");
    assert.equal(snapshot.ontologyVersion, "ontology-v1");
    assert.equal(snapshot.frozenAt, T1);
    assert.equal(snapshot.lineage?.source, "manual");
    assert.equal(snapshot.lineage?.sourceVersion, "external-v1");
    assert.equal(snapshot.lineage?.materializer, "test-manual-materializer");
    assert.equal(snapshot.lineage?.generatedBy, "user-one");
    assert.deepEqual(snapshot.lineage?.scope, {
      projectId: "project-one",
      resourceId: "simulation-sandbox-one"
    });
  });

  it("rejects manual snapshots without auditable summary counts", () => {
    assert.throws(
      () => materializeManualSimulationSnapshot({
        scenario: scenarioFixture(),
        runId: "run-missing",
        scope: {}
      }),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 400);
        assert.equal(error.message, "manual snapshot materializer requires a snapshot request");
        return true;
      }
    );

    assert.throws(
      () => materializeManualSimulationSnapshot({
        scenario: scenarioFixture(),
        runId: "run-bad-count",
        snapshot: {
          objectCount: -1,
          linkCount: 0
        },
        scope: {}
      }),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 400);
        assert.equal(error.message, "snapshot.objectCount must be a non-negative integer");
        return true;
      }
    );
  });

  it("stores manual snapshot references on runs and keeps returned snapshots defensive", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: createManualSimulationSnapshotMaterializer({
          now: () => T1
        })
      }
    });
    const scope = { projectId: "project-one" };

    await simulation.createScenario({
      scenarioId: "scenario-manual",
      name: "Manual snapshot",
      savedObjectSetId: "object-set-one",
      ontologyVersion: "ontology-v1"
    }, scope);
    const run = await simulation.createRun("scenario-manual", {
      runId: "run-manual",
      snapshot: {
        snapshotId: "snapshot-run",
        objectCount: 3,
        linkCount: 2
      },
      createdBy: "user-one"
    }, scope);

    assert.equal(simulation.capabilities().adapters.snapshotMaterializer, "manual");
    assert.equal(run.run.snapshot.snapshotId, "snapshot-run");
    assert.equal(run.run.snapshot.objectCount, 3);
    assert.equal(run.run.snapshot.lineage?.scenarioId, "scenario-manual");

    run.run.snapshot.lineage!.scenarioId = "mutated";
    const stored = await simulation.getRun("run-manual", scope);
    assert.equal(stored?.run.snapshot.lineage?.scenarioId, "scenario-manual");
  });

  it("does not create a run when snapshot materialization fails", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: {
          mode: "manual",
          async materialize() {
            throw new SimulationServiceError("snapshot source access forbidden", 403);
          }
        }
      }
    });
    const scope = { projectId: "project-one" };

    await simulation.createScenario({
      scenarioId: "scenario-forbidden",
      name: "Forbidden snapshot"
    }, scope);

    await assert.rejects(
      () => simulation.createRun("scenario-forbidden", {
        runId: "run-forbidden"
      }, scope),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 403);
        assert.equal(error.message, "snapshot source access forbidden");
        return true;
      }
    );
    assert.equal((await simulation.listRuns("scenario-forbidden", 20, scope)).runs.length, 0);
  });
});

function scenarioFixture(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    scenarioId: "scenario-one",
    name: "Scenario",
    profile: "custom",
    status: "draft",
    savedObjectSetId: "object-set-one",
    ontologyVersion: "ontology-v1",
    allowedActionTypeIds: [],
    parameters: {},
    isolation: {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "none"
    },
    projectId: "project-one",
    createdAt: T0,
    updatedAt: T0,
    ...patch
  };
}
