import { createHash } from "node:crypto";
import type { ModelStudioDatasetReference, ModelStudioTrainingJobRecord } from "#shared";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../projects/platform_project_contract.js";
import { PlatformModelStudioError } from "./platform_model_studio_errors.js";

export const MODEL_STUDIO_RUNTIME_DATASET_MAX_BYTES = 16 * 1024 * 1024;

export interface ModelStudioRuntimeDatasetArtifact {
  kind: "project_dataset_release";
  projectId: string;
  resourceId: string;
  fileId: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  contentBase64: string;
}

export interface ModelStudioRuntimeDatasetReference extends ModelStudioDatasetReference {
  artifact?: ModelStudioRuntimeDatasetArtifact;
}

export interface ModelStudioRuntimeResolvedDatasets {
  inputDataset: ModelStudioRuntimeDatasetReference;
  evaluationDataset?: ModelStudioRuntimeDatasetReference;
}

export async function resolveModelStudioRuntimeDatasets(input: {
  job: ModelStudioTrainingJobRecord;
  projects?: PlatformProjectService;
  access?: PlatformProjectAccessOptions;
}): Promise<ModelStudioRuntimeResolvedDatasets> {
  const inputDataset = await resolveReference({
    reference: input.job.inputDataset,
    label: "inputDataset",
    projectId: input.job.projectBinding?.projectId,
    requiredColumns: [...input.job.featureColumns, input.job.targetColumn],
    projects: input.projects,
    access: input.access
  });
  const evaluationDataset = input.job.evaluationDataset
    ? await resolveReference({
        reference: input.job.evaluationDataset,
        label: "evaluationDataset",
        projectId: input.job.projectBinding?.projectId,
        requiredColumns: [...input.job.featureColumns, input.job.targetColumn],
        projects: input.projects,
        access: input.access
      })
    : undefined;
  return { inputDataset, ...(evaluationDataset ? { evaluationDataset } : {}) };
}

async function resolveReference(input: {
  reference: ModelStudioDatasetReference;
  label: string;
  projectId?: string;
  requiredColumns: string[];
  projects?: PlatformProjectService;
  access?: PlatformProjectAccessOptions;
}): Promise<ModelStudioRuntimeDatasetReference> {
  if (input.reference.resourceType !== "dataset") return input.reference;
  if (!input.projectId || input.reference.projectId !== input.projectId) {
    throw new PlatformModelStudioError(`model studio ${input.label} project Dataset must match the training-job project`, 409);
  }
  const resourceId = input.reference.resourceId?.trim();
  if (!resourceId || !input.projects?.getResource) {
    throw new PlatformModelStudioError(`model studio ${input.label} project Dataset service is unavailable`, 503);
  }
  const resource = (await input.projects.getResource(input.projectId, resourceId, input.access)).resource;
  if (resource.resourceType !== "dataset" || resource.status === "archived") {
    throw new PlatformModelStudioError(`model studio ${input.label} must reference an active project Dataset`, 409);
  }
  const listed = await input.projects.listResourceFiles(input.projectId, resourceId, {
    ...input.access,
    limit: 2
  });
  if (listed.page.nextCursor || listed.total !== 1 || listed.items.length !== 1) {
    throw new PlatformModelStudioError(
      `model studio ${input.label} project Dataset must contain exactly one immutable release file`,
      409
    );
  }
  const file = listed.items[0]!;
  if (file.sizeBytes > MODEL_STUDIO_RUNTIME_DATASET_MAX_BYTES) {
    throw new PlatformModelStudioError(
      `model studio ${input.label} release exceeds ${MODEL_STUDIO_RUNTIME_DATASET_MAX_BYTES} bytes`,
      413
    );
  }
  const content = await input.projects.readResourceFile(input.projectId, resourceId, file.fileId, input.access);
  const digest = createHash("sha256").update(content.content).digest("hex");
  if (digest !== file.sha256 || content.file.sha256 !== file.sha256 || content.content.byteLength !== file.sizeBytes) {
    throw new PlatformModelStudioError(`model studio ${input.label} release failed immutable file verification`, 409);
  }
  const header = csvHeader(content.content.toString("utf8"));
  const missing = Array.from(new Set(input.requiredColumns)).filter((column) => !header.includes(column));
  if (missing.length) {
    throw new PlatformModelStudioError(
      `model studio ${input.label} release is missing required columns: ${missing.join(", ")}`,
      409
    );
  }
  const declared = new Set(input.reference.schema.map((field) => field.id));
  const undeclared = input.requiredColumns.filter((column) => !declared.has(column));
  if (undeclared.length) {
    throw new PlatformModelStudioError(
      `model studio ${input.label} schema is missing required columns: ${undeclared.join(", ")}`,
      409
    );
  }
  return {
    ...input.reference,
    path: `project-dataset://${input.projectId}/${resourceId}/${file.fileId}`,
    artifact: {
      kind: "project_dataset_release",
      projectId: input.projectId,
      resourceId,
      fileId: file.fileId,
      fileName: file.fileName,
      sha256: file.sha256,
      sizeBytes: file.sizeBytes,
      contentBase64: content.content.toString("base64")
    }
  };
}

function csvHeader(csv: string): string[] {
  const firstLine = csv.split(/\r?\n/, 1)[0] ?? "";
  const columns: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < firstLine.length; index += 1) {
    const character = firstLine[index]!;
    if (character === '"') {
      if (quoted && firstLine[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      columns.push(value.trim());
      value = "";
    } else {
      value += character;
    }
  }
  columns.push(value.trim());
  if (quoted || columns.some((column) => !column) || new Set(columns).size !== columns.length) {
    throw new PlatformModelStudioError("model studio project Dataset has an invalid or duplicate CSV header", 409);
  }
  return columns;
}
