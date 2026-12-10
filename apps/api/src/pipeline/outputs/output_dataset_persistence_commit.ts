import { createHash } from "node:crypto";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import {
  pipelineDatasetManifestSha256,
  type PipelineDatasetOutputCommit
} from "../../platform/projects/files/platform_project_pipeline_dataset_output.js";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { PlatformPersistenceConflictError } from "../../core/persistence/platform_persistence_helpers.js";
import { DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME } from "../../platform/projects/files/platform_project_resource_file_persistence.js";
import { preparePipelineOutputDatasetWrite } from "./output_dataset_history.js";

type DatasetPlanInput = Parameters<typeof preparePipelineOutputDatasetWrite>[0];
type DatasetFileHead = { transactionId: string; committedAt: string };
export const DATASET_OUTPUT_TRANSACTION_PREFIX = "pipeline-dataset-output-";

export function datasetOutputDigest(value: unknown): string {
  const canonical = JSON.stringify(value, (_key, entry: unknown) =>
    entry !== null && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
      : entry);
  return createHash("sha256").update(canonical).digest("hex");
}

export function datasetOutputRowsDigest(rows: readonly string[][]): string {
  const hash = createHash("sha256");
  for (const row of rows) hash.update(`${JSON.stringify(row)}\n`);
  return hash.digest("hex");
}

export function datasetOutputNeedsHistory(artifact: PipelineDeploymentArtifact): boolean {
  const mode = artifact.outputContract?.writeMode;
  return !!mode && (mode !== "default" || (artifact.defaultWriteModeEvidence?.appendEligible === true
    && artifact.defaultWriteModeEvidence.deltaMaterialized === true));
}

export async function readDatasetFileHead(
  input: Pick<DatasetPlanInput, "projects" | "binding" | "resourceId" | "accessOptions" | "actor">
): Promise<DatasetFileHead | null> {
  if (!input.projects.listResourceFileBranches) {
    throw Object.assign(new Error("Pipeline Dataset output requires file head lookup"), { status: 503 });
  }
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await input.projects.listResourceFileBranches(input.binding.projectId, input.resourceId, {
      ...input.accessOptions, actor: input.actor, limit: 100, cursor
    });
    const head = page.items.find((branch) => branch.branchName === DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME);
    if (head?.transactionId && head.transactionCommittedAt && Number.isFinite(Date.parse(head.transactionCommittedAt))) {
      return { transactionId: head.transactionId, committedAt: head.transactionCommittedAt };
    }
    if (head) throw new PlatformPersistenceConflictError("Pipeline Dataset output has an unresolved file head");
    cursor = page.page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new PlatformPersistenceConflictError("Pipeline Dataset file head lookup did not advance");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return null;
}

async function readHeadManifest(input: DatasetPlanInput, head: DatasetFileHead): Promise<PlatformProjectResourceFileRecord[]> {
  const files: PlatformProjectResourceFileRecord[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await input.projects.listResourceFiles(input.binding.projectId, input.resourceId, {
      ...input.accessOptions, actor: input.actor, endTransactionId: head.transactionId, limit: 500, cursor
    });
    files.push(...page.items);
    cursor = page.page.nextCursor ?? undefined;
    if ((cursor && seen.has(cursor)) || files.length > 10_000) {
      throw new PlatformPersistenceConflictError("Pipeline Dataset file manifest cannot be verified within the scan budget");
    }
    if (cursor) seen.add(cursor);
  } while (cursor);
  return files;
}

export async function assertDatasetFileHead(
  input: DatasetPlanInput & { existing: PlatformProjectResourceRecord },
  head: DatasetFileHead | null,
  executionId: string
): Promise<void> {
  const { existing } = input;
  const output = existing.metadata?.pipelineOutput as {
    executionId?: string; fileTransactionId?: string; fileManifestSha256?: string; rowCount?: number;
  } | undefined;
  const expected = output?.fileTransactionId;
  if (output?.executionId === executionId) {
    throw new PlatformPersistenceConflictError("Pipeline Dataset execution already appears in metadata without a verified commit receipt");
  }
  if (expected && head?.transactionId === expected) return;
  if (head && expected && output?.fileManifestSha256 && head.transactionId.startsWith("project-file-compact-")) {
    const files = await readHeadManifest(input, head);
    if (files.length === existing.fileCount && pipelineDatasetManifestSha256(files) === output.fileManifestSha256) return;
  }
  if (head && !expected && output?.executionId && Number.isSafeInteger(output.rowCount)
    && !head.transactionId.startsWith(DATASET_OUTPUT_TRANSACTION_PREFIX)) {
    // The split writer advanced updatedAt at file publish and again after updating metadata.
    // Only an initial create put both at the same time in the old path.
    const resourceAt = Date.parse(existing.updatedAt);
    const fileAt = Date.parse(head.committedAt);
    if (fileAt <= resourceAt && fileAt === Date.parse(existing.createdAt)
      && head.transactionId.startsWith("project-file-snapshot-") && existing.fileCount === 1) return;
    const schema = existing.metadata?.tabularFileSchema as { fileName?: string; sizeBytes?: number; sha256?: string } | undefined;
    if (fileAt < resourceAt && schema?.sha256) {
      const files = await readHeadManifest(input, head);
      const matches = files.filter((file) =>
        file.fileName === schema.fileName && file.sha256 === schema.sha256 && file.sizeBytes === schema.sizeBytes);
      if (files.length === existing.fileCount && matches.length === 1 && Date.parse(matches[0]!.createdAt) === fileAt) return;
    }
  }
  throw new PlatformPersistenceConflictError("Pipeline Dataset file history and resource metadata cannot be reconciled");
}

export function datasetHistoryAtTransaction(projects: PlatformProjectService, transactionId: string): PlatformProjectService {
  const readFile = projects.readResourceFileAtTransaction?.bind(projects);
  if (!readFile) throw Object.assign(new Error("Pipeline Dataset output requires historical file reads"), { status: 503 });
  return {
    ...projects,
    listResourceFiles: (projectId, resourceId, options) =>
      projects.listResourceFiles(projectId, resourceId, { ...options, endTransactionId: transactionId }),
    readResourceFile: (projectId, resourceId, fileId, options = {}) =>
      readFile(projectId, resourceId, transactionId, fileId, options)
  };
}

export async function replayDatasetOutput(
  input: DatasetPlanInput,
  commit: PipelineDatasetOutputCommit,
  requestSha256: string
): Promise<PipelineDeploymentArtifact> {
  if (commit.requestSha256 !== requestSha256) {
    throw new PlatformPersistenceConflictError("Pipeline Dataset execution was already committed with different output inputs");
  }
  const rows = commit.previousTransactionId
    ? (await preparePipelineOutputDatasetWrite({
        ...input,
        projects: datasetHistoryAtTransaction(input.projects, commit.previousTransactionId),
        existing: {
          ...input.existing!,
          metadata: { pipelineOutput: { columns: commit.result.columns } }
        }
      })).artifact.rows
    : input.artifact.rows;
  if (rows.length !== commit.result.rowCount || datasetOutputRowsDigest(rows) !== commit.rowsSha256) {
    throw new PlatformPersistenceConflictError("Pipeline Dataset committed output rows cannot be verified");
  }
  return { ...commit.result, rows };
}
