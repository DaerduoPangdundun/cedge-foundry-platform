import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  type ModelStudioDatasetReference,
  type ModelStudioModelRecord,
  type ModelStudioTrainingJobRecord
} from "#shared";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceStatus
} from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectContextFilters } from "../projects/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { createPlatformModelStudioService } from "./platform_model_studio.js";
import { modelStudioVersionContractDigest } from "./platform_model_studio_contract.js";
import { modelRuntimeDescriptor } from "./platform_model_studio_runtime.js";
import { seedModel, seedTrainingJob } from "./platform_model_studio_seed.js";
import type {
  ModelStudioRuntimeClient,
  ModelStudioRuntimeTrainingPayload,
  ModelStudioRuntimeTrainingStatus
} from "./platform_model_studio_runtime_submission.js";
import { createInMemoryModelStudioStore, createPersistentModelStudioStore } from "./platform_model_studio_store.js";

describe("platform model studio service", () => {
  it("rejects training contracts without an explicit target column", async () => {
    const service = createPlatformModelStudioService({
      store: createInMemoryModelStudioStore({ models: [], trainingJobs: [] }),
      runtimeEnv: {} as NodeJS.ProcessEnv
    });

    await assert.rejects(() => service.createTrainingJob({
      name: "Ambiguous training",
      actor: "model-editor",
      inputDataset: testDataset("project-one")
    }, {
      projectId: "project-one",
      resourceId: "ambiguous-training",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    }), /requires an explicit targetColumn/);
  });
  it("fails closed when Model Studio persistence pagination stalls", async () => {
    const persistence = fakeModelStudioPersistence();
    const modelStudio = persistence.modelStudio;
    assert.ok(modelStudio);
    const stalledCursor = { updatedAt: "2026-07-22T00:00:00.000Z", id: "stalled" };
    modelStudio.listModelsPage = async () => ({ models: [], nextCursor: stalledCursor });
    modelStudio.listTrainingJobsPage = async () => ({ trainingJobs: [], nextCursor: stalledCursor });
    const store = createPersistentModelStudioStore({
      persistence,
      models: [],
      trainingJobs: []
    });

    await assert.rejects(
      store.listModels(),
      /Model Studio model catalog pagination cursor did not advance/
    );
    await assert.rejects(
      store.listTrainingJobs(),
      /Model Studio training job catalog pagination cursor did not advance/
    );
  });

  it("persists created training jobs through the injected store and filters by project scope", async () => {
    const store = createInMemoryModelStudioStore({ models: [], trainingJobs: [] });
    const service = createPlatformModelStudioService({
      store,
      runtimeEnv: {} as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-deterministic"
    });
    const scope: PlatformProjectContextFilters & PlatformProjectAccessOptions = {
      projectId: "project-one",
      resourceId: "model-training-one",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    };

    const created = await service.createTrainingJob({
      name: "Scoped training",
      taskType: "regression",
      framework: "sklearn",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre"
    }, scope);

    assert.equal(created.job.jobId, "train-deterministic");
    assert.deepEqual(created.job.projectBinding, {
      projectId: "project-one",
      resourceId: "model-training-one",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: "Scoped training"
    });
    assert.deepEqual({
      sourceId: created.job.inputDataset.sourceId,
      projectId: created.job.inputDataset.projectId,
      resourceId: created.job.inputDataset.resourceId,
      resourceType: created.job.inputDataset.resourceType
    }, {
      sourceId: "crop-yield-training",
      projectId: "project-one",
      resourceId: "crop-yield-training",
      resourceType: "upload-files"
    });
    assert.equal(created.workspace.trainingJobs.length, 1);

    const sameProject = await service.workspace({ projectId: "project-one" });
    assert.equal(sameProject.trainingJobs.length, 1);
    const otherProject = await service.workspace({ projectId: "project-two" });
    assert.equal(otherProject.trainingJobs.length, 0);
  });

  it("persists created training jobs through configured persistence and runtime namespace", async () => {
    const persistence = fakeModelStudioPersistence();
    const storage = { namespace: "model-studio-persistence-test" };
    const scope: PlatformProjectContextFilters = {
      projectId: "project-one",
      resourceId: "model-training-persisted",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    };
    const created = await createPlatformModelStudioService({
      storage,
      persistence,
      runtimeEnv: {} as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-persisted"
    }).createTrainingJob({
      name: "Persisted training",
      taskType: "classification",
      framework: "xgboost",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre"
    }, scope);

    const restarted = createPlatformModelStudioService({ storage, persistence, runtimeEnv: {} as NodeJS.ProcessEnv });
    const workspace = await restarted.workspace(scope);
    const persisted = await persistence.modelStudio?.getTrainingJob(
      storage.namespace,
      "train-persisted",
      { organizationId: "platform", spaceId: "platform-default" }
    );

    assert.equal(created.job.jobId, "train-persisted");
    assert.equal(workspace.trainingJobs.length, 1);
    assert.equal(workspace.trainingJobs[0]?.jobId, "train-persisted");
    assert.deepEqual(persisted?.projectBinding, {
      projectId: "project-one",
      resourceId: "model-training-persisted",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: "Persisted training"
    });
  });

  it("keeps persistent Model Studio records isolated by tenant scope", async () => {
    const persistence = fakeModelStudioPersistence();
    const storage = { namespace: "model-studio-tenant-isolation-test" };
    const service = createPlatformModelStudioService({
      storage,
      persistence,
      runtimeEnv: {} as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-tenant-a"
    });
    const projectScope = {
      projectId: "project-one",
      resourceId: "model-training-tenant",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    };
    const tenantA = {
      ...projectScope,
      organizationId: "org-a",
      spaceId: "space-a"
    };
    const tenantB = {
      ...projectScope,
      organizationId: "org-b",
      spaceId: "space-b"
    };

    await service.createTrainingJob({
      name: "Tenant A training",
      taskType: "classification",
      framework: "sklearn",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre"
    }, tenantA);

    const sameTenant = await service.workspace(tenantA);
    const otherTenant = await service.workspace(tenantB);
    const persisted = await persistence.modelStudio?.getTrainingJob(
      storage.namespace,
      "train-tenant-a",
      { organizationId: "org-a", spaceId: "space-a" }
    );

    assert.equal(sameTenant.trainingJobs.length, 1);
    assert.equal(otherTenant.trainingJobs.length, 0);
    assert.equal(persisted?.jobId, "train-tenant-a");
  });

  it("lists persisted Model Studio records beyond the first persistence page", async () => {
    const persistence = fakeModelStudioPersistence();
    const storage = { namespace: "model-studio-paged-records-test" };
    const store = createPersistentModelStudioStore({
      storage,
      persistence,
      models: [],
      trainingJobs: [],
      maxTrainingJobs: 700
    });

    for (let index = 0; index < 620; index += 1) {
      const suffix = String(index).padStart(3, "0");
      await store.saveModel({
        ...seedModel(),
        modelId: `model-paged-${suffix}`,
        name: `Paged model ${suffix}`,
        updatedAt: "2026-06-03T00:00:00.000Z",
        projectBinding: {
          projectId: "project-one",
          resourceId: `model-paged-${suffix}`,
          resourceType: MODEL_RESOURCE_TYPE,
          resourceName: `Paged model ${suffix}`
        }
      }, { projectId: "project-one" });
      await store.saveTrainingJob({
        ...seedTrainingJob(),
        jobId: `train-paged-${suffix}`,
        name: `Paged training ${suffix}`,
        updatedAt: "2026-06-03T00:00:00.000Z",
        projectBinding: {
          projectId: "project-one",
          resourceId: `train-paged-${suffix}`,
          resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
          resourceName: `Paged training ${suffix}`
        }
      }, { projectId: "project-one" });
    }

    const models = await store.listModels({ projectId: "project-one" });
    const trainingJobs = await store.listTrainingJobs({ projectId: "project-one" });

    assert.equal(models.length, 620);
    assert.equal(models.some((model) => model.modelId === "model-paged-000"), true);
    assert.equal(models.some((model) => model.modelId === "model-paged-619"), true);
    assert.equal(trainingJobs.length, 620);
    assert.equal(trainingJobs.some((job) => job.jobId === "train-paged-000"), true);
    assert.equal(trainingJobs.some((job) => job.jobId === "train-paged-619"), true);

    const modelStudioPersistence = persistence.modelStudio!;
    const originalListTrainingJobsPage = modelStudioPersistence.listTrainingJobsPage.bind(modelStudioPersistence);
    const requestedLimits: number[] = [];
    modelStudioPersistence.listTrainingJobsPage = async (namespace, options = {}) => {
      requestedLimits.push(options.limit ?? 500);
      return originalListTrainingJobsPage(namespace, options);
    };
    const boundedStore = createPersistentModelStudioStore({
      storage,
      persistence,
      models: [],
      trainingJobs: []
    });
    const boundedTrainingJobs = await boundedStore.listTrainingJobs({ projectId: "project-one" });
    assert.equal(boundedTrainingJobs.length, 50);
    assert.deepEqual(requestedLimits, [50]);
  });

  it("submits configured training jobs to the external model runtime", async () => {
    const runtimeClient = fakeRuntimeClient();
    const store = createInMemoryModelStudioStore({ models: [], trainingJobs: [] });
    const scope: PlatformProjectContextFilters = {
      projectId: "project-one",
      resourceId: "model-training-runtime",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    };
    const service = createPlatformModelStudioService({
      store,
      runtimeClient,
      runtimeEnv: {
        MODEL_RUNTIME_URL: "http://model-runtime:8801",
        MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
      } as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-runtime"
    });

    const created = await service.createTrainingJob({
      name: "Runtime-backed training",
      taskType: "classification",
      framework: "sklearn",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre",
      evaluationDataset: {
        datasetId: "crop-yield-test",
        sourceId: "crop-yield-test",
        resourceId: "crop-yield-test",
        resourceType: "upload-files",
        name: "test",
        path: "/projects/project-one/model-studio/crop_yield_test",
        schema: testDataset("project-one", "crop-yield-test").schema
      }
    }, scope);

    assert.equal(created.job.status, "running");
    assert.equal(created.job.runtimeJobRef, "runtime-train-runtime");
    assert.equal(runtimeClient.submissions.length, 1);
    assert.equal(runtimeClient.submissions[0]?.endpoint, "http://model-runtime:8801");
    assert.equal(runtimeClient.submissions[0]?.payload.jobId, "train-runtime");
    assert.deepEqual(runtimeClient.submissions[0]?.payload.projectBinding, created.job.projectBinding);
    assert.deepEqual({
      sourceId: runtimeClient.submissions[0]?.payload.inputDataset.sourceId,
      projectId: runtimeClient.submissions[0]?.payload.inputDataset.projectId,
      resourceId: runtimeClient.submissions[0]?.payload.inputDataset.resourceId,
      resourceType: runtimeClient.submissions[0]?.payload.inputDataset.resourceType
    }, {
      sourceId: "crop-yield-training",
      projectId: "project-one",
      resourceId: "crop-yield-training",
      resourceType: "upload-files"
    });
    assert.deepEqual({
      sourceId: runtimeClient.submissions[0]?.payload.evaluationDataset?.sourceId,
      projectId: runtimeClient.submissions[0]?.payload.evaluationDataset?.projectId,
      resourceId: runtimeClient.submissions[0]?.payload.evaluationDataset?.resourceId,
      resourceType: runtimeClient.submissions[0]?.payload.evaluationDataset?.resourceType
    }, {
      sourceId: "crop-yield-test",
      projectId: "project-one",
      resourceId: "crop-yield-test",
      resourceType: "upload-files"
    });

    const workspace = await service.workspace(scope);
    assert.equal(workspace.trainingJobs[0]?.status, "running");
    assert.equal(workspace.trainingJobs[0]?.runtimeJobRef, "runtime-train-runtime");
  });

  it("refreshes running training jobs from the external model runtime", async () => {
    const runtimeClient = fakeRuntimeClient();
    const projects = fakeProjectService();
    const store = createInMemoryModelStudioStore({ models: [], trainingJobs: [] });
    const service = createPlatformModelStudioService({
      store,
      projects,
      runtimeClient,
      runtimeEnv: {
        MODEL_RUNTIME_URL: "http://model-runtime:8801",
        MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
      } as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-refresh"
    });
    const scope: PlatformProjectContextFilters & PlatformProjectAccessOptions = {
      projectId: "project-one",
      resourceId: "model-training-refresh",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      actor: "route-test"
    };

    const created = await service.createTrainingJob({
      name: "Refreshable runtime training",
      taskType: "regression",
      framework: "sklearn",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre"
    }, scope);
    runtimeClient.statuses.set(created.job.runtimeJobRef!, "succeeded");

    const workspace = await service.workspace(scope);
    const persisted = await store.listTrainingJobs();

    assert.equal(workspace.trainingJobs[0]?.status, "succeeded");
    assert.equal(workspace.trainingJobs[0]?.runtimeJobRef, "runtime-train-refresh");
    assert.equal(workspace.trainingJobs[0]?.runtimeArtifactUri, "model-artifacts://runtime-train-refresh");
    assert.equal(workspace.trainingJobs[0]?.outputModelId, "model-refresh");
    assert.equal(workspace.trainingJobs[0]?.outputVersionId, "version-refresh");
    assert.equal(workspace.models.length, 1);
    assert.equal(workspace.models[0]?.modelId, "model-refresh");
    assert.equal(workspace.models[0]?.status, "validated");
    assert.equal(workspace.models[0]?.latestVersionId, "version-refresh");
    assert.equal(workspace.models[0]?.versions[0]?.status, "validated");
    assert.match(workspace.models[0]?.versions[0]?.contractDigest ?? "", /^[a-f0-9]{64}$/);
    assert.equal(workspace.models[0]?.versions[0]?.artifactUri, "model-artifacts://runtime-train-refresh");
    assert.equal(workspace.models[0]?.versions[0]?.artifactDigest, "a".repeat(64));
    assert.equal(workspace.models[0]?.versions[0]?.datasetEvidence?.input.resourceId, "crop-yield-training");
    assert.equal(workspace.models[0]?.versions[0]?.datasetEvidence?.evaluation, undefined);
    assert.deepEqual(workspace.models[0]?.versions[0]?.metrics, [
      { id: "mae", label: "Mean absolute error", value: 1.25, direction: "lower_is_better" }
    ]);
    assert.deepEqual(workspace.models[0]?.projectBinding, {
      projectId: "project-one",
      resourceId: "model-refresh",
      resourceType: MODEL_RESOURCE_TYPE,
      resourceName: "Refreshable runtime Model"
    });
    assert.equal(persisted[0]?.status, "succeeded");
    assert.equal(projects.created.some((item) => item.request.resourceType === MODEL_RESOURCE_TYPE && item.request.resourceId === "model-refresh"), true);
    assert.match(workspace.trainingJobs[0]?.diagnostics.join("\n") ?? "", /Runtime status: succeeded/);
  });

  it("persists validated model versions through configured persistence before promotion", async () => {
    const persistence = fakeModelStudioPersistence();
    const runtimeClient = fakeRuntimeClient();
    const storage = { namespace: "model-studio-publish-persistence-test" };
    const service = createPlatformModelStudioService({
      storage,
      persistence,
      runtimeClient,
      runtimeEnv: {
        MODEL_RUNTIME_URL: "http://model-runtime:8801",
        MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
      } as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-publish-persisted"
    });
    const scope: PlatformProjectContextFilters = {
      projectId: "project-one",
      resourceId: "model-training-persisted-publication",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    };

    const created = await service.createTrainingJob({
      name: "Persisted publication training",
      taskType: "classification",
      framework: "sklearn",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre"
    }, scope);
    runtimeClient.statuses.set(created.job.runtimeJobRef!, "succeeded");
    await service.workspace(scope);

    const model = await persistence.modelStudio?.getModel(
      storage.namespace,
      "model-persisted-publication",
      { organizationId: "platform", spaceId: "platform-default" }
    );
    const job = await persistence.modelStudio?.getTrainingJob(
      storage.namespace,
      "train-publish-persisted",
      { organizationId: "platform", spaceId: "platform-default" }
    );

    assert.equal(model?.latestVersionId, "version-publish-persisted");
    assert.equal(model?.status, "validated");
    assert.equal(model?.versions[0]?.status, "validated");
    assert.equal(model?.versions[0]?.artifactUri, "model-artifacts://runtime-train-publish-persisted");
    assert.equal(job?.outputModelId, "model-persisted-publication");
    assert.equal(job?.outputVersionId, "version-publish-persisted");
  });

  it("promotes a selected model version and syncs the model project resource", async () => {
    const projects = fakeProjectService();
    const baseModel = seedModel();
    const candidateVersion = {
      ...baseModel.versions[0]!,
      versionId: "v1",
      status: "validated" as const,
      createdAt: "2026-06-03T01:00:00.000Z",
      artifactUri: "model-artifacts://model-crop-yield-prediction/v1",
      artifactDigest: "a".repeat(64),
      datasetEvidence: {
        input: { projectId: baseModel.projectBinding!.projectId, resourceId: "training-v1", fileId: "training.csv", sha256: "b".repeat(64) },
        evaluation: { projectId: baseModel.projectBinding!.projectId, resourceId: "evaluation-v1", fileId: "evaluation.csv", sha256: "c".repeat(64) }
      },
      metrics: [{ id: "mae", label: "Mean absolute error", value: 1.25 }]
    };
    const store = createInMemoryModelStudioStore({
      models: [{
        ...baseModel,
        latestVersionId: "v0",
        versions: [baseModel.versions[0]!, candidateVersion]
      }],
      trainingJobs: []
    });
    const service = createPlatformModelStudioService({
      store,
      projects,
      runtimeEnv: {} as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T02:00:00.000Z")
    });

    const promotionScope: PlatformProjectContextFilters & PlatformProjectAccessOptions = {
      projectId: baseModel.projectBinding!.projectId,
      resourceId: baseModel.projectBinding!.resourceId,
      resourceType: MODEL_RESOURCE_TYPE,
      actor: "route-test"
    };
    const response = await service.promoteModelVersion(baseModel.modelId, "v1", {
      projectBinding: baseModel.projectBinding
    }, promotionScope);

    assert.equal(response.kind, "model_studio_model_version_promotion");
    assert.equal(response.model.latestVersionId, "v1");
    assert.equal(response.version.status, "published");
    assert.match(response.version.contractDigest ?? "", /^[a-f0-9]{64}$/);
    assert.equal(response.workspace.models[0]?.latestVersionId, "v1");
    assert.equal(projects.created[0]?.request.resourceType, MODEL_RESOURCE_TYPE);
    assert.equal((projects.created[0]?.request.metadata as Record<string, unknown>).latestVersionId, "v1");
    assert.equal((projects.created[0]?.request.metadata as Record<string, unknown>).latestContractDigest, response.version.contractDigest);
  });

  it("keeps current published model version promotion idempotent", async () => {
    const projects = fakeProjectService();
    const seededModel = seedModel();
    const seededVersion = seededModel.versions[0]!;
    const baseModel = {
      ...seededModel,
      versions: [{
        ...seededVersion,
        contractDigest: modelStudioVersionContractDigest(seededModel, seededVersion)
      }]
    };
    const store = createInMemoryModelStudioStore({
      models: [baseModel],
      trainingJobs: []
    });
    const service = createPlatformModelStudioService({
      store,
      projects,
      runtimeEnv: {} as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T02:00:00.000Z")
    });

    const response = await service.promoteModelVersion(baseModel.modelId, "v0", {
      projectBinding: baseModel.projectBinding
    }, {
      projectId: baseModel.projectBinding!.projectId,
      resourceId: baseModel.projectBinding!.resourceId,
      resourceType: MODEL_RESOURCE_TYPE
    });
    const persisted = await store.listModels();

    assert.equal(response.model.updatedAt, baseModel.updatedAt);
    assert.equal(persisted[0]?.updatedAt, baseModel.updatedAt);
    assert.equal(projects.created.length, 0);
    assert.equal(projects.updated.length, 0);
  });

  it("rejects promotion of a training-derived candidate without independent Dataset evidence", async () => {
    const baseModel = seedModel();
    const candidate = {
      ...baseModel.versions[0]!,
      versionId: "training-candidate",
      status: "validated" as const,
      trainingJobId: "training-job-one",
      artifactDigest: "a".repeat(64),
      datasetEvidence: undefined,
      metrics: [{ id: "accuracy", label: "Accuracy", value: 0.9 }]
    };
    const service = createPlatformModelStudioService({
      store: createInMemoryModelStudioStore({ models: [{ ...baseModel, versions: [candidate] }], trainingJobs: [] }),
      projects: fakeProjectService()
    });
    await assert.rejects(
      service.promoteModelVersion(baseModel.modelId, candidate.versionId, {}, {
        projectId: baseModel.projectBinding!.projectId,
        resourceId: baseModel.projectBinding!.resourceId,
        resourceType: MODEL_RESOURCE_TYPE,
        actor: "model-governance"
      }),
      /requires independent evaluation Dataset evidence/
    );
  });

  it("records configured runtime submission failures as failed jobs", async () => {
    const store = createInMemoryModelStudioStore({ models: [], trainingJobs: [] });
    const service = createPlatformModelStudioService({
      store,
      runtimeClient: {
        getRuntime: async () => ({ executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] }),
        submitTrainingJob: async () => {
          throw new Error("runtime offline");
        },
        getTrainingJob: async () => {
          throw new Error("not used");
        }
      },
      runtimeEnv: {
        MODEL_RUNTIME_URL: "http://model-runtime:8801",
        MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
      } as NodeJS.ProcessEnv,
      clock: () => new Date("2026-06-03T00:00:00.000Z"),
      jobIdFactory: () => "train-runtime-failed"
    });

    const created = await service.createTrainingJob({
      name: "Runtime failure training",
      taskType: "regression",
      framework: "sklearn",
      actor: "model-editor",
      inputDataset: testDataset("project-one"),
      targetColumn: "yield_bu_per_acre"
    }, {
      projectId: "project-one",
      resourceId: "model-training-runtime-failed",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
    });

    assert.equal(created.job.status, "failed");
    assert.match(created.job.diagnostics.join("\n"), /runtime offline/);
  });

  it("derives runtime configuration from the explicit model runtime environment", () => {
    const runtime = modelRuntimeDescriptor({
      MODEL_RUNTIME_URL: "http://model-runtime:8801",
      MODEL_ARTIFACT_DIR: "/custom-artifacts"
    } as NodeJS.ProcessEnv);

    assert.equal(runtime.status, "configured");
    assert.equal(runtime.endpoint, "http://model-runtime:8801");
    assert.equal(runtime.artifactRoot, "/custom-artifacts");
    assert.equal(runtime.isolation, "external_worker");
    assert.equal(runtime.executionMode, "acceptance_scaffold");
    assert.equal(runtime.trainingExecutionSupported, false);
    assert.deepEqual(runtime.defaultFrameworks, ["sklearn", "onnx"]);
  });

  it("requires an explicit capability attestation before treating a runtime as a training worker", () => {
    const runtime = modelRuntimeDescriptor({
      MODEL_RUNTIME_URL: "http://model-runtime:8801",
      MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
    } as NodeJS.ProcessEnv);

    assert.equal(runtime.executionMode, "training_worker");
    assert.equal(runtime.trainingExecutionSupported, true);
  });

  it("derives model runtime framework capability from the runtime profile environment", () => {
    const runtime = modelRuntimeDescriptor({
      MODEL_RUNTIME_URL: "http://model-runtime:8801",
      MODEL_RUNTIME_FRAMEWORKS: "sklearn, onnx, pytorch"
    } as NodeJS.ProcessEnv);

    assert.deepEqual(runtime.defaultFrameworks, ["sklearn", "onnx", "pytorch"]);
  });
});

