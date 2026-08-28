import type {
  ActionPreflightTrainingContractDefinition,
  ActionTypeDefinition
} from "#shared/actions";
import type {
  ModelStudioDatasetReference,
  ModelStudioTrainingJobRecord
} from "#shared/models";
import { MODEL_TRAINING_JOB_RESOURCE_TYPE } from "#shared/models";
import type { PlatformModelStudioService } from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

export interface ActionModelTrainingHandoffResult {
  ok: true;
  kind: "action_model_training_handoff";
  status: "created" | "already_created";
  projectId: string;
  actionTypeId: string;
  datasetReleaseVersion: string;
  job: ModelStudioTrainingJobRecord;
}

export class ActionModelTrainingHandoffError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function handoffActionModelTraining(input: {
  actionType: ActionTypeDefinition;
  projectId: string;
  actor: string;
  projects: PlatformProjectService;
  modelStudio: PlatformModelStudioService;
  access: PlatformProjectAccessOptions;
}): Promise<ActionModelTrainingHandoffResult> {
  const contract = input.actionType.preflight?.model?.training;
  const datasets = contract?.approvedLabelDataset?.derivedDatasets;
  const training = datasets?.modelStudioTraining;
  if (!contract || !datasets || !training) {
    throw new ActionModelTrainingHandoffError(
      `action type ${input.actionType.id} has no Model Studio training handoff contract`,
      422
    );
  }
  validateTrainingContract(contract, datasets);
  if (!input.projects.getResource) {
    throw new ActionModelTrainingHandoffError("project Dataset service is unavailable", 503);
  }

  const runtime = await input.modelStudio.runtime();
  if (
    runtime.status !== "configured"
    || runtime.executionMode !== "training_worker"
    || !runtime.trainingExecutionSupported
    || !runtime.defaultFrameworks.includes(training.framework)
  ) {
    throw new ActionModelTrainingHandoffError(
      `Model Studio has no verified ${training.framework} training worker`,
      409
    );
  }

  const [trainingDataset, evaluationDataset] = await Promise.all([
    verifiedDatasetRelease(
      input.projects,
      input.projectId,
      datasets.training.resourceId,
      datasets.training.fileName,
      input.access,
      "training"
    ),
    verifiedDatasetRelease(
      input.projects,
      input.projectId,
      datasets.evaluation.resourceId,
      datasets.evaluation.fileName,
      input.access,
      "evaluation"
    )
  ]);
  if (trainingDataset.sha256 === evaluationDataset.sha256) {
    throw new ActionModelTrainingHandoffError(
      "training and evaluation Dataset releases must have different immutable digests",
      409
    );
  }

  const schema = training.schema.map((field) => ({ ...field }));
  const inputDataset = datasetReference(
    input.projectId,
    datasets.training.resourceId,
    datasets.training.fileName,
    schema
  );
  const evaluationReference = datasetReference(
    input.projectId,
    datasets.evaluation.resourceId,
    datasets.evaluation.fileName,
    schema
  );
  const scope = {
    projectId: input.projectId,
    resourceId: training.resourceId,
    resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
    actor: input.actor,
    ...(input.access.actorGroups?.length ? { actorGroups: input.access.actorGroups } : {})
  };
  const workspace = await input.modelStudio.workspace(scope);
  const existing = workspace.trainingJobs.find((job) => job.projectBinding?.resourceId === training.resourceId);
  if (existing) {
    if (!sameTrainingContract(existing, contract, datasets, training)) {
      throw new ActionModelTrainingHandoffError(
        `Model Studio training resource ${training.resourceId} is already bound to a different contract`,
        409
      );
    }
    return result("already_created", input, datasets.version, existing);
  }

  const created = await input.modelStudio.createTrainingJob({
    name: training.name,
    taskType: training.taskType,
    framework: training.framework,
    inputDataset,
    evaluationDataset: evaluationReference,
    targetColumn: contract.labelPropertyId,
    featureColumns: [...datasets.featurePropertyIds],
    trainSplit: training.trainSplit,
    validationSplit: training.validationSplit,
    projectBinding: {
      projectId: input.projectId,
      resourceId: training.resourceId,
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: training.name
    },
    actor: input.actor
  }, scope);
  return result("created", input, datasets.version, created.job);
}

