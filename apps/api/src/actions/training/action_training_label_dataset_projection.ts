import { createHash } from "node:crypto";
import type { ActionPreflightTrainingContractDefinition, ActionTypeDefinition } from "#shared/actions";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { PlatformPersistenceAdvisoryLockTimeoutError } from "../../core/persistence/platform_persistence_advisory_lock.js";
import { actionTrainingLabelRecordFromApproval } from "./action_training_label_approvals.js";
import { partitionActionTrainingLabels } from "./action_training_label_partitions.js";

const ACTION_TRAINING_DATASET_FILE_PAGE_LIMIT = 500;
const ACTION_TRAINING_DATASET_MAX_FILES = 10_000;
const ACTION_TRAINING_DATASET_MAX_FILE_PAGES = 1_000;

export class ActionTrainingLabelDatasetProjectionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface ActionTrainingLabelDatasetProjectionResult {
  ok: true;
  kind: "action_training_label_dataset_projection";
  status: "empty" | "already_published" | "published";
  projectId: string;
  actionTypeId: string;
  resourceId: string;
  recordCount: number;
  digest: string;
  fileName?: string;
  fileNames?: string[];
  transactionId?: string;
}

export interface ActionTrainingLabelDerivedDatasetProjectionResult {
  ok: true;
  kind: "action_training_label_derived_dataset_projection";
  status: "empty" | "not_ready" | "already_published" | "published";
  projectId: string;
  actionTypeId: string;
  version: string;
  training: { resourceId: string; recordCount: number; transactionId?: string };
  evaluation: { resourceId: string; recordCount: number; transactionId?: string };
  blockers: string[];
}

export async function projectApprovedActionTrainingLabels(input: {
  actionType: ActionTypeDefinition;
  projectId: string;
  approvals: ControlPanelApprovalRecord[];
  projects: PlatformProjectService;
  access: PlatformProjectAccessOptions;
}): Promise<ActionTrainingLabelDatasetProjectionResult> {
  return withTrainingDatasetProjectionLock(input, "approved-labels", () =>
    projectApprovedActionTrainingLabelsLocked(input)
  );
}

async function projectApprovedActionTrainingLabelsLocked(input: {
  actionType: ActionTypeDefinition;
  projectId: string;
  approvals: ControlPanelApprovalRecord[];
  projects: PlatformProjectService;
  access: PlatformProjectAccessOptions;
}): Promise<ActionTrainingLabelDatasetProjectionResult> {
  const contract = input.actionType.preflight?.model?.training;
  const binding = contract?.approvedLabelDataset;
  if (!contract || !binding) {
    throw new ActionTrainingLabelDatasetProjectionError(
      `action type ${input.actionType.id} has no approved-label Dataset binding`,
      422
    );
  }
  if (!input.projects.getResource || !input.projects.appendResourceFiles) {
    throw new ActionTrainingLabelDatasetProjectionError("project Dataset read/write service is unavailable", 503);
  }
  const resource = (await input.projects.getResource(input.projectId, binding.resourceId, input.access)).resource;
  if (resource.resourceType !== "dataset" || resource.status === "archived") {
    throw new ActionTrainingLabelDatasetProjectionError(
      `approved-label resource ${binding.resourceId} must be an active dataset`,
      409
    );
  }
  const records = input.approvals
    .map((approval) => actionTrainingLabelRecordFromApproval(input.actionType, input.projectId, approval))
    .filter((record): record is NonNullable<typeof record> => Boolean(record))
    .sort((left, right) => left.objectId.localeCompare(right.objectId));
  const csv = trainingLabelCsv(input.actionType, records.map((record) => record.properties));
  const digest = createHash("sha256").update(csv).digest("hex");
  const base = {
    ok: true as const,
    kind: "action_training_label_dataset_projection" as const,
    projectId: input.projectId,
    actionTypeId: input.actionType.id,
    resourceId: binding.resourceId,
    recordCount: records.length,
    digest
  };
  if (!records.length) return { ...base, status: "empty" };

  const existingFiles = await listAllDatasetFiles(input.projects, input.projectId, binding.resourceId, input.access);
  const existingDigests = new Set(existingFiles.map((file) => file.sha256));
  const unpublished = records
    .map((record) => {
      const recordCsv = trainingLabelCsv(input.actionType, [record.properties]);
      const recordDigest = createHash("sha256").update(recordCsv).digest("hex");
      return {
        digest: recordDigest,
        fileName: datasetRecordFileName(binding.fileName, record.objectId, recordDigest),
        contentBase64: Buffer.from(recordCsv, "utf8").toString("base64")
      };
    })
    .filter((record) => !existingDigests.has(record.digest));
  if (!unpublished.length) {
    return { ...base, status: "already_published" };
  }

  const written = await input.projects.appendResourceFiles(input.projectId, binding.resourceId, {
    ...input.access,
    files: unpublished.map((record) => ({
      fileName: record.fileName,
      mimeType: "text/csv; charset=utf-8",
      contentBase64: record.contentBase64
    }))
  });
  return {
    ...base,
    status: "published",
    fileName: unpublished[0]?.fileName,
    fileNames: unpublished.map((record) => record.fileName),
    transactionId: written.activeView.transactionId
  };
}