function testDataset(projectId: string, datasetId = "crop-yield-training"): ModelStudioDatasetReference {
  return {
    datasetId,
    sourceId: datasetId,
    projectId,
    resourceId: datasetId,
    resourceType: "upload-files",
    name: datasetId === "crop-yield-test" ? "Crop yield test" : "Crop yield training",
    path: `/projects/${projectId}/model-studio/${datasetId}`,
    schema: [
      { id: "farm_id", label: "Farm ID", type: "string", required: true },
      { id: "rainfall_mm", label: "Rainfall", type: "double", required: true },
      { id: "soil_ph", label: "Soil pH", type: "double", required: true },
      { id: "yield_bu_per_acre", label: "Yield", type: "double", required: true }
    ]
  };
}

function fakeRuntimeClient(): ModelStudioRuntimeClient & {
  submissions: Array<{ endpoint: string; payload: ModelStudioRuntimeTrainingPayload }>;
  statuses: Map<string, ModelStudioRuntimeTrainingStatus["status"]>;
} {
  const submissions: Array<{ endpoint: string; payload: ModelStudioRuntimeTrainingPayload }> = [];
  const statuses = new Map<string, ModelStudioRuntimeTrainingStatus["status"]>();
  return {
    submissions,
    statuses,
    getRuntime: async () => ({
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      frameworks: ["sklearn", "onnx"]
    }),
    submitTrainingJob: async (endpoint, payload) => {
      submissions.push({ endpoint, payload });
      statuses.set(`runtime-${payload.jobId}`, "accepted");
      return {
        runtimeJobId: `runtime-${payload.jobId}`,
        artifactUri: `model-artifacts://runtime-${payload.jobId}`,
        diagnostics: ["fake runtime accepted training job"]
      };
    },
    getTrainingJob: async (_endpoint, runtimeJobId) => {
      const status = statuses.get(runtimeJobId) ?? "unknown";
      const submitted = submissions.find((item) => `runtime-${item.payload.jobId}` === runtimeJobId)?.payload;
      const inputDataset = submitted?.inputDataset;
      const evaluationDataset = submitted?.evaluationDataset;
      return {
        runtimeJobId,
        status,
        artifactUri: `model-artifacts://${runtimeJobId}`,
        ...(status === "succeeded"
          ? {
              artifactDigest: "a".repeat(64),
              datasetEvidence: {
                input: {
                  projectId: inputDataset?.projectId ?? "project-one",
                  resourceId: inputDataset?.resourceId ?? inputDataset?.datasetId ?? "training-v1",
                  fileId: "training.csv",
                  sha256: "b".repeat(64)
                },
                ...(evaluationDataset
                  ? {
                      evaluation: {
                        projectId: evaluationDataset.projectId ?? "project-one",
                        resourceId: evaluationDataset.resourceId ?? evaluationDataset.datasetId,
                        fileId: "evaluation.csv",
                        sha256: "c".repeat(64)
                      }
                    }
                  : {})
              },
              metrics: [{ id: "mae", label: "Mean absolute error", value: 1.25, direction: "lower_is_better" as const }]
            }
          : {}),
        diagnostics: [`Runtime status: ${status}.`]
      };
    }
  };
}

