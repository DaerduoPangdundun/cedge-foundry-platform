import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionPromoteRequest,
  ModelStudioModelVersionPromoteResponse,
  ModelStudioModelVersionRecord,
  ModelStudioRuntimeDescriptor,
  ModelStudioDatasetReference,
  ModelStudioTrainingJobCreateRequest,
  ModelStudioTrainingJobCreateResponse,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared";
import {
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  OFFICIAL_DEMO_PROJECT_ID
} from "#shared";
import type { PlatformModelStudioService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import { createPlatformModelStudioService } from "../platform/models/platform_model_studio.js";
import { seedModel, seedTrainingJob } from "../platform/models/platform_model_studio_seed.js";
import { createInMemoryModelStudioStore } from "../platform/models/platform_model_studio_store.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleModelStudioRoutes } from "./model_studio.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

interface ModelStudioCaptures {
  workspace: Array<PlatformProjectContextFilters & PlatformTenantScope>;
  creates: Array<{ request: ModelStudioTrainingJobCreateRequest; filters: PlatformProjectContextFilters & PlatformTenantScope }>;
  promotions: Array<{
    modelId: string;
    versionId: string;
    request: ModelStudioModelVersionPromoteRequest;
    filters: PlatformProjectContextFilters & PlatformTenantScope;
  }>;
}

describe("model studio routes", () => {
  it("requires project scope for workspace reads", async () => {
    await withModelStudioApi(testModelStudioService(), async ({ request }) => {
      const missingScope = await request("/api/model-studio");
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "model studio workspace requires projectId");

      const scoped = await request(`/api/model-studio?projectId=${OFFICIAL_DEMO_PROJECT_ID}`);
      const workspace = scoped.body as unknown as ModelStudioWorkspaceResponse;

      assert.equal(scoped.status, 200);
      assert.equal(workspace.models.length, 1);
      assert.equal(workspace.models[0]?.projectBinding?.projectId, OFFICIAL_DEMO_PROJECT_ID);
    });
  });

  it("requires platform admin before exposing Model Studio runtime metadata", async () => {
    await withModelStudioApi(capturedModelStudioService(modelStudioCaptures()), async ({ request }) => {
      const response = await request("/api/model-studio/runtime");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    }, {
      auth: unverifiedAuthService()
    });

    await withModelStudioApi(capturedModelStudioService(modelStudioCaptures()), async ({ request }) => {
      const response = await request("/api/model-studio/runtime");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "model studio runtime metadata requires platform admin permission");
    }, {
      auth: authService("member_user")
    });

    await withModelStudioApi(capturedModelStudioService(modelStudioCaptures()), async ({ request }) => {
      const response = await request("/api/model-studio/runtime");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "model_studio_runtime");
    }, {
      auth: authService("admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN])
    });
  });

  it("enforces project membership before scoped Model Studio reads and writes", async () => {
    const viewerCaptures = modelStudioCaptures();
    await withModelStudioApi(capturedModelStudioService(viewerCaptures), async ({ request }) => {
      const workspace = await request("/api/model-studio?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.equal(workspace.body.kind, "model_studio_workspace");
      assert.deepEqual(viewerCaptures.workspace[0], modelStudioFilter({ projectId: "project-one" }, "viewer_user"));

      const blockedWrite = await request(`/api/model-studio/training-jobs?projectId=project-one&resourceId=model-training-one&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          name: "Viewer training",
          taskType: "regression",
          framework: "sklearn",
          inputDataset: routeTestDataset("project-one"),
          projectBinding: {
            projectId: "project-one",
            resourceId: "model-training-one",
            resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
            resourceName: "Viewer training"
          }
        }
      });
      assert.equal(blockedWrite.status, 403);
      assert.equal(blockedWrite.body.error, "model studio project write access is forbidden");
      assert.equal(viewerCaptures.creates.length, 0);
    }, {
      auth: authService("viewer_user"),
      projects: accessProjectService("viewer", "viewer_user")
    });

    const memberCaptures = modelStudioCaptures();
    await withModelStudioApi(capturedModelStudioService(memberCaptures), async ({ request }) => {
      const created = await request(`/api/model-studio/training-jobs?projectId=project-one&resourceId=model-training-one&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          name: "Member training",
          taskType: "regression",
          framework: "sklearn",
          inputDataset: routeTestDataset("project-one"),
          projectBinding: {
            projectId: "project-one",
            resourceId: "model-training-one",
            resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
            resourceName: "Member training"
          }
        }
      });
      assert.equal(created.status, 201);
      assert.equal(created.body.kind, "model_studio_training_job");
      assert.equal(memberCaptures.creates[0]?.request.actor, "member_user");
      assert.deepEqual(memberCaptures.creates[0]?.filters, modelStudioFilter({
        projectId: "project-one",
        resourceId: "model-training-one",
        resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE
      }, "member_user"));

      const promoted = await request(`/api/model-studio/models/model-one/versions/v0/promote?projectId=project-one&resourceId=model-one&resourceType=${MODEL_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          projectBinding: {
            projectId: "project-one",
            resourceId: "model-one",
            resourceType: MODEL_RESOURCE_TYPE,
            resourceName: "Model One"
          }
        }
      });
      assert.equal(promoted.status, 200);
      assert.equal(promoted.body.kind, "model_studio_model_version_promotion");
      assert.equal(memberCaptures.promotions[0]?.request.actor, "member_user");
      assert.deepEqual(memberCaptures.promotions[0]?.filters, modelStudioFilter({
        projectId: "project-one",
        resourceId: "model-one",
        resourceType: MODEL_RESOURCE_TYPE
      }, "member_user"));
    }, {
      auth: authService("member_user"),
      projects: accessProjectService("member", "member_user")
    });
  });

  it("rejects scoped Model Studio access for non-members", async () => {
    const captures = modelStudioCaptures();
    await withModelStudioApi(capturedModelStudioService(captures), async ({ request }) => {
      const response = await request("/api/model-studio?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "model studio project access is forbidden");
      assert.equal(captures.workspace.length, 0);
    }, {
      auth: authService("outsider_user"),
      projects: accessProjectService("viewer", "viewer_user")
    });
  });

  it("requires a concrete model-training-job resource scope for creates", async () => {
    await withModelStudioApi(testModelStudioService(), async ({ request }) => {
      const missingScope = await request("/api/model-studio/training-jobs?projectId=demo-manufacturing-ops", {
        method: "POST",
        body: {
          name: "Scoped model training",
          taskType: "regression",
          framework: "sklearn",
          inputDataset: routeTestDataset("demo-manufacturing-ops")
        }
      });
      assert.equal(missingScope.status, 400);
      assert.equal(missingScope.body.error, "model studio training job creation requires projectId, resourceId, and resourceType model-training-job");

      const wrongType = await request("/api/model-studio/training-jobs?projectId=demo-manufacturing-ops&resourceId=model-training-one&resourceType=model", {
        method: "POST",
        body: {
          name: "Scoped model training",
          taskType: "regression",
          framework: "sklearn",
          inputDataset: routeTestDataset("demo-manufacturing-ops")
        }
      });
      assert.equal(wrongType.status, 400);
      assert.equal(wrongType.body.error, "model studio training job creation requires projectId, resourceId, and resourceType model-training-job");

      const missingDataset = await request(`/api/model-studio/training-jobs?projectId=demo-manufacturing-ops&resourceId=model-training-one&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`, {
        method: "POST",
        body: { name: "Scoped model training", taskType: "regression", framework: "sklearn" }
      });
      assert.equal(missingDataset.status, 400);
      assert.equal(missingDataset.body.error, "invalid request body");
    });
  });

  it("binds created training jobs to the requested resource scope", async () => {
    await withModelStudioApi(testModelStudioService(), async ({ request }) => {
      const projectId = OFFICIAL_DEMO_PROJECT_ID;
      const resourceId = "model-training-route-test";
      const projectBinding = {
        projectId,
        resourceId,
        resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
        resourceName: "Scoped model training"
      };
      const created = await request(`/api/model-studio/training-jobs?projectId=${projectId}&resourceId=${resourceId}&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          name: "Scoped model training",
          taskType: "regression",
          framework: "sklearn",
          targetColumn: "yield_bu_per_acre",
          inputDataset: routeTestDataset(projectId),
          projectBinding
        }
      });
      const createResponse = created.body as unknown as ModelStudioTrainingJobCreateResponse;

      assert.equal(created.status, 201);
      assert.deepEqual(createResponse.job.projectBinding, projectBinding);

      const scoped = await request(`/api/model-studio?projectId=${projectId}&resourceId=${resourceId}&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`);
      const scopedWorkspace = scoped.body as unknown as ModelStudioWorkspaceResponse;
      assert.equal(scoped.status, 200);
      assert.deepEqual(scopedWorkspace.trainingJobs.map((job) => job.projectBinding?.resourceId), [resourceId]);

      const hidden = await request(`/api/model-studio?projectId=${projectId}&resourceId=model-training-other&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`);
      const hiddenWorkspace = hidden.body as unknown as ModelStudioWorkspaceResponse;
      assert.equal(hidden.status, 200);
      assert.equal(hiddenWorkspace.trainingJobs.some((job: ModelStudioTrainingJobRecord) => job.jobId === createResponse.job.jobId), false);
    });
  });

  it("creates a backing project resource for scoped training jobs", async () => {
    const projects = fakeProjectService();
    await withModelStudioApi(testModelStudioService({ projects }), async ({ request }) => {
      const projectId = "demo-manufacturing-ops";
      const resourceId = "model-training-backed-route-test";
      const projectBinding = {
        projectId,
        resourceId,
        resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
        resourceName: "Backed model training"
      };
      const created = await request(`/api/model-studio/training-jobs?projectId=${projectId}&resourceId=${resourceId}&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          name: "Backed model training",
          taskType: "regression",
          framework: "sklearn",
          targetColumn: "yield_bu_per_acre",
          inputDataset: routeTestDataset(projectId),
          projectBinding,
          evaluationDataset: {
            datasetId: "crop-yield-test",
            sourceId: "crop-yield-test",
            resourceId: "crop-yield-test",
            resourceType: "upload-files",
            name: "test",
            path: `/projects/${projectId}/model-studio/crop_yield_test`,
            schema: routeTestDataset(projectId, "crop-yield-test").schema
          }
        }
      });
      const createResponse = created.body as unknown as ModelStudioTrainingJobCreateResponse;

      assert.equal(created.status, 201);
      assert.equal(projects.created.length, 1);
      assert.equal(projects.created[0]?.projectId, projectId);
      assert.equal(projects.created[0]?.request.resourceId, resourceId);
      assert.equal(projects.created[0]?.request.resourceType, MODEL_TRAINING_JOB_RESOURCE_TYPE);
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.jobId, createResponse.job.jobId);
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.artifactType, "model-training-job");
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.inputDatasetSourceId, "crop-yield-training");
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.inputDatasetProjectId, projectId);
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.inputDatasetResourceId, "crop-yield-training");
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.inputDatasetResourceType, "upload-files");
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.evaluationDatasetSourceId, "crop-yield-test");
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.evaluationDatasetProjectId, projectId);
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.evaluationDatasetResourceId, "crop-yield-test");
      assert.equal((projects.created[0]?.request.metadata as JsonObject | undefined)?.evaluationDatasetResourceType, "upload-files");
      assert.equal(projects.updated.length, 2);
      assert.equal(projects.updated.at(-1)?.resourceId, resourceId);
      assert.equal((projects.updated.at(-1)?.request.metadata as JsonObject | undefined)?.jobId, createResponse.job.jobId);
    });
  });

  it("updates an existing backing project resource for scoped training jobs", async () => {
    const projects = fakeProjectService({ existingResourceIds: new Set(["model-training-existing-route-test"]) });
    await withModelStudioApi(testModelStudioService({ projects }), async ({ request }) => {
      const resourceId = "model-training-existing-route-test";
      const created = await request(`/api/model-studio/training-jobs?projectId=demo-manufacturing-ops&resourceId=${resourceId}&resourceType=${MODEL_TRAINING_JOB_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          name: "Existing backed model training",
          taskType: "regression",
          framework: "sklearn",
          targetColumn: "yield_bu_per_acre",
          inputDataset: routeTestDataset("demo-manufacturing-ops"),
          projectBinding: {
            projectId: "demo-manufacturing-ops",
            resourceId,
            resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
            resourceName: "Existing backed model training"
          }
        }
      });

      assert.equal(created.status, 201);
      assert.equal(projects.created.length, 0);
      assert.equal(projects.updated.length, 2);
      assert.equal(projects.updated.at(-1)?.resourceId, resourceId);
      assert.equal((projects.updated.at(-1)?.request.metadata as JsonObject | undefined)?.artifactType, "model-training-job");
    });
  });

  it("rejects request bindings that disagree with the URL scope", async () => {
    await withModelStudioApi(testModelStudioService(), async ({ request }) => {
      const response = await request("/api/model-studio/training-jobs?projectId=demo-manufacturing-ops&resourceId=model-training-url&resourceType=model-training-job", {
        method: "POST",
        body: {
          name: "Mismatched training",
          taskType: "regression",
          framework: "sklearn",
          targetColumn: "yield_bu_per_acre",
          inputDataset: routeTestDataset("demo-manufacturing-ops"),
          projectBinding: {
            projectId: "demo-manufacturing-ops",
            resourceId: "model-training-body",
            resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
            resourceName: "Mismatched training"
          }
        }
      });

      assert.equal(response.status, 409);
      assert.equal(response.body.error, "model studio training job project binding must match request scope");
    });
  });

  it("promotes model versions through a model resource-scoped route", async () => {
    await withModelStudioApi(testModelStudioService(), async ({ request }) => {
      const projectId = OFFICIAL_DEMO_PROJECT_ID;
      const resourceId = "model-crop-yield-prediction";
      const response = await request(`/api/model-studio/models/model-crop-yield-prediction/versions/v0/promote?projectId=${projectId}&resourceId=${resourceId}&resourceType=${MODEL_RESOURCE_TYPE}`, {
        method: "POST",
        body: {
          projectBinding: {
            projectId,
            resourceId,
            resourceType: MODEL_RESOURCE_TYPE,
            resourceName: "Crop Yield Prediction Model"
          }
        }
      });
      const promoted = response.body as unknown as ModelStudioModelVersionPromoteResponse;

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(promoted.kind, "model_studio_model_version_promotion");
      assert.equal(promoted.model.latestVersionId, "v0");
      assert.equal(promoted.version.status, "published");
      assert.equal(promoted.workspace.models[0]?.modelId, "model-crop-yield-prediction");
    });
  });

  it("rejects model version promotion bindings that disagree with the model resource", async () => {
    await withModelStudioApi(testModelStudioService(), async ({ request }) => {
      const response = await request(`/api/model-studio/models/model-crop-yield-prediction/versions/v0/promote?projectId=${OFFICIAL_DEMO_PROJECT_ID}&resourceId=model-crop-yield-prediction&resourceType=model`, {
        method: "POST",
        body: {
          projectBinding: {
            projectId: OFFICIAL_DEMO_PROJECT_ID,
            resourceId: "other-model",
            resourceType: MODEL_RESOURCE_TYPE,
            resourceName: "Other model"
          }
        }
      });

      assert.equal(response.status, 409);
      assert.equal(response.body.error, "model studio model version promotion project binding must match the model resource");
    });
  });
});