export async function projectApprovedActionTrainingLabelDerivedDatasets(input: {
  actionType: ActionTypeDefinition;
  projectId: string;
  approvals: ControlPanelApprovalRecord[];
  projects: PlatformProjectService;
  access: PlatformProjectAccessOptions;
}): Promise<ActionTrainingLabelDerivedDatasetProjectionResult> {
  return withTrainingDatasetProjectionLock(input, "derived-model-release", () =>
    projectApprovedActionTrainingLabelDerivedDatasetsLocked(input)
  );
}

async function projectApprovedActionTrainingLabelDerivedDatasetsLocked(input: {
  actionType: ActionTypeDefinition;
  projectId: string;
  approvals: ControlPanelApprovalRecord[];
  projects: PlatformProjectService;
  access: PlatformProjectAccessOptions;
}): Promise<ActionTrainingLabelDerivedDatasetProjectionResult> {
  const contract = input.actionType.preflight?.model?.training;
  const rawBinding = contract?.approvedLabelDataset;
  const binding = rawBinding?.derivedDatasets;
  if (!contract || !rawBinding || !binding) {
    throw new ActionTrainingLabelDatasetProjectionError(
      `action type ${input.actionType.id} has no derived training/evaluation Dataset binding`,
      422
    );
  }
  if (!input.projects.getResource || !input.projects.appendResourceFiles) {
    throw new ActionTrainingLabelDatasetProjectionError("project Dataset read/write service is unavailable", 503);
  }
  const [rawResource, trainingResource, evaluationResource] = await Promise.all([
    input.projects.getResource(input.projectId, rawBinding.resourceId, input.access),
    input.projects.getResource(input.projectId, binding.training.resourceId, input.access),
    input.projects.getResource(input.projectId, binding.evaluation.resourceId, input.access)
  ]);
  for (const resource of [rawResource.resource, trainingResource.resource, evaluationResource.resource]) {
    if (resource.resourceType !== "dataset" || resource.status === "archived") {
      throw new ActionTrainingLabelDatasetProjectionError(
        `derived-label resource ${resource.resourceId} must be an active dataset`,
        409
      );
    }
  }

  const records = input.approvals
    .map((approval) => actionTrainingLabelRecordFromApproval(input.actionType, input.projectId, approval))
    .filter((record): record is NonNullable<typeof record> => Boolean(record));
  const base = (status: ActionTrainingLabelDerivedDatasetProjectionResult["status"], blockers: string[], trainingCount = 0, evaluationCount = 0) => ({
    ok: true as const,
    kind: "action_training_label_derived_dataset_projection" as const,
    status,
    projectId: input.projectId,
    actionTypeId: input.actionType.id,
    version: binding.version,
    training: { resourceId: binding.training.resourceId, recordCount: trainingCount },
    evaluation: { resourceId: binding.evaluation.resourceId, recordCount: evaluationCount },
    blockers
  });
  if (!records.length) return base("empty", ["approved_labels"]);

  const rawFiles = await listAllDatasetFiles(input.projects, input.projectId, rawBinding.resourceId, input.access);
  const rawDigests = new Set(rawFiles.map((file) => file.sha256));
  const missingRawRecords = records.filter((record) => {
    const csv = trainingLabelCsv(input.actionType, [record.properties]);
    return !rawDigests.has(createHash("sha256").update(csv).digest("hex"));
  });
  if (missingRawRecords.length) {
    return base("not_ready", [`approved_label_dataset_projection:${missingRawRecords.length}`]);
  }

  const partitions = partitionActionTrainingLabels(records, contract, binding);
  if (partitions.blockers.length) {
    return base("not_ready", partitions.blockers, partitions.training.length, partitions.evaluation.length);
  }
  const [trainingFiles, evaluationFiles] = await Promise.all([
    listAllDatasetFiles(input.projects, input.projectId, binding.training.resourceId, input.access),
    listAllDatasetFiles(input.projects, input.projectId, binding.evaluation.resourceId, input.access)
  ]);
  const writePartition = async (
    partition: "training" | "evaluation",
    partitionBinding: typeof binding.training,
    partitionRecords: typeof records,
    existingFiles: Awaited<ReturnType<PlatformProjectService["listResourceFiles"]>>["items"]
  ) => {
    const csv = modelDatasetCsv(input.actionType, partitionRecords, binding, partition);
    const digest = createHash("sha256").update(csv).digest("hex");
    if (existingFiles.length) {
      if (existingFiles.length === 1 && existingFiles[0]?.sha256 === digest) return undefined;
      throw new ActionTrainingLabelDatasetProjectionError(
        `immutable ${binding.version} ${partition} Dataset release already contains different inputs; publish a new release version`,
        409
      );
    }
    const written = await input.projects.appendResourceFiles!(input.projectId, partitionBinding.resourceId, {
      ...input.access,
      files: [{
        fileName: partitionBinding.fileName,
        mimeType: "text/csv; charset=utf-8",
        contentBase64: Buffer.from(csv, "utf8").toString("base64")
      }]
    });
    return written.activeView.transactionId;
  };
  const trainingTransactionId = await writePartition(
    "training",
    binding.training,
    partitions.training,
    trainingFiles
  );
  const evaluationTransactionId = await writePartition(
    "evaluation",
    binding.evaluation,
    partitions.evaluation,
    evaluationFiles
  );
  return {
    ...base(
      trainingTransactionId || evaluationTransactionId ? "published" : "already_published",
      [],
      partitions.training.length,
      partitions.evaluation.length
    ),
    training: {
      resourceId: binding.training.resourceId,
      recordCount: partitions.training.length,
      ...(trainingTransactionId ? { transactionId: trainingTransactionId } : {})
    },
    evaluation: {
      resourceId: binding.evaluation.resourceId,
      recordCount: partitions.evaluation.length,
      ...(evaluationTransactionId ? { transactionId: evaluationTransactionId } : {})
    }
  };
}