function fakeProjectService(): PlatformProjectService & {
  created: Array<{ projectId: string; request: PlatformProjectResourceCreateRequest }>;
  updated: Array<{ projectId: string; resourceId: string; request: PlatformProjectResourceUpdateRequest }>;
} {
  const existingResourceIds = new Set<string>();
  const created: Array<{ projectId: string; request: PlatformProjectResourceCreateRequest }> = [];
  const updated: Array<{ projectId: string; resourceId: string; request: PlatformProjectResourceUpdateRequest }> = [];
  return {
    created,
    updated,
    listProjects: async () => ({ ok: true, kind: "platform_projects", generatedAt: new Date().toISOString(), total: 0, items: [] ,
                                           page: { limit: 100, nextCursor: null }}),
    getProject: async () => ({ ok: true, kind: "platform_project", generatedAt: new Date().toISOString(), project: null }),
    createProject: async () => ({ ok: true, kind: "platform_project", generatedAt: new Date().toISOString(), project: null }),
    listProjectMembers: async () => ({ ok: true, kind: "platform_project_members", generatedAt: new Date().toISOString(), total: 0, members: [] }),
    updateProjectMember: async () => ({ ok: true, kind: "platform_project", generatedAt: new Date().toISOString(), project: null }),
    removeProjectMember: async () => ({ ok: true, kind: "platform_project", generatedAt: new Date().toISOString(), project: null }),
    listResourceTypes: async () => ({ ok: true, kind: "platform_project_resource_types", generatedAt: new Date().toISOString(), total: 0, resourceTypes: [] }),
    listResources: async () => ({ ok: true, kind: "platform_project_resources", generatedAt: new Date().toISOString(), total: 0, items: [] ,
                                            page: { limit: 100, nextCursor: null }}),
    createResource: async (projectId, request) => {
      created.push({ projectId, request });
      if (request.resourceId) existingResourceIds.add(request.resourceId);
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: new Date().toISOString(),
        resource: projectResourceRecord(projectId, request.resourceId ?? "created-resource", request.name ?? "Created resource", request.resourceType ?? "file")
      };
    },
    updateResource: async (projectId, resourceId, request) => {
      updated.push({ projectId, resourceId, request });
      if (!existingResourceIds.has(resourceId)) {
        const error = new Error("resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: new Date().toISOString(),
        resource: projectResourceRecord(projectId, resourceId, request.name ?? "Updated resource", request.resourceType ?? "file")
      };
    },
    archiveResource: async (projectId, resourceId) => ({ ok: true, kind: "platform_project_resource", generatedAt: new Date().toISOString(), resource: projectResourceRecord(projectId, resourceId, "Archived resource", "model") }),
    listResourceFiles: async () => ({ ok: true, kind: "platform_project_resource_files", generatedAt: new Date().toISOString(), total: 0, items: [], page: { limit: 500, nextCursor: null } }),
    readResourceFile: async () => {
      throw new Error("not implemented");
    }
  };
}

