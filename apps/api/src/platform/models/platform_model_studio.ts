import type {
  ModelStudioDirectDeploymentResponse,
  ModelStudioDirectDeploymentStartRequest,
  ModelStudioFunctionPublishRequest,
  ModelStudioFunctionPublishResponse,
  ModelStudioModelRecord,
  ModelStudioModelVersionPromoteRequest,
  ModelStudioRuntimeDescriptor,
  ModelStudioWorkspaceResponse
} from "#shared";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest
} from "#shared/logic";
import { MODEL_RESOURCE_TYPE } from "#shared";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformModelStudioService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../projects/platform_project_contract.js";
import {
  modelProjectResourceWriteOperations,
  trainingJobProjectResourceWriteOperations,
  upsertModelProjectResource,
  upsertTrainingJobProjectResource
} from "./platform_model_studio_project_resources.js";
import { publishModelFromSucceededTrainingJob } from "./platform_model_studio_publication.js";
import {
  modelStudioVersionContractDigest,
  withModelStudioVersionContract
} from "./platform_model_studio_contract.js";
import { createModelStudioTrainingJobRecord } from "./platform_model_studio_request_model.js";
import { resolveModelStudioRuntimeDatasets } from "./platform_model_studio_dataset_handoff.js";
import { modelRuntimeDescriptor } from "./platform_model_studio_runtime.js";
import { PlatformModelStudioError } from "./platform_model_studio_errors.js";
import {
  directDeploymentFunctionDefinition,
  publishDirectDeploymentFunction,
  runDirectDeploymentFunction,
  startDirectModelDeployment
} from "./platform_model_studio_deployments.js";
import {
  createInMemoryModelStudioStore,
  createPersistentModelStudioStore,
  type PlatformModelStudioStore
} from "./platform_model_studio_store.js";
import {
  createFetchModelStudioRuntimeClient,
  submitTrainingJobToRuntime,
  type ModelStudioRuntimeClient
} from "./platform_model_studio_runtime_submission.js";
import { refreshModelStudioTrainingJobsFromRuntime } from "./platform_model_studio_runtime_refresh.js";
import { modelStudioWorkspaceResponse } from "./platform_model_studio_workspace.js";

interface PlatformModelStudioServiceOptions {
  projects?: PlatformProjectService;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  store?: PlatformModelStudioStore;
  runtimeClient?: ModelStudioRuntimeClient;
  runtimeEnv?: NodeJS.ProcessEnv;
  clock?: () => Date;
  jobIdFactory?: () => string;
}

type ModelStudioRequestContext = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;