async function withTrainingDatasetProjectionLock<T>(
  input: {
    actionType: ActionTypeDefinition;
    projectId: string;
    projects: PlatformProjectService;
    access: PlatformProjectAccessOptions;
  },
  kind: "approved-labels" | "derived-model-release",
  task: () => Promise<T>
): Promise<T> {
  if (!input.projects.withResourceReleaseLock) {
    throw new ActionTrainingLabelDatasetProjectionError(
      "project Dataset release lock is unavailable",
      503
    );
  }
  const contract = input.actionType.preflight?.model?.training;
  const binding = contract?.approvedLabelDataset;
  const derived = binding?.derivedDatasets;
  const identity = kind === "approved-labels"
    ? [input.actionType.id, contract?.labelContractVersion, binding?.resourceId]
    : [
        input.actionType.id,
        contract?.labelContractVersion,
        derived?.version,
        derived?.training.resourceId,
        derived?.evaluation.resourceId
      ];
  const releaseId = `action-training-${kind}-${createHash("sha256")
    .update(identity.map((value) => value ?? "").join("\0"))
    .digest("hex")
    .slice(0, 32)}`;
  try {
    return await input.projects.withResourceReleaseLock(
      input.projectId,
      releaseId,
      task,
      input.access
    );
  } catch (error) {
    if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError) {
      throw new ActionTrainingLabelDatasetProjectionError(
        "project Dataset release is busy; retry after the active projection finishes",
        503
      );
    }
    throw error;
  }
}

