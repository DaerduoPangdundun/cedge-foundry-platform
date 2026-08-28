import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type {
  ModelStudioRuntimeDescriptor,
  ModelStudioTrainingJobCreateRequest,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared/models";
import type { PlatformModelStudioService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  ActionModelTrainingHandoffError,
  handoffActionModelTraining
} from "./action_model_training_handoff.js";

describe("Action Model Studio training handoff", () => {
  it("fails closed before Dataset access when no verified training worker is enabled", async () => {
    let datasetReads = 0;
    await assert.rejects(
      handoffActionModelTraining({
        actionType: action(),
        projectId: "project-one",
        actor: "approver-one",
        projects: projects(() => { datasetReads += 1; return []; }),
        modelStudio: modelStudio(scaffoldRuntime()),
        access: { actor: "approver-one", actorGroups: ["approvers"] }
      }),
      (error: unknown) => error instanceof ActionModelTrainingHandoffError
        && error.status === 409
        && /verified sklearn training worker/.test(error.message)
    );
    assert.equal(datasetReads, 0);
  });

  it("does not create a training job from an empty Dataset release", async () => {
    const service = modelStudio(workerRuntime());
    await assert.rejects(
      handoffActionModelTraining({
        actionType: action(),
        projectId: "project-one",
        actor: "approver-one",
        projects: projects(() => []),
        modelStudio: service,
        access: { actor: "approver-one", actorGroups: ["approvers"] }
      }),
      (error: unknown) => error instanceof ActionModelTrainingHandoffError
        && error.status === 409
        && /exactly one immutable release/.test(error.message)
    );
    assert.equal(service.created.length, 0);
  });

  it("creates one configuration-bound training job and reuses it idempotently", async () => {
    const service = modelStudio(workerRuntime());
    const projectService = projects((resourceId) => [{
      fileId: `${resourceId}.csv`,
      fileName: resourceId === "training-v1" ? "training.csv" : "evaluation.csv",
      mimeType: "text/csv",
      sizeBytes: 128,
      sha256: resourceId === "training-v1" ? "a".repeat(64) : "b".repeat(64)
    }]);
    const input = {
      actionType: action(),
      projectId: "project-one",
      actor: "approver-one",
      projects: projectService,
      modelStudio: service,
      access: { actor: "approver-one", actorGroups: ["approvers"] }
    };

    const created = await handoffActionModelTraining(input);
    const retried = await handoffActionModelTraining(input);

    assert.equal(created.status, "created");
    assert.equal(retried.status, "already_created");
    assert.equal(service.created.length, 1);
    assert.equal(service.created[0]?.request.inputDataset.resourceId, "training-v1");
    assert.equal(service.created[0]?.request.evaluationDataset?.resourceId, "evaluation-v1");
    assert.deepEqual(service.created[0]?.request.featureColumns, ["portId"]);
    assert.equal(service.created[0]?.request.targetColumn, "readinessStatus");
    assert.equal(service.created[0]?.filters.resourceId, "training-job-v1");
  });
});

function action(): ActionTypeDefinition {
  return {
    id: "test.action",
    version: "1.0.0",
    title: "Test action",
    description: "Test",
    operation: "test.action",
    objectTypes: ["PortCall"],
    ontology: { primaryObjectType: "PortCall", affectedObjectTypes: ["PortCall"], effectObjectTypes: [] },
    riskLevel: "high",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_WRITES",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: [],
    preflight: {
      id: "test-policy",
      version: "1.0.0",
      objectParameterId: "portCall",
      evidencePropertyIds: ["portId"],
      model: {
        required: true,
        training: {
          labelObjectTypeId: "PortCallReadinessLabel",
          labelPropertyId: "readinessStatus",
          labelContractVersion: "labels@1.0.0",
          allowedLabelValues: ["ready", "not_ready"],
          labelIdPropertyId: "labelId",
          sourceObjectIdPropertyId: "sourceObjectId",
          contractVersionPropertyId: "contractVersion",
          workflowStatusPropertyId: "workflowStatus",
          approvedWorkflowStatus: "approved",
          proposerPropertyId: "proposedBy",
          reviewerPropertyId: "reviewedBy",
          evidenceDigestPropertyId: "evidenceDigest",
          evidenceSnapshotPropertyId: "evidenceSnapshot",
          sourceObjectUpdatedAtPropertyId: "sourceObjectUpdatedAt",
          reviewedAtPropertyId: "reviewedAt",
          approvedLabelDataset: {
            resourceId: "raw-labels",
            fileName: "raw.csv",
            format: "csv",
            derivedDatasets: {
              version: "model-data@1.0.0",
              partitionStrategy: "stratified_source_object_hash",
              partitionSalt: "test",
              featurePropertyIds: ["portId"],
              evaluationPercent: 20,
              minimumRecordsPerLabelPerPartition: 1,
              training: { resourceId: "training-v1", fileName: "training.csv", format: "csv" },
              evaluation: { resourceId: "evaluation-v1", fileName: "evaluation.csv", format: "csv" },
              modelStudioTraining: {
                resourceId: "training-job-v1",
                name: "Readiness training v1",
                taskType: "classification",
                framework: "sklearn",
                trainSplit: 0.8,
                validationSplit: 0.2,
                schema: [
                  { id: "portId", label: "Port ID", type: "string", required: true },
                  { id: "readinessStatus", label: "Readiness", type: "string", required: true }
                ]
              }
            }
          },
          minimumLabeledRecords: 4,
          minimumDistinctLabelValues: 2
        }
      }
    }
  };
}

function projects(files: (resourceId: string) => unknown[]): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: new Date().toISOString(),
      resource: {
        resourceId,
        projectId,
        name: resourceId,
        kind: "file",
        resourceType: "dataset",
        status: "active",
        icon: "dataset",
        createdAt: "2026-07-22T00:00:00.000Z",
        createdBy: "test",
        updatedAt: "2026-07-22T00:00:00.000Z",
        updatedBy: "test",
        tags: []
      }
    }),
    listResourceFiles: async (_projectId: string, resourceId: string) => {
      const listed = files(resourceId);
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: new Date().toISOString(),
    total: listed.length,
    items: listed,
    page: { limit: 500, nextCursor: null }
} as never;
    }
  } as unknown as PlatformProjectService;
}