function validateTrainingContract(
  contract: ActionPreflightTrainingContractDefinition,
  datasets: NonNullable<NonNullable<ActionPreflightTrainingContractDefinition["approvedLabelDataset"]>["derivedDatasets"]>
): void {
  const training = datasets.modelStudioTraining!;
  const schemaIds = training.schema.map((field) => field.id);
  if (new Set(schemaIds).size !== schemaIds.length) {
    throw new ActionModelTrainingHandoffError("Model Studio handoff schema contains duplicate fields", 422);
  }
  const required = [contract.labelPropertyId, ...datasets.featurePropertyIds];
  const missing = required.filter((fieldId) => !schemaIds.includes(fieldId));
  if (missing.length) {
    throw new ActionModelTrainingHandoffError(
      `Model Studio handoff schema is missing required fields: ${missing.join(", ")}`,
      422
    );
  }
  if (datasets.training.resourceId === datasets.evaluation.resourceId) {
    throw new ActionModelTrainingHandoffError("training and evaluation Dataset resources must be independent", 422);
  }
}

async function verifiedDatasetRelease(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  fileName: string,
  access: PlatformProjectAccessOptions,
  label: "training" | "evaluation"
) {
  const resource = (await projects.getResource!(projectId, resourceId, access)).resource;
  if (resource.resourceType !== "dataset" || resource.status !== "active") {
    throw new ActionModelTrainingHandoffError(`${label} resource must be an active project Dataset`, 409);
  }
  const files = await projects.listResourceFiles(projectId, resourceId, { ...access, limit: 2 });
  if (files.page.nextCursor || files.total !== 1 || files.items.length !== 1) {
    throw new ActionModelTrainingHandoffError(
      `${label} Dataset must contain exactly one immutable release file before training handoff`,
      409
    );
  }
  const file = files.items[0]!;
  if (file.fileName !== fileName || file.sizeBytes <= 0 || !/^[a-f0-9]{64}$/i.test(file.sha256)) {
    throw new ActionModelTrainingHandoffError(`${label} Dataset release metadata does not match the Action contract`, 409);
  }
  return file;
}

function datasetReference(
  projectId: string,
  resourceId: string,
  fileName: string,
  schema: ModelStudioDatasetReference["schema"]
): ModelStudioDatasetReference {
  return {
    datasetId: `project-resource:${projectId}:${resourceId}`,
    sourceId: resourceId,
    projectId,
    resourceId,
    resourceType: "dataset",
    name: fileName,
    path: `project-dataset://${projectId}/${resourceId}`,
    schema
  };
}

function sameTrainingContract(
  job: ModelStudioTrainingJobRecord,
  contract: ActionPreflightTrainingContractDefinition,
  datasets: NonNullable<NonNullable<ActionPreflightTrainingContractDefinition["approvedLabelDataset"]>["derivedDatasets"]>,
  training: NonNullable<typeof datasets.modelStudioTraining>
): boolean {
  return job.name === training.name
    && job.taskType === training.taskType
    && job.framework === training.framework
    && job.targetColumn === contract.labelPropertyId
    && JSON.stringify(job.featureColumns) === JSON.stringify(datasets.featurePropertyIds)
    && job.inputDataset.resourceId === datasets.training.resourceId
    && job.evaluationDataset?.resourceId === datasets.evaluation.resourceId
    && JSON.stringify(job.inputDataset.schema) === JSON.stringify(training.schema)
    && JSON.stringify(job.evaluationDataset?.schema) === JSON.stringify(training.schema)
    && job.trainSplit === training.trainSplit
    && job.validationSplit === training.validationSplit;
}

function result(
  status: ActionModelTrainingHandoffResult["status"],
  input: Pick<Parameters<typeof handoffActionModelTraining>[0], "actionType" | "projectId">,
  datasetReleaseVersion: string,
  job: ModelStudioTrainingJobRecord
): ActionModelTrainingHandoffResult {
  return {
    ok: true,
    kind: "action_model_training_handoff",
    status,
    projectId: input.projectId,
    actionTypeId: input.actionType.id,
    datasetReleaseVersion,
    job
  };
}