function modelDatasetCsv(
  actionType: ActionTypeDefinition,
  records: Array<NonNullable<ReturnType<typeof actionTrainingLabelRecordFromApproval>>>,
  binding: NonNullable<NonNullable<ActionPreflightTrainingContractDefinition["approvedLabelDataset"]>["derivedDatasets"]>,
  partition: "training" | "evaluation"
): string {
  const contract = actionType.preflight!.model!.training!;
  const columns = [
    contract.sourceObjectIdPropertyId,
    ...binding.featurePropertyIds,
    contract.labelPropertyId,
    "datasetReleaseVersion",
    "datasetPartition",
    contract.evidenceDigestPropertyId,
    contract.sourceObjectUpdatedAtPropertyId,
    contract.labelIdPropertyId
  ];
  const rows = records.map((record) => {
    const snapshot = record.properties[contract.evidenceSnapshotPropertyId] as { properties: Record<string, unknown> };
    return {
      [contract.sourceObjectIdPropertyId]: record.properties[contract.sourceObjectIdPropertyId],
      ...Object.fromEntries(binding.featurePropertyIds.map((propertyId) => [propertyId, snapshot.properties[propertyId]])),
      [contract.labelPropertyId]: record.properties[contract.labelPropertyId],
      datasetReleaseVersion: binding.version,
      datasetPartition: partition,
      [contract.evidenceDigestPropertyId]: record.properties[contract.evidenceDigestPropertyId],
      [contract.sourceObjectUpdatedAtPropertyId]: record.properties[contract.sourceObjectUpdatedAtPropertyId],
      [contract.labelIdPropertyId]: record.properties[contract.labelIdPropertyId]
    };
  });
  return [
    columns.map(csvCell).join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(","))
  ].join("\r\n") + "\r\n";
}

async function listAllDatasetFiles(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  access: PlatformProjectAccessOptions
) {
  const files: Awaited<ReturnType<PlatformProjectService["listResourceFiles"]>>["items"] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  let pageCount = 0;
  do {
    pageCount += 1;
    if (pageCount > ACTION_TRAINING_DATASET_MAX_FILE_PAGES) {
      throw new ActionTrainingLabelDatasetProjectionError("project Dataset file pagination exceeded the projection budget", 503);
    }
    const page = await projects.listResourceFiles(projectId, resourceId, {
      ...access,
      limit: ACTION_TRAINING_DATASET_FILE_PAGE_LIMIT,
      ...(cursor ? { cursor } : {})
    });
    if (files.length + page.items.length > ACTION_TRAINING_DATASET_MAX_FILES) {
      throw new ActionTrainingLabelDatasetProjectionError("project Dataset file inventory exceeds the projection budget", 413);
    }
    files.push(...page.items);
    const next = page.page.nextCursor;
    if (!next) break;
    if (files.length >= ACTION_TRAINING_DATASET_MAX_FILES) {
      throw new ActionTrainingLabelDatasetProjectionError("project Dataset file inventory exceeds the projection budget", 413);
    }
    if (seen.has(next)) {
      throw new ActionTrainingLabelDatasetProjectionError("project Dataset file cursor did not advance", 503);
    }
    seen.add(next);
    cursor = next;
  } while (cursor);
  return files;
}

function trainingLabelCsv(
  actionType: ActionTypeDefinition,
  rows: Array<Record<string, unknown>>,
  extraColumns: string[] = []
): string {
  const contract = actionType.preflight!.model!.training!;
  const columns = [
    contract.labelIdPropertyId,
    contract.sourceObjectIdPropertyId,
    contract.sourceObjectUpdatedAtPropertyId,
    contract.labelPropertyId,
    contract.contractVersionPropertyId,
    contract.workflowStatusPropertyId,
    contract.proposerPropertyId,
    contract.reviewerPropertyId,
    contract.reviewedAtPropertyId,
    contract.evidenceDigestPropertyId,
    contract.evidenceSnapshotPropertyId,
    "dataClass",
    ...extraColumns
  ];
  return [
    columns.map(csvCell).join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(","))
  ].join("\r\n") + "\r\n";
}

function csvCell(value: unknown): string {
  const text = value === undefined || value === null
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function datasetRecordFileName(fileName: string, recordId: string, digest: string): string {
  const normalized = fileName.trim() || "approved-training-labels.csv";
  const safeRecordId = recordId.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "label";
  return normalized.toLowerCase().endsWith(".csv")
    ? `${normalized.slice(0, -4)}.${safeRecordId}.${digest.slice(0, 16)}.csv`
    : `${normalized}.${safeRecordId}.${digest.slice(0, 16)}.csv`;
}