export function createPlatformModelStudioService(options: PlatformModelStudioServiceOptions = {}): PlatformModelStudioService {
  const store = options.store ?? (options.persistence
    ? createPersistentModelStudioStore({ storage: options.storage, persistence: options.persistence })
    : createInMemoryModelStudioStore());
  const runtimeClient = options.runtimeClient ?? createFetchModelStudioRuntimeClient();

  // Model Studio mutations follow read-modify-write over whole records; a
  // single per-service write chain keeps concurrent workspace refreshes,
  // promotions, and deployments from silently overwriting each other.
  let modelStudioWriteTail: Promise<unknown> = Promise.resolve();
  const withModelStudioWriteLock = <T>(operation: () => Promise<T>): Promise<T> => {
    const tail = modelStudioWriteTail.catch(() => undefined);
    const result = tail.then(operation);
    modelStudioWriteTail = result.catch(() => undefined);
    return result;
  };

  async function saveTrainingJobWithProjectResource(
    job: ModelStudioWorkspaceResponse["trainingJobs"][number],
    filters?: ModelStudioRequestContext
  ): Promise<void> {
    if (options.persistence && options.projects && job.projectBinding) {
      const operations = await trainingJobProjectResourceWriteOperations(job, { ...options, ...filters });
      await store.saveTrainingJob(job, filters, operations);
      return;
    }
    await store.saveTrainingJob(job, filters);
    await upsertTrainingJobProjectResource(job, { ...options, ...filters });
  }

  async function saveModelWithProjectResource(
    model: ModelStudioModelRecord,
    filters?: ModelStudioRequestContext
  ): Promise<void> {
    if (options.persistence && options.projects && model.projectBinding) {
      const operations = await modelProjectResourceWriteOperations(model, { ...options, ...filters });
      await store.saveModel(model, filters, operations);
      return;
    }
    await store.saveModel(model, filters);
    await upsertModelProjectResource(model, { ...options, ...filters });
  }

  async function workspace(filters?: ModelStudioRequestContext): Promise<ModelStudioWorkspaceResponse> {
    const runtime = modelRuntimeDescriptor(options.runtimeEnv);
    const [models, trainingJobs] = await Promise.all([
      store.listModels(filters),
      store.listTrainingJobs(filters)
    ]);
    const refreshed = await refreshRuntimeTrainingJobs(trainingJobs, models, runtime, filters);
    return modelStudioWorkspaceResponse(refreshed.models, refreshed.trainingJobs, filters, runtime);
  }

  async function refreshRuntimeTrainingJobs(
    trainingJobs: ModelStudioWorkspaceResponse["trainingJobs"],
    models: ModelStudioModelRecord[],
    runtime: ModelStudioRuntimeDescriptor,
    filters?: ModelStudioRequestContext
  ): Promise<{ trainingJobs: ModelStudioWorkspaceResponse["trainingJobs"]; models: ModelStudioModelRecord[] }> {
    const refreshedAt = (options.clock?.() ?? new Date()).toISOString();
    const refreshedTrainingJobs: ModelStudioWorkspaceResponse["trainingJobs"] = [];
    let nextModels = [...models];
    const runtimeRefreshedJobs = await refreshModelStudioTrainingJobsFromRuntime(
      trainingJobs,
      runtime,
      runtimeClient,
      refreshedAt
    );
    for (let index = 0; index < trainingJobs.length; index += 1) {
      const job = trainingJobs[index]!;
      let refreshed = runtimeRefreshedJobs[index]!;
      const publication = publishModelFromSucceededTrainingJob(refreshed, nextModels, refreshedAt);
      if (publication) {
        refreshed = publication.job;
        nextModels = [
          publication.model,
          ...nextModels.filter((model) => model.modelId !== publication.model.modelId)
        ];
        await saveModelWithProjectResource(publication.model, filters);
      }
      if (trainingJobChanged(job, refreshed)) {
        await saveTrainingJobWithProjectResource(refreshed, filters);
      }
      refreshedTrainingJobs.push(refreshed);
    }
    return { trainingJobs: refreshedTrainingJobs, models: nextModels };
  }

  return {
    workspace,
    snapshot: async (filters) => {
      const [models, trainingJobs] = await Promise.all([store.listModels(filters, {maxItems: 1000}), store.listTrainingJobs(filters)]);
      // Keep this read separate from workspace(), whose native refresh may
      // publish a completed training output and update project resources.
      const matches = (binding: ModelStudioModelRecord["projectBinding"]) => !filters?.projectId || Boolean(binding
        && binding.projectId === filters.projectId
        && (!filters.resourceId || binding.resourceId === filters.resourceId)
        && (!filters.resourceType || binding.resourceType === filters.resourceType));
      return structuredClone({models: models.filter(model => matches(model.projectBinding)), trainingJobs: trainingJobs.filter(job => matches(job.projectBinding))});
    },
    runtime: async () => modelRuntimeDescriptor(options.runtimeEnv),
    createTrainingJob: async (request, filters) => {
      const now = (options.clock?.() ?? new Date()).toISOString();
      const jobId = options.jobIdFactory?.() ?? `train-${Date.now().toString(36)}`;
      const runtime = modelRuntimeDescriptor(options.runtimeEnv);
      const job = createModelStudioTrainingJobRecord(request, filters, { jobId, now, runtime });
      const runtimeDatasets = runtime.trainingExecutionSupported && runtime.executionMode === "training_worker"
        ? await resolveModelStudioRuntimeDatasets({
            job,
            projects: options.projects,
            access: filters
          })
        : undefined;
      if (options.persistence && options.projects && job.projectBinding) {
        await trainingJobProjectResourceWriteOperations(job, { ...options, ...filters });
      } else {
        await upsertTrainingJobProjectResource(job, { ...options, ...filters });
      }
      const submittedJob = await submitTrainingJobToRuntime(job, runtime, runtimeClient, now, runtimeDatasets);
      await saveTrainingJobWithProjectResource(submittedJob, filters);
      return {
        ok: true,
        kind: "model_studio_training_job",
        generatedAt: now,
        job: submittedJob,
        workspace: await workspace(filters)
      };
    },
    promoteModelVersion: async (modelId, versionId, request, filters) => {
      const now = (options.clock?.() ?? new Date()).toISOString();
      const scopedWorkspace = await workspace(filters);
      const model = scopedWorkspace.models.find((item) => item.modelId === modelId || item.projectBinding?.resourceId === modelId);
      if (!model) {
        throw new PlatformModelStudioError("model studio model not found", 404);
      }
      const version = model.versions.find((item) => item.versionId === versionId);
      if (!version) {
        throw new PlatformModelStudioError("model studio model version not found", 404);
      }
      assertPromotionBinding(model, request, filters);
      const expectedContractDigest = modelStudioVersionContractDigest(model, version);
      if (isCurrentPublishedVersion(model, version) && version.contractDigest === expectedContractDigest) {
        return {
          ok: true,
          kind: "model_studio_model_version_promotion",
          generatedAt: now,
          model,
          version,
          workspace: scopedWorkspace
        };
      }
      assertTrainingPromotionEvidence(model, version);

      const promotedVersion = withModelStudioVersionContract(model, {
        ...version,
        status: "published" as const
      });
      const promotedModel: ModelStudioModelRecord = {
        ...model,
        status: "published",
        updatedAt: now,
        latestVersionId: promotedVersion.versionId,
        versions: model.versions.map((item) => item.versionId === promotedVersion.versionId ? promotedVersion : item)
      };
      await saveModelWithProjectResource(promotedModel, filters);
      return {
        ok: true,
        kind: "model_studio_model_version_promotion",
        generatedAt: now,
        model: promotedModel,
        version: promotedVersion,
        workspace: await workspace(filters)
      };
    },
    startDirectDeployment: async (
      modelId: string,
      versionId: string,
      request: ModelStudioDirectDeploymentStartRequest,
      filters?: ModelStudioRequestContext
    ): Promise<ModelStudioDirectDeploymentResponse> => {
      const now = (options.clock?.() ?? new Date()).toISOString();
      const scopedWorkspace = await workspace(filters);
      const model = requireScopedModel(scopedWorkspace.models, modelId);
      const version = model.versions.find((item) => item.versionId === versionId);
      if (!version) throw new PlatformModelStudioError("model studio model version not found", 404);
      assertPromotionBinding(model, request, filters);
      const deployment = startDirectModelDeployment(model, version, request.actor ?? filters?.actor ?? "model-studio", now);
      const nextModel: ModelStudioModelRecord = {
        ...model,
        updatedAt: now,
        deployments: [
          deployment,
          ...(model.deployments ?? []).filter((item) => item.deploymentId !== deployment.deploymentId)
        ],
        consumers: [
          ...model.consumers.filter((consumer) => consumer.kind !== "live-inference"),
          { kind: "live-inference", name: `${model.name} main`, resourceId: deployment.deploymentId }
        ]
      };
      await saveModelWithProjectResource(nextModel, filters);
      return {
        ok: true,
        kind: "model_studio_direct_deployment",
        generatedAt: now,
        model: nextModel,
        deployment,
        workspace: await workspace(filters)
      };
    },
    publishDeploymentFunction: async (
      modelId: string,
      deploymentId: string,
      request: ModelStudioFunctionPublishRequest,
      filters?: ModelStudioRequestContext
    ): Promise<ModelStudioFunctionPublishResponse> => {
      const now = (options.clock?.() ?? new Date()).toISOString();
      const scopedWorkspace = await workspace(filters);
      const model = requireScopedModel(scopedWorkspace.models, modelId);
      assertPromotionBinding(model, {}, filters);
      const current = model.deployments?.find((item) => item.deploymentId === deploymentId);
      if (!current) throw new PlatformModelStudioError("model studio direct deployment not found", 404);
      const deployment = publishDirectDeploymentFunction(
        model,
        current,
        request,
        request.actor ?? filters?.actor ?? "model-studio",
        now
      );
      const nextModel: ModelStudioModelRecord = {
        ...model,
        updatedAt: now,
        deployments: (model.deployments ?? []).map((item) =>
          item.deploymentId === deployment.deploymentId ? deployment : item)
      };
      await saveModelWithProjectResource(nextModel, filters);
      return {
        ok: true,
        kind: "model_studio_function_publication",
        generatedAt: now,
        model: nextModel,
        deployment,
        function: deployment.function!,
        workspace: await workspace(filters)
      };
    },
    publishedFunctions: async (filters?: ModelStudioRequestContext): Promise<LogicFunctionDefinition[]> => {
      const scopedWorkspace = await workspace(filters);
      return scopedWorkspace.models.flatMap((model) =>
        (model.deployments ?? []).flatMap((deployment) => {
          const definition = directDeploymentFunctionDefinition(model, deployment);
          return definition ? [definition] : [];
        })
      );
    },
    runPublishedFunction: async (
      request: LogicFunctionRunRequest,
      definition: LogicFunctionDefinition,
      filters?: ModelStudioRequestContext
    ): Promise<LogicFunctionRunRecord> => {
      const scopedWorkspace = await workspace(filters);
      for (const model of scopedWorkspace.models) {
        const deployment = (model.deployments ?? []).find((item) =>
          item.function?.functionId === definition.id
        );
        if (deployment) {
          const runtime = modelRuntimeDescriptor(options.runtimeEnv);
          if (!runtime.liveInferenceSupported) {
            throw new PlatformModelStudioError("model live inference is not enabled for this runtime", 503);
          }
          return runDirectDeploymentFunction(deployment, definition, request, runtime.endpoint, runtimeClient);
        }
      }
      throw new PlatformModelStudioError("published model Function not found in project scope", 404);
    }
  };
}