function routeTestDataset(projectId: string, datasetId = "crop-yield-training"): ModelStudioDatasetReference {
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

function testModelStudioService(
  options: Parameters<typeof createPlatformModelStudioService>[0] = {}
): PlatformModelStudioService {
  const model = seedModel();
  const promotableModel: ModelStudioModelRecord = {
    ...model,
    versions: model.versions.map((version) => ({
      ...version,
      artifactDigest: "a".repeat(64),
      datasetEvidence: {
        input: {
          projectId: OFFICIAL_DEMO_PROJECT_ID,
          resourceId: "crop-yield-training",
          fileId: "crop-yield-training.csv",
          sha256: "b".repeat(64)
        },
        evaluation: {
          projectId: OFFICIAL_DEMO_PROJECT_ID,
          resourceId: "crop-yield-test",
          fileId: "crop-yield-test.csv",
          sha256: "c".repeat(64)
        }
      }
    }))
  };
  return createPlatformModelStudioService({
    store: createInMemoryModelStudioStore({
      models: [promotableModel],
      trainingJobs: [seedTrainingJob()]
    }),
    ...options,
    runtimeEnv: {} as NodeJS.ProcessEnv
  });
}

async function withModelStudioApi(
  modelStudio: PlatformModelStudioService,
  callback: (client: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: { auth?: PlatformAuthService; projects?: PlatformProjectService } = {}
): Promise<void> {
  const routeAuth = options.auth ?? authService("foundry-web");
  const routeProjects = options.projects ?? accessProjectService("owner", "foundry-web");
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const handled = await handleModelStudioRoutes(request, response, url, {
      modelStudio,
      auth: routeAuth,
      projects: routeProjects
    });
    if (!handled) {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "not found" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address() as AddressInfo;
    await callback({
      request: (path, options = {}) => requestJson(address.port, path, options)
    });
  } finally {
    await closeServer(server);
  }
}

async function requestJson(port: number, path: string, options: ApiRequestOptions): Promise<ApiResponse> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const body = await response.json() as JsonObject;
  return { status: response.status, body };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

function modelStudioCaptures(): ModelStudioCaptures {
  return {
    workspace: [],
    creates: [],
    promotions: []
  };
}

function modelStudioFilter(filters: PlatformProjectContextFilters, actor?: string): PlatformProjectContextFilters & PlatformTenantScope & { actor?: string } {
  return {
    ...filters,
    ...(actor ? { actor } : {}),
    organizationId: "platform",
    spaceId: "platform-default"
  };
}

function capturedModelStudioService(captures: ModelStudioCaptures): PlatformModelStudioService {
  return {
    workspace: async (filters = {}) => {
      captures.workspace.push(filters);
      return workspaceResponse(filters);
    },
    runtime: async () => runtimeDescriptor(),
    createTrainingJob: async (request, filters = {}) => {
      captures.creates.push({ request, filters });
      return trainingJobCreateResponse(request, filters);
    },
    promoteModelVersion: async (modelId, versionId, request, filters = {}) => {
      captures.promotions.push({ modelId, versionId, request, filters });
      return modelPromotionResponse(modelId, versionId, request, filters);
    }
  };
}

function runtimeDescriptor(): ModelStudioRuntimeDescriptor {
  return {
    status: "configured",
    isolation: "external_worker",
    executionMode: "training_worker",
    trainingExecutionSupported: true,
    defaultFrameworks: ["sklearn"],
    artifactRoot: "memory://model-studio-test",
    diagnostics: []
  };
}

function workspaceResponse(filters: PlatformProjectContextFilters = {}): ModelStudioWorkspaceResponse {
  const model = modelRecord(filters);
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: "2026-06-05T00:00:00.000Z",
    runtime: runtimeDescriptor(),
    summary: {
      models: 1,
      publishedModels: model.status === "published" ? 1 : 0,
      trainingJobs: 0,
      runningJobs: 0,
      failedJobs: 0
    },
    models: [model],
    trainingJobs: [],
    nextActions: []
  };
}

function trainingJobCreateResponse(
  request: ModelStudioTrainingJobCreateRequest,
  filters: PlatformProjectContextFilters
): ModelStudioTrainingJobCreateResponse {
  const job = trainingJobRecord(request, filters);
  return {
    ok: true,
    kind: "model_studio_training_job",
    generatedAt: "2026-06-05T00:00:00.000Z",
    job,
    workspace: {
      ...workspaceResponse(filters),
      trainingJobs: [job],
      summary: {
        models: 1,
        publishedModels: 0,
        trainingJobs: 1,
        runningJobs: 0,
        failedJobs: 0
      }
    }
  };
}

function modelPromotionResponse(
  modelId: string,
  versionId: string,
  request: ModelStudioModelVersionPromoteRequest,
  filters: PlatformProjectContextFilters
): ModelStudioModelVersionPromoteResponse {
  const version = modelVersion(modelId, versionId, request.actor ?? "route-test", "published");
  const model: ModelStudioModelRecord = {
    ...modelRecord(filters, modelId),
    status: "published",
    latestVersionId: versionId,
    versions: [version]
  };
  return {
    ok: true,
    kind: "model_studio_model_version_promotion",
    generatedAt: "2026-06-05T00:00:00.000Z",
    model,
    version,
    workspace: {
      ...workspaceResponse(filters),
      summary: {
        models: 1,
        publishedModels: 1,
        trainingJobs: 0,
        runningJobs: 0,
        failedJobs: 0
      },
      models: [model]
    }
  };
}

function trainingJobRecord(
  request: ModelStudioTrainingJobCreateRequest,
  filters: PlatformProjectContextFilters
): ModelStudioTrainingJobRecord {
  return {
    jobId: "job-route-test",
    name: request.name ?? "Route training",
    status: "queued",
    taskType: request.taskType ?? "regression",
    framework: request.framework ?? "sklearn",
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z",
    createdBy: request.actor ?? "route-test",
    projectBinding: request.projectBinding ?? {
      projectId: filters.projectId ?? "project-one",
      resourceId: filters.resourceId ?? "model-training-one",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: request.name ?? "Route training"
    },
    inputDataset: {
      datasetId: "dataset-route-test",
      name: "Route Dataset",
      path: "/tests/route-dataset",
      schema: []
    },
    targetColumn: "target",
    featureColumns: [],
    trainSplit: 0.8,
    validationSplit: 0.2,
    metrics: [],
    diagnostics: []
  };
}

function modelRecord(
  filters: PlatformProjectContextFilters = {},
  modelId = filters.resourceId ?? "model-one"
): ModelStudioModelRecord {
  return {
    modelId,
    name: "Model One",
    status: "validated",
    taskType: "regression",
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z",
    createdBy: "route-test",
    projectBinding: {
      projectId: filters.projectId ?? "project-one",
      resourceId: modelId,
      resourceType: MODEL_RESOURCE_TYPE,
      resourceName: "Model One"
    },
    versions: [modelVersion(modelId, "v0", "route-test", "validated")],
    consumers: []
  };
}

function modelVersion(
  modelId: string,
  versionId: string,
  createdBy: string,
  status: ModelStudioModelVersionRecord["status"]
): ModelStudioModelVersionRecord {
  return {
    versionId,
    modelId,
    status,
    framework: "sklearn",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy,
    artifactUri: "memory://model-studio-test/model.pkl",
    adapter: {
      kind: "sklearn",
      entrypoint: "predict"
    },
    inputSchema: [],
    outputSchema: [],
    metrics: []
  };
}

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        status: "active",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      session: {
        organizationId: "platform",
        spaceId: "platform-default",
        assurance: "multi_factor"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function unverifiedAuthService(): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: false,
      auth: {
        ok: false
      }
    })
  } as unknown as PlatformAuthService;
}

function accessProjectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: modelStudioRouteResources(projectId).length,
      items: modelStudioRouteResources(projectId),
      page: { limit: 100, nextCursor: null }}),
    getResource: async (projectId, resourceId) => {
      const resource = modelStudioRouteResources(projectId).find((candidate) => candidate.resourceId === resourceId);
      if (!resource) throw new Error(`project resource ${projectId}/${resourceId} was not found`);
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource
      };
    },
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function modelStudioRouteResources(projectId: string): PlatformProjectResourceRecord[] {
  return [
    projectResourceRecord(projectId, "model-training-one", "Model Training One", MODEL_TRAINING_JOB_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-one", "Model One", MODEL_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-training-route-test", "Scoped model training", MODEL_TRAINING_JOB_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-training-backed-route-test", "Backed model training", MODEL_TRAINING_JOB_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-training-existing-route-test", "Existing backed model training", MODEL_TRAINING_JOB_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-training-url", "Mismatched training", MODEL_TRAINING_JOB_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-training-other", "Other model training", MODEL_TRAINING_JOB_RESOURCE_TYPE),
    projectResourceRecord(projectId, "model-crop-yield-prediction", "Crop Yield Prediction Model", MODEL_RESOURCE_TYPE)
  ];
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function fakeProjectService(options: { existingResourceIds?: Set<string> } = {}): PlatformProjectService & {
  created: Array<{ projectId: string; request: PlatformProjectResourceCreateRequest }>;
  updated: Array<{ projectId: string; resourceId: string; request: PlatformProjectResourceUpdateRequest }>;
} {
  const existingResourceIds = new Set(options.existingResourceIds ?? []);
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
        resource: projectResourceRecord(projectId, resourceId, request.name ?? "Updated resource", "model-training-job")
      };
    },
    archiveResource: async (projectId, resourceId) => ({ ok: true, kind: "platform_project_resource", generatedAt: new Date().toISOString(), resource: projectResourceRecord(projectId, resourceId, "Archived resource", "model-training-job") }),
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
    icon: "learning",
    createdAt: now,
    createdBy: "foundry-web",
    updatedAt: now,
    updatedBy: "foundry-web",
    tags: []
  };
}
