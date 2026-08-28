import { describe, expect, it } from "vitest";
import {
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  type ModelStudioModelRecord,
  type ModelStudioTrainingJobRecord
} from "#shared";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  hasModelStudioProjectScope,
  modelStudioBindingFromSelection,
  modelStudioModelVersionPromotePath,
  modelStudioPath,
  modelStudioTrainingBindingForCreate,
  selectedModelForSelection
} from "./modelStudioScope";

const projectContext: FileExplorerRecord = {
  id: "project-1",
  kind: "project",
  name: "Project One",
  portfolio: "Manufacturing",
  role: "owner",
  icon: "folder-close"
};

function projectResourceSelection(resourceType: string, resourceId: string, resourceName: string): Selection {
  return {
    type: "projectNewResource",
    id: resourceId,
    payload: {
      projectId: projectContext.id,
      resourceId,
      resourceType,
      resourceName
    }
  };
}

function foreignModelSelection(): Selection {
  return {
    type: "model",
    id: "model-foreign",
    payload: {
      projectBinding: {
        projectId: "project-foreign",
        resourceId: "model-foreign",
        resourceType: MODEL_RESOURCE_TYPE,
        resourceName: "Foreign model"
      }
    }
  };
}

function makeTrainingJob(overrides: Partial<ModelStudioTrainingJobRecord> = {}): ModelStudioTrainingJobRecord {
  return {
    jobId: "job-1",
    name: "Yield training",
    status: "succeeded",
    taskType: "regression",
    framework: "sklearn",
    createdAt: "2026-04-29T12:00:00.000Z",
    updatedAt: "2026-04-29T13:00:00.000Z",
    createdBy: "tester",
    inputDataset: {
      datasetId: "dataset-1",
      name: "train",
      path: "/train",
      schema: []
    },
    targetColumn: "yield",
    featureColumns: ["humidity"],
    trainSplit: 0.8,
    validationSplit: 0.2,
    metrics: [],
    outputModelId: "model-1",
    outputVersionId: "version-1",
    diagnostics: [],
    ...overrides
  };
}

function makeModel(overrides: Partial<ModelStudioModelRecord> = {}): ModelStudioModelRecord {
  return {
    modelId: "model-1",
    name: "Yield model",
    status: "published",
    taskType: "regression",
    createdAt: "2026-04-29T12:00:00.000Z",
    updatedAt: "2026-04-29T13:00:00.000Z",
    createdBy: "tester",
    latestVersionId: "version-1",
    versions: [{
      versionId: "version-1",
      modelId: "model-1",
      status: "published",
      framework: "sklearn",
      createdAt: "2026-04-29T13:00:00.000Z",
      createdBy: "tester",
      artifactUri: "model://version-1",
      adapter: {
        kind: "sklearn",
        entrypoint: "predict"
      },
      inputSchema: [],
      outputSchema: [],
      metrics: [],
      trainingJobId: "job-resource-1"
    }],
    consumers: [],
    ...overrides
  };
}

describe("modelStudioScope", () => {
  it("requires a project scope before loading the model studio workspace", () => {
    expect(hasModelStudioProjectScope(null, null)).toBe(false);
    expect(hasModelStudioProjectScope(projectContext, null)).toBe(true);
  });

  it("derives resource-scoped API paths from generic project resource selections", () => {
    const selection = projectResourceSelection(MODEL_TRAINING_JOB_RESOURCE_TYPE, "job-resource-1", "Yield training");

    expect(modelStudioBindingFromSelection(selection, projectContext)).toEqual({
      projectId: "project-1",
      resourceId: "job-resource-1",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: "Yield training"
    });
    expect(modelStudioPath(projectContext, selection)).toBe(
      "/api/model-studio?projectId=project-1&resourceId=job-resource-1&resourceType=model-training-job"
    );
  });

  it("reuses a selected model-training-job resource when creating the training job record", () => {
    const selection = projectResourceSelection(MODEL_TRAINING_JOB_RESOURCE_TYPE, "job-resource-1", "Yield training");

    expect(modelStudioTrainingBindingForCreate(projectContext, selection, "Fallback name")).toEqual({
      projectId: "project-1",
      resourceId: "job-resource-1",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: "Yield training"
    });
  });

  it("maps selected model and training resources back to the active model", () => {
    const model = makeModel();
    const trainingJob = makeTrainingJob({
      jobId: "job-resource-1",
      projectBinding: {
        projectId: "project-1",
        resourceId: "job-resource-1",
        resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
        resourceName: "Yield training"
      }
    });

    expect(selectedModelForSelection([model], [trainingJob], projectResourceSelection(MODEL_TRAINING_JOB_RESOURCE_TYPE, "job-resource-1", "Yield training"), projectContext)?.modelId).toBe("model-1");
    expect(selectedModelForSelection([model], [trainingJob], projectResourceSelection(MODEL_RESOURCE_TYPE, "model-1", "Yield model"), projectContext)?.modelId).toBe("model-1");
  });

  it("builds a model resource-scoped promotion path for the selected version", () => {
    const model = makeModel({
      projectBinding: {
        projectId: "project-1",
        resourceId: "model-1",
        resourceType: MODEL_RESOURCE_TYPE,
        resourceName: "Yield model"
      }
    });

    expect(modelStudioModelVersionPromotePath(model, model.versions[0]!, projectContext, null)).toBe(
      "/api/model-studio/models/model-1/versions/version-1/promote?projectId=project-1&resourceId=model-1&resourceType=model"
    );
  });

  it("does not rebind a selection from another project into the current Model Studio scope", () => {
    const selection = foreignModelSelection();

    expect(modelStudioBindingFromSelection(selection, projectContext)).toBeNull();
    expect(modelStudioPath(projectContext, selection)).toBe("/api/model-studio?projectId=project-1");
    expect(modelStudioTrainingBindingForCreate(projectContext, selection, "Fallback name")?.projectId).toBe("project-1");
    expect(selectedModelForSelection([
      makeModel({
        modelId: "model-foreign",
        projectBinding: {
          projectId: "project-1",
          resourceId: "model-foreign",
          resourceType: MODEL_RESOURCE_TYPE,
          resourceName: "Local model with colliding id"
        }
      })
    ], [], selection, projectContext)).toBeNull();
  });
});
