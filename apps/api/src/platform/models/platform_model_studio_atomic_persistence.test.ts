import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  type ModelStudioDatasetReference
} from "#shared";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectAccessOptions } from "../projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../projects/project_context_filtering.js";
import { createPlatformProjectService } from "../projects/platform_projects.js";
import { createPlatformModelStudioService } from "./platform_model_studio.js";

test("Model Studio atomically creates a training job and its missing project resource", async () => {
  const storage = { namespace: "model-studio-atomic-create" };
  const basePersistence = createMemoryPlatformPersistence();
  const projects = createPlatformProjectService(process.cwd(), storage, basePersistence);
  const project = (await projects.createProject({ name: "Atomic Model Studio", actor: "model-editor" })).project;
  assert.ok(project);
  let attemptedKinds: string[] = [];
  const persistence: PlatformPersistenceService = {
    ...basePersistence,
    writeBatch: async (operations) => {
      attemptedKinds = operations.map((operation) => operation.kind);
      throw new Error("model studio atomic batch rejected");
    }
  };
  const resourceId = "model-training-atomic";
  const service = createPlatformModelStudioService({
    storage,
    persistence,
    projects,
    runtimeEnv: {} as NodeJS.ProcessEnv,
    clock: () => new Date("2026-06-03T00:00:00.000Z"),
    jobIdFactory: () => "train-atomic"
  });
  const scope: PlatformProjectContextFilters & PlatformProjectAccessOptions = {
    projectId: project.projectId,
    resourceId,
    resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
    actor: "model-editor"
  };

  await assert.rejects(() => service.createTrainingJob({
    name: "Atomic training",
    taskType: "classification",
    framework: "xgboost",
    targetColumn: "yield",
    actor: "model-editor",
    inputDataset: testDataset(project.projectId)
  }, scope), /model studio atomic batch rejected/);

  assert.equal(attemptedKinds.includes("model-studio.training-job.upsert"), true);
  assert.equal(attemptedKinds.includes("project-resource.upsert"), true);
  assert.equal(await basePersistence.modelStudio?.getTrainingJob(storage.namespace, "train-atomic"), null);
  await assert.rejects(
    () => projects.getResource!(project.projectId, resourceId, { actor: "model-editor" }),
    /resource not found/
  );
});

function testDataset(projectId: string): ModelStudioDatasetReference {
  return {
    datasetId: "crop-yield-training",
    sourceId: "crop-yield-training",
    projectId,
    resourceId: "crop-yield-training",
    resourceType: "upload-files",
    name: "Crop yield training",
    path: `/projects/${projectId}/model-studio/crop-yield-training`,
    schema: [
      { id: "farm_id", label: "Farm ID", type: "string", required: true },
      { id: "yield", label: "Yield", type: "double", required: true }
    ]
  };
}