function projectResourceRecord(
  projectId: string,
  resourceId: string,
  name: string,
  resourceType: string
): PlatformProjectResourceRecord {
  const now = new Date().toISOString();
  return {
    resourceId,
    projectId,
    name,
    kind: "workspace",
    resourceType,
    status: "active",
    icon: "cube",
    createdAt: now,
    createdBy: "foundry-web",
    updatedAt: now,
    updatedBy: "foundry-web",
    tags: []
  };
}

function fakeModelStudioPersistence(): PlatformPersistenceService {
  const records = new Map<string, PlatformPersistenceRecord<unknown>>();
  const models = new Map<string, ModelStudioModelRecord>();
  const trainingJobs = new Map<string, ModelStudioTrainingJobRecord>();
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    status(): PlatformPersistenceStatus {
      return { enabled: true, backend: "postgres", state: "ready" };
    },
    ready: async () => undefined,
    ping: unused,
    summary: unused,
    getRecord: async <T>(key: PlatformPersistenceRecordKey): Promise<PlatformPersistenceRecord<T> | null> => {
      const record = records.get(recordKey(key));
      return record ? record as PlatformPersistenceRecord<T> : null;
    },
    listRecords: async <T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]> => {
      const filtered = Array.from(records.values())
        .filter((record) => record.namespace === query.namespace)
        .filter((record) => record.area === query.area)
        .filter((record) => record.recordType === query.recordType)
        .filter((record) => tenantField(record.organizationId) === tenantField(query.organizationId))
        .filter((record) => tenantField(record.spaceId) === tenantField(query.spaceId))
        .filter((record) => (query.payloadTextFilters ?? []).every((filter) => {
          const value = filter.path.reduce<unknown>((current, segment) => (
            current && typeof current === "object" && !Array.isArray(current)
              ? (current as Record<string, unknown>)[segment]
              : undefined
          ), record.payload);
          return value === filter.equals;
        }));
      return filtered
        .slice(query.offset ?? 0, (query.offset ?? 0) + (query.limit ?? filtered.length))
        .map((record) => record as PlatformPersistenceRecord<T>);
    },
    upsertRecord: async <T>(record: PlatformPersistenceRecord<T>) => {
      records.set(recordKey(record), record);
    },
    getValue: unused,
    setValue: unused,
    appendEvent: unused,
    modelStudio: {
      getModel: async (namespace, modelId, tenant = {}) =>
        models.get(modelStudioKey(namespace, modelId, tenant)) ?? null,
      listModels: async (namespace, limit = 500, filters = {}) => Array.from(models.entries())
        .filter(([key, model]) => key.startsWith(modelStudioPrefix(namespace, filters)))
        .map(([, model]) => model)
        .filter((model) => modelStudioScopeMatches(model.projectBinding, filters, true))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.modelId.localeCompare(left.modelId))
        .slice(0, limit),
      listModelsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const pageModels = Array.from(models.entries())
          .filter(([key, model]) => key.startsWith(modelStudioPrefix(namespace, options)))
          .map(([, model]) => model)
          .filter((model) => modelStudioScopeMatches(model.projectBinding, options, true))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.modelId.localeCompare(left.modelId))
          .filter((model) =>
            !options.cursor ||
            model.updatedAt < options.cursor.updatedAt ||
            (model.updatedAt === options.cursor.updatedAt && model.modelId < options.cursor.id)
          );
        const modelsPage = pageModels.slice(0, limit);
        const last = pageModels.length > limit ? modelsPage.at(-1) : undefined;
        return {
          models: modelsPage,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, id: last.modelId } } : {})
        };
      },
      getTrainingJob: async (namespace, jobId, tenant = {}) =>
        trainingJobs.get(modelStudioKey(namespace, jobId, tenant)) ?? null,
      listTrainingJobs: async (namespace, limit = 500, filters = {}) => Array.from(trainingJobs.entries())
        .filter(([key, job]) => key.startsWith(modelStudioPrefix(namespace, filters)))
        .map(([, job]) => job)
        .filter((job) => modelStudioScopeMatches(job.projectBinding, filters, false))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
        .slice(0, limit),
      listTrainingJobsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const pageTrainingJobs = Array.from(trainingJobs.entries())
          .filter(([key, job]) => key.startsWith(modelStudioPrefix(namespace, options)))
          .map(([, job]) => job)
          .filter((job) => modelStudioScopeMatches(job.projectBinding, options, false))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
          .filter((job) =>
            !options.cursor ||
            job.updatedAt < options.cursor.updatedAt ||
            (job.updatedAt === options.cursor.updatedAt && job.jobId < options.cursor.id)
          );
        const trainingJobsPage = pageTrainingJobs.slice(0, limit);
        const last = pageTrainingJobs.length > limit ? trainingJobsPage.at(-1) : undefined;
        return {
          trainingJobs: trainingJobsPage,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, id: last.jobId } } : {})
        };
      }
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      for (const operation of operations) {
        if (operation.kind === "record.upsert") {
          records.set(recordKey(operation.record), operation.record);
        } else if (operation.kind === "model-studio.model.upsert") {
          models.set(modelStudioKey(operation.namespace, operation.model.modelId, operation), operation.model);
        } else if (operation.kind === "model-studio.training-job.upsert") {
          trainingJobs.set(modelStudioKey(operation.namespace, operation.trainingJob.jobId, operation), operation.trainingJob);
        }
      }
    }
  };
}