function requireScopedModel(models: ModelStudioModelRecord[], modelId: string): ModelStudioModelRecord {
  const model = models.find((item) => item.modelId === modelId || item.projectBinding?.resourceId === modelId);
  if (!model) throw new PlatformModelStudioError("model studio model not found", 404);
  return model;
}

function isCurrentPublishedVersion(model: ModelStudioModelRecord, version: ModelStudioModelRecord["versions"][number]): boolean {
  const latestVersionId = model.latestVersionId ?? model.versions[0]?.versionId;
  return model.status === "published" && version.status === "published" && version.versionId === latestVersionId;
}

function assertPromotionBinding(
  model: ModelStudioModelRecord,
  request: ModelStudioModelVersionPromoteRequest,
  filters?: PlatformProjectContextFilters
): void {
  if (!filters?.projectId) {
    throw new PlatformModelStudioError("model studio model version promotion requires projectId", 400);
  }
  if (filters.resourceType && filters.resourceType !== MODEL_RESOURCE_TYPE) {
    throw new PlatformModelStudioError("model studio model version promotion requires resourceType model", 400);
  }
  if (model.projectBinding?.projectId && model.projectBinding.projectId !== filters.projectId) {
    throw new PlatformModelStudioError("model studio model version promotion project scope mismatch", 409);
  }
  if (filters.resourceId && model.projectBinding?.resourceId && model.projectBinding.resourceId !== filters.resourceId) {
    throw new PlatformModelStudioError("model studio model version promotion resource scope mismatch", 409);
  }
  if (!request.projectBinding) return;
  if (!model.projectBinding) {
    throw new PlatformModelStudioError("model studio model version promotion cannot accept a binding for an unbound model", 409);
  }
  if (
    request.projectBinding.projectId !== model.projectBinding.projectId ||
    request.projectBinding.resourceId !== model.projectBinding.resourceId ||
    request.projectBinding.resourceType !== MODEL_RESOURCE_TYPE
  ) {
    throw new PlatformModelStudioError("model studio model version promotion project binding must match the model resource", 409);
  }
}