function scaffoldRuntime(): ModelStudioRuntimeDescriptor {
  return {
    status: "not_configured",
    isolation: "external_worker",
    executionMode: "acceptance_scaffold",
    trainingExecutionSupported: false,
    defaultFrameworks: ["sklearn"],
    artifactRoot: "memory://test",
    diagnostics: []
  };
}

function workerRuntime(): ModelStudioRuntimeDescriptor {
  return {
    ...scaffoldRuntime(),
    status: "configured",
    endpoint: "http://runtime.test",
    executionMode: "training_worker",
    trainingExecutionSupported: true
  };
}

function modelStudio(runtime: ModelStudioRuntimeDescriptor): PlatformModelStudioService & {
  created: Array<{ request: ModelStudioTrainingJobCreateRequest; filters: { resourceId?: string } }>;
} {
  const created: Array<{ request: ModelStudioTrainingJobCreateRequest; filters: { resourceId?: string } }> = [];
  const jobs: ModelStudioTrainingJobRecord[] = [];
  const workspace = (): ModelStudioWorkspaceResponse => ({
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: new Date().toISOString(),
    runtime,
    summary: {
      models: 0,
      publishedModels: 0,
      trainingJobs: jobs.length,
      runningJobs: jobs.filter((job) => job.status === "running").length,
      failedJobs: jobs.filter((job) => job.status === "failed").length
    },
    models: [],
    trainingJobs: [...jobs],
    nextActions: []
  });
  return {
    created,
    runtime: async () => runtime,
    workspace: async () => workspace(),
    createTrainingJob: async (request, filters = {}) => {
      created.push({ request, filters: { ...(filters.resourceId ? { resourceId: filters.resourceId } : {}) } });
      const now = "2026-07-22T00:00:00.000Z";
      const job: ModelStudioTrainingJobRecord = {
        jobId: "job-one",
        name: request.name!,
        status: "running",
        taskType: request.taskType!,
        framework: request.framework!,
        createdAt: now,
        updatedAt: now,
        createdBy: request.actor!,
        projectBinding: request.projectBinding,
        inputDataset: request.inputDataset as ModelStudioTrainingJobRecord["inputDataset"],
        evaluationDataset: request.evaluationDataset as ModelStudioTrainingJobRecord["evaluationDataset"],
        targetColumn: request.targetColumn!,
        featureColumns: request.featureColumns!,
        trainSplit: request.trainSplit!,
        validationSplit: request.validationSplit!,
        metrics: [],
        diagnostics: []
      };
      jobs.push(job);
      return {
        ok: true,
        kind: "model_studio_training_job",
        generatedAt: now,
        job,
        workspace: workspace()
      };
    },
    promoteModelVersion: async () => { throw new Error("not implemented"); }
  };
}
