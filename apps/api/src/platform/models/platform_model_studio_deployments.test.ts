import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelStudioModelRecord } from "#shared";
import {
  directDeploymentFunctionDefinition,
  publishDirectDeploymentFunction,
  runDirectDeploymentFunction,
  startDirectModelDeployment
} from "./platform_model_studio_deployments.js";
import { createPlatformModelStudioService } from "./platform_model_studio.js";
import { createInMemoryModelStudioStore } from "./platform_model_studio_store.js";

describe("Model Studio direct deployment Functions", () => {
  it("publishes one main-branch wrapper with the exact model API and executes through live inference", async () => {
    const model = publishedModel();
    const version = model.versions[0]!;
    const deployment = startDirectModelDeployment(model, version, "publisher", "2026-07-28T00:00:00.000Z");
    const published = publishDirectDeploymentFunction(
      model,
      deployment,
      { functionName: "Predict yield", apiName: "predictYield" },
      "publisher",
      "2026-07-28T00:01:00.000Z"
    );
    const definition = directDeploymentFunctionDefinition(model, published);

    assert.ok(definition);
    assert.equal(definition.apiName, "predictYield");
    assert.equal(definition.inputs[0]?.id, "input_df");
    assert.deepEqual(definition.inputs[0]?.structFields?.map((field) => field.id), ["rainfall", "temperature"]);
    assert.equal(definition.outputs[0]?.id, "output_df");
    assert.deepEqual(definition.outputs[0]?.structFields?.map((field) => field.id), ["rainfall", "temperature", "prediction"]);
    assert.ok(definition.tags.includes("model-deployment-function"));

    const run = await runDirectDeploymentFunction(
      published,
      definition,
      {
        functionId: definition.id,
        version: definition.version,
        actor: "analyst",
        input: { input_df: [{ rainfall: 10, temperature: 25 }] }
      },
      "http://model-runtime:8091",
      {
        getRuntime: async () => ({
          executionMode: "training_worker",
          trainingExecutionSupported: true,
          frameworks: ["sklearn"]
        }),
        submitTrainingJob: async () => ({ runtimeJobId: "unused" }),
        getTrainingJob: async () => ({ runtimeJobId: "unused", status: "unknown" }),
        infer: async (endpoint, payload) => {
          assert.equal(endpoint, "http://model-runtime:8091");
          assert.equal(payload.artifactDigest, "a".repeat(64));
          assert.deepEqual(payload.records, [{ rainfall: 10, temperature: 25 }]);
          return [{ rainfall: 10, temperature: 25, prediction: 4.2 }];
        }
      }
    );

    assert.equal(run.status, "completed");
    assert.deepEqual(run.outputs.output_df, [{ rainfall: 10, temperature: 25, prediction: 4.2 }]);
    assert.equal(run.trace[0]?.kind, "model");
  });

  it("keeps a stable deployment and bumps the published wrapper patch when the model version upgrades", () => {
    const model = publishedModel();
    const first = publishDirectDeploymentFunction(
      model,
      startDirectModelDeployment(model, model.versions[0]!, "publisher", "2026-07-28T00:00:00.000Z"),
      { apiName: "predictYield" },
      "publisher",
      "2026-07-28T00:01:00.000Z"
    );
    const upgradedModel = { ...model, deployments: [first] };
    const upgradedVersion = { ...model.versions[0]!, versionId: "v2", artifactDigest: "b".repeat(64) };
    const upgraded = startDirectModelDeployment(
      upgradedModel,
      upgradedVersion,
      "publisher",
      "2026-07-28T00:02:00.000Z"
    );

    assert.equal(upgraded.deploymentId, first.deploymentId);
    assert.equal(upgraded.function?.functionId, first.function?.functionId);
    assert.equal(upgraded.function?.version, "1.0.1");
    assert.equal(upgraded.modelVersionId, "v2");
  });

  it("restores the published wrapper from the Model Studio store after service recreation", async () => {
    const store = createInMemoryModelStudioStore({ models: [publishedModel()] });
    const filters = {
      projectId: "project-one",
      resourceId: "crop-yield",
      resourceType: "model",
      organizationId: "platform",
      spaceId: "platform-default",
      actor: "publisher"
    };
    const firstService = createPlatformModelStudioService({
      store,
      runtimeEnv: {
        MODEL_RUNTIME_URL: "http://model-runtime:8091",
        MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
      }
    });
    const started = await firstService.startDirectDeployment?.("crop-yield", "v1", {}, filters);
    assert.ok(started);
    await firstService.publishDeploymentFunction?.(
      "crop-yield",
      started.deployment.deploymentId,
      { apiName: "predictYield" },
      filters
    );

    const recreatedService = createPlatformModelStudioService({ store });
    const functions = await recreatedService.publishedFunctions?.(filters);
    assert.equal(functions?.length, 1);
    assert.equal(functions?.[0]?.apiName, "predictYield");
    assert.equal(functions?.[0]?.source?.resourceId, started.deployment.deploymentId);
  });
});

function publishedModel(): ModelStudioModelRecord {
  return {
    modelId: "crop-yield",
    name: "Crop yield",
    status: "published",
    taskType: "regression",
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z",
    createdBy: "trainer",
    projectBinding: {
      projectId: "project-one",
      resourceId: "crop-yield",
      resourceType: "model",
      resourceName: "Crop yield"
    },
    latestVersionId: "v1",
    consumers: [],
    versions: [{
      versionId: "v1",
      modelId: "crop-yield",
      status: "published",
      framework: "sklearn",
      createdAt: "2026-07-28T00:00:00.000Z",
      createdBy: "trainer",
      artifactUri: "model-artifacts://train-crop-yield",
      artifactDigest: "a".repeat(64),
      contractDigest: "c".repeat(64),
      adapter: { kind: "sklearn", entrypoint: "model/model.pkl" },
      inputSchema: [
        { id: "rainfall", label: "Rainfall", type: "double", required: true },
        { id: "temperature", label: "Temperature", type: "double", required: true }
      ],
      outputSchema: [
        { id: "rainfall", label: "Rainfall", type: "double", required: true },
        { id: "temperature", label: "Temperature", type: "double", required: true },
        { id: "prediction", label: "Prediction", type: "double", required: true }
      ],
      metrics: []
    }]
  };
}