function recordKey(key: PlatformPersistenceRecordKey): string {
  return [
    tenantField(key.organizationId),
    tenantField(key.spaceId),
    key.namespace,
    key.area,
    key.recordType,
    key.recordId
  ].join(":");
}

function tenantField(value: string | undefined): string {
  return value?.trim() || "platform-default-tenant";
}

function modelStudioKey(
  namespace: string,
  id: string,
  tenant: { organizationId?: string; spaceId?: string }
): string {
  return [modelStudioOrganizationId(tenant), modelStudioSpaceId(tenant), namespace, id].join(":");
}

function modelStudioPrefix(
  namespace: string,
  tenant: { organizationId?: string; spaceId?: string }
): string {
  return [modelStudioOrganizationId(tenant), modelStudioSpaceId(tenant), namespace].join(":");
}

function modelStudioScopeMatches(
  binding: { projectId: string; resourceId: string; resourceType: string } | undefined,
  filters: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
  },
  allowUnbound: boolean
): boolean {
  if (!filters.projectId) return allowUnbound || Boolean(binding);
  if (!binding) return false;
  if (binding.projectId !== filters.projectId) return false;
  if (filters.resourceId && binding.resourceId !== filters.resourceId) return false;
  if (filters.resourceType && binding.resourceType !== filters.resourceType) return false;
  return true;
}

function modelStudioOrganizationId(tenant: { organizationId?: string }): string {
  return tenant.organizationId?.trim() || "platform";
}

function modelStudioSpaceId(tenant: { spaceId?: string }): string {
  return tenant.spaceId?.trim() || "platform-default";
}