function trainingJobChanged(
  before: ModelStudioWorkspaceResponse["trainingJobs"][number],
  after: ModelStudioWorkspaceResponse["trainingJobs"][number]
): boolean {
  return (
    before.status !== after.status ||
    before.runtimeJobRef !== after.runtimeJobRef ||
    before.runtimeArtifactUri !== after.runtimeArtifactUri ||
    before.runtimeArtifactDigest !== after.runtimeArtifactDigest ||
    JSON.stringify(before.runtimeDatasetEvidence) !== JSON.stringify(after.runtimeDatasetEvidence) ||
    before.outputModelId !== after.outputModelId ||
    before.outputVersionId !== after.outputVersionId ||
    before.updatedAt !== after.updatedAt ||
    before.diagnostics.join("\n") !== after.diagnostics.join("\n")
  );
}

function assertTrainingPromotionEvidence(
  model: ModelStudioModelRecord,
  version: ModelStudioModelRecord["versions"][number]
): void {
  if (!version.trainingJobId) return;
  if (!version.artifactDigest || !/^[a-f0-9]{64}$/.test(version.artifactDigest)) {
    throw new PlatformModelStudioError("model studio training-derived version promotion requires an immutable artifact digest", 409);
  }
  const input = version.datasetEvidence?.input;
  const evaluation = version.datasetEvidence?.evaluation;
  if (!input || !evaluation) {
    throw new PlatformModelStudioError("model studio training-derived version promotion requires independent evaluation Dataset evidence", 409);
  }
  if ((model.projectBinding?.projectId && input.projectId !== model.projectBinding.projectId)
    || input.projectId !== evaluation.projectId
    || (input.resourceId === evaluation.resourceId && input.fileId === evaluation.fileId)
    || input.sha256 === evaluation.sha256) {
    throw new PlatformModelStudioError("model studio training and evaluation Dataset evidence must be independent in the same project", 409);
  }
  if (!version.metrics.length || version.metrics.some((metric) => !Number.isFinite(metric.value))) {
    throw new PlatformModelStudioError("model studio training-derived version promotion requires finite independent evaluation metrics", 409);
  }
}
