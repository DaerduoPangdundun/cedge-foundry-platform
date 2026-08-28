import type {
  PipelineDeploymentArtifact,
  PipelinePreviewColumn,
  PipelineProjectBinding
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import {
  planPipelineOutputWrite,
  type PipelineOutputWritePlan
} from "./output_write_mode.js";
import { applyPipelineOutputExpectations } from "./output_expectations.js";
import { pipelineOutputFileRows } from "./output_file_format.js";

type OutputHistoryError = Error & { status?: number };

export const PIPELINE_OUTPUT_HISTORY_FILE_READ_CONCURRENCY = 8;

function historyError(message: string, status = 422): OutputHistoryError {
  const error = new Error(message) as OutputHistoryError;
  error.status = status;
  return error;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function previousColumns(resource: PlatformProjectResourceRecord): PipelinePreviewColumn[] {
  const pipelineOutput = record(resource.metadata?.pipelineOutput);
  const columns = pipelineOutput?.columns;
  return Array.isArray(columns)
    ? columns.filter((column): column is PipelinePreviewColumn => {
      const candidate = record(column);
      return typeof candidate?.key === "string"
        && typeof candidate.label === "string"
        && typeof candidate.type === "string";
    })
    : [];
}

function previousRowCount(resource: PlatformProjectResourceRecord): number {
  const pipelineOutput = record(resource.metadata?.pipelineOutput);
  return typeof pipelineOutput?.rowCount === "number" && Number.isFinite(pipelineOutput.rowCount)
    ? Math.max(0, pipelineOutput.rowCount)
    : 0;
}

function validateCompatibleColumns(
  artifact: PipelineDeploymentArtifact,
  resource: PlatformProjectResourceRecord
): void {
  const previous = previousColumns(resource);
  const current = artifact.columns;
  const compatible = previous.length === current.length && previous.every((column, index) =>
    column.key === current[index]?.key && column.type.toLowerCase() === current[index]?.type.toLowerCase());
  if (!compatible) {
    throw historyError(
      `pipeline output ${artifact.targetId} write mode ${artifact.outputContract?.writeMode} requires a compatible previous output schema`
    );
  }
}

async function activeOutputRows(input: {
  projects: PlatformProjectService;
  binding: PipelineProjectBinding;
  artifact: PipelineDeploymentArtifact;
  actor: string;
  accessOptions: PlatformProjectAccessOptions;
  dataBranchName: string;
}): Promise<string[][]> {
  const files = [];
  let cursor: string | undefined;
  do {
    const page = await input.projects.listResourceFiles(
      input.binding.projectId,
      input.artifact.datasetResourceId!,
      {
        ...input.accessOptions,
        actor: input.actor,
        limit: 100,
        ...(cursor ? { cursor } : {})
      }
    );
    files.push(...page.items);
    cursor = page.page.nextCursor ?? undefined;
  } while (cursor);

  const rowsByFile = await mapWithConcurrency(
    files,
    PIPELINE_OUTPUT_HISTORY_FILE_READ_CONCURRENCY,
    async (file) => {
      const content = await input.projects.readResourceFile(
        input.binding.projectId,
        input.artifact.datasetResourceId!,
        file.fileId,
        { ...input.accessOptions, actor: input.actor }
      );
      return pipelineOutputFileRows(content.content, file.fileName, input.artifact.columns);
    }
  );
  return rowsByFile.flat();
}

export async function preparePipelineOutputDatasetWrite(input: {
  projects: PlatformProjectService;
  binding: PipelineProjectBinding;
  artifact: PipelineDeploymentArtifact;
  existing: PlatformProjectResourceRecord | null;
  resourceId: string;
  actor: string;
  accessOptions: PlatformProjectAccessOptions;
  dataBranchName: string;
}): Promise<PipelineOutputWritePlan> {
  if (!input.existing || !input.artifact.outputContract) {
    return applyPipelineOutputExpectations(planPipelineOutputWrite(input.artifact, null));
  }
  const defaultAppend = input.artifact.outputContract.writeMode === "default"
    && input.artifact.defaultWriteModeEvidence?.appendEligible === true
    && input.artifact.defaultWriteModeEvidence.deltaMaterialized === true;
  if (input.artifact.outputContract.writeMode === "default" && !defaultAppend) {
    const plan = planPipelineOutputWrite(input.artifact, []);
    if (plan.artifact.outputContract?.writeResult) {
      plan.artifact.outputContract.writeResult.previousRowCount = previousRowCount(input.existing);
      plan.fileArtifact.outputContract = plan.artifact.outputContract;
    }
    return applyPipelineOutputExpectations(plan);
  }
  validateCompatibleColumns(input.artifact, input.existing);
  const artifact = { ...input.artifact, datasetResourceId: input.resourceId };
  const rows = await activeOutputRows({
    projects: input.projects,
    binding: input.binding,
    artifact,
    actor: input.actor,
    accessOptions: input.accessOptions,
    dataBranchName: input.dataBranchName
  });
  return applyPipelineOutputExpectations(planPipelineOutputWrite(input.artifact, rows));
}
