import type { CodeRepository } from "./code.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import { platformDatasetKernelFixedCollectionDigest } from "./platform_dataset_kernel_fixed_digest.js";

const CODE_REPOSITORY_SCHEMA_FIELDS = [
  "repoId",
  "name",
  "description",
  "branch",
  "root",
  "managed",
  "provider",
  "kind",
  "templateId",
  "entrypoint",
  "status",
  "archivedAt",
  "languages",
  "updatedAt",
  "capabilities",
  "tags",
  "projectId",
  "resourceId",
  "resourceType"
];

export function platformDatasetKernelDatasetRefFromCodeRepositories(options: {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
} = {}): PlatformDatasetKernelDatasetRef {
  return {
    datasetId: "code-repositories",
    resourceType: options.resourceType ?? "code-repository",
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {})
  };
}

export function platformDatasetKernelReadModelFromCodeRepositories(
  repositories: CodeRepository[],
  options: { generatedAt: string; projectId?: string; resourceId?: string }
): PlatformDatasetKernelActiveViewReadModel {
  const dataset = platformDatasetKernelDatasetRefFromCodeRepositories({
    projectId: options.projectId ?? codeRepositoryScopedProjectId(repositories),
    resourceId: options.resourceId ?? codeRepositoryScopedResourceId(repositories)
  });
  const activeView = platformDatasetKernelActiveViewFromCodeRepositories(repositories, {
    dataset,
    generatedAt: options.generatedAt
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("code_repository", {
    generatedAt: options.generatedAt,
    activeView,
    lineage: platformDatasetKernelLineageFromCodeRepositories(repositories, dataset)
  });
}

export function platformDatasetKernelWriteProjectionFromCodeRepositories(options: {
  generatedAt: string;
  transactionId?: string;
  operation: "append" | "update" | "delete" | "snapshot";
  repositories: CodeRepository[];
  activeViewRepositories?: CodeRepository[];
  actor?: string;
  projectId?: string;
  resourceId?: string;
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const activeViewRepositories = options.activeViewRepositories ?? options.repositories;
  const dataset = platformDatasetKernelDatasetRefFromCodeRepositories({
    projectId: options.projectId ?? codeRepositoryScopedProjectId(activeViewRepositories),
    resourceId: options.resourceId ?? codeRepositoryScopedResourceId(activeViewRepositories)
  });
  const transactionId = options.transactionId ?? codeRepositoryTransactionId(options.operation, options.repositories, options.generatedAt);
  const transactionSource = codeRepositoryTransactionSourceRef(options.repositories, transactionId);
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromCodeRepositories({
    repositories: activeViewRepositories,
    transactionId
  });
  const rowEvents = options.repositories.map((repository) =>
    codeRepositoryRowEvent(repository, {
      dataset,
      transactionId,
      generatedAt: options.generatedAt,
      schemaGovernance
    }));
  const activeView = platformDatasetKernelActiveViewFromCodeRepositories(activeViewRepositories, {
    dataset,
    generatedAt: options.generatedAt,
    transactionId,
    schemaDigest: schemaGovernance.schemaDigest,
    transactionCommittedAt: options.generatedAt
  });
  const transaction = platformDatasetKernelTransactionFromProvider("code_repository", {
    transactionId,
    dataset,
    operation: options.operation,
    status: "committed",
    committedAt: options.generatedAt,
    createdAt: options.generatedAt,
    actor: options.actor ?? "system:code_repository",
    source: transactionSource,
    metrics: { rowCount: rowEvents.length },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "code_repository",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromCodeRepositories(options.repositories, dataset, {
      runId: transactionId,
      transactionSource
    })
  }));
}

export function platformDatasetKernelActiveViewFromCodeRepositories(
  repositories: CodeRepository[],
  options: {
    dataset?: PlatformDatasetKernelDatasetRef;
    generatedAt: string;
    transactionId?: string;
    schemaDigest?: string;
    transactionCommittedAt?: string;
  }
): PlatformDatasetKernelActiveView {
  const dataset = options.dataset ?? platformDatasetKernelDatasetRefFromCodeRepositories({
    projectId: codeRepositoryScopedProjectId(repositories),
    resourceId: codeRepositoryScopedResourceId(repositories)
  });
  return platformDatasetKernelActiveView({
    dataset,
    viewId: codeRepositoryActiveViewId(dataset),
    transactionId: options.transactionId ?? `code-repositories:${options.generatedAt}`,
    transactionCommittedAt: options.transactionCommittedAt ?? latestCodeRepositoryTimestamp(repositories) ?? options.generatedAt,
    rowCount: repositories.filter((repository) => repository.status !== "archived").length,
    contentDigest: codeRepositoriesContentDigest(repositories),
    ...(options.schemaDigest ? { schemaDigest: options.schemaDigest } : {}),
    generatedAt: options.generatedAt
  });
}

export function platformDatasetKernelLineageFromCodeRepositories(
  repositories: CodeRepository[],
  dataset: PlatformDatasetKernelDatasetRef = platformDatasetKernelDatasetRefFromCodeRepositories({
    projectId: codeRepositoryScopedProjectId(repositories),
    resourceId: codeRepositoryScopedResourceId(repositories)
  }),
  options: {
    runId?: string;
    transactionSource?: PlatformDatasetKernelSourceRef;
  } = {}
): PlatformDatasetKernelLineageContract {
  const contentDigest = codeRepositoriesContentDigest(repositories);
  const source = options.transactionSource ?? codeRepositoryTransactionSourceRef(
    repositories,
    options.runId ?? latestCodeRepositoryTimestamp(repositories) ?? "unknown"
  );
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: [source],
    evidence: [contentDigest]
  });
}

export function platformDatasetKernelSchemaGovernanceFromCodeRepositories(options: {
  repositories: CodeRepository[];
  transactionId: string;
}): PlatformDatasetKernelSchemaGovernance {
  const kinds = uniqueSorted(options.repositories.flatMap((repository) => repository.kind ? [repository.kind] : []));
  const statuses = uniqueSorted(options.repositories.map((repository) => repository.status ?? "active"));
  const projectId = codeRepositoryScopedProjectId(options.repositories);
  const fieldFingerprint = [
    CODE_REPOSITORY_SCHEMA_FIELDS.join(","),
    ...(kinds.length ? [`kinds:${kinds.join(",")}`] : []),
    ...(statuses.length ? [`statuses:${statuses.join(",")}`] : []),
    ...(projectId ? [`project:${projectId}`] : [])
  ].join("|");
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: `code-repositories:${fieldFingerprint}`,
    schemaVersion: "code-repositories.v1",
    fieldFingerprint,
    reviewState: "code_repository_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `code-repository-schema:${options.transactionId}`,
      ...kinds.map((kind) => `code-repository-kind:${kind}`),
      ...statuses.map((status) => `code-repository-status:${status}`),
      ...(projectId ? [`code-repository-project:${projectId}`] : [])
    ]
  });
}

function codeRepositoryRowEvent(
  repository: CodeRepository,
  options: {
    dataset: PlatformDatasetKernelDatasetRef;
    transactionId: string;
    generatedAt: string;
    schemaGovernance: PlatformDatasetKernelSchemaGovernance;
  }
): PlatformDatasetKernelRowEvent {
  const deleted = repository.status === "archived";
  return platformDatasetKernelRowEventFromProvider("code_repository", {
    eventId: `code-repository:${options.transactionId}:${repository.repoId}`,
    rowId: repository.repoId,
    dataset: options.dataset,
    operation: deleted ? "delete" : "upsert",
    transactionId: options.transactionId,
    sourcePrimaryKey: repository.repoId,
    contentDigest: codeRepositoriesContentDigest([repository]),
    payload: { repository },
    searchText: [
      repository.name,
      repository.repoId,
      repository.kind,
      repository.templateId,
      ...(repository.languages ?? []),
      ...(repository.tags ?? [])
    ].filter(Boolean).join(" "),
    committedAt: options.generatedAt,
    ...(deleted ? { deletedAt: repository.archivedAt ?? repository.updatedAt ?? options.generatedAt } : {}),
    diagnostics: [],
    source: codeRepositorySourceRef(repository, options.transactionId),
    schemaGovernance: options.schemaGovernance,
    lineage: platformDatasetKernelLineageFromCodeRepositories([repository], options.dataset, {
      runId: options.transactionId
    })
  });
}

function codeRepositorySourceRef(repository: CodeRepository, runId?: string): PlatformDatasetKernelSourceRef {
  return {
    provider: "code_repository",
    sourceId: repository.repoId,
    sourceSystem: "foundry_code",
    ...(repository.provider ? { sourceInstanceId: repository.provider } : {}),
    runId: runId ?? repository.updatedAt
  };
}

function codeRepositoryTransactionSourceRef(
  repositories: CodeRepository[],
  transactionId: string
): PlatformDatasetKernelSourceRef {
  const firstRepository = repositories[0];
  return firstRepository
    ? { ...codeRepositorySourceRef(firstRepository), runId: transactionId }
    : {
        provider: "code_repository",
        sourceId: "code-repositories",
        sourceSystem: "foundry_code",
        runId: transactionId
      };
}

function codeRepositoryTransactionId(
  operation: string,
  repositories: CodeRepository[],
  generatedAt: string
): string {
  const repositoryDigest = platformDatasetKernelFixedCollectionDigest(
    "code-repository-ids",
    codeRepositoryIds(repositories)
  );
  return [
    "code-repositories",
    operation,
    repositoryDigest,
    generatedAt
  ].join(":");
}

function codeRepositoryActiveViewId(dataset: PlatformDatasetKernelDatasetRef): string {
  return [
    "code-repositories:active-view",
    dataset.projectId,
    dataset.resourceId
  ].filter(Boolean).join(":");
}

function codeRepositoriesContentDigest(repositories: CodeRepository[]): string {
  return platformDatasetKernelFixedCollectionDigest("code-repositories", codeRepositoryDigestEntries(repositories));
}

function* codeRepositoryIds(repositories: CodeRepository[]): Generator<string> {
  for (const repository of repositories) yield repository.repoId;
}

function* codeRepositoryDigestEntries(repositories: CodeRepository[]): Generator<unknown> {
  for (const repository of repositories) {
    yield {
      repoId: repository.repoId,
      branch: repository.branch,
      status: repository.status ?? "active",
      updatedAt: repository.updatedAt,
      projectId: repository.projectBinding?.projectId,
      resourceId: repository.projectBinding?.resourceId,
      languages: repository.languages ?? []
    };
  }
}

function latestCodeRepositoryTimestamp(repositories: CodeRepository[]): string | undefined {
  return repositories
    .map((repository) => repository.updatedAt)
    .filter(Boolean)
    .sort((left, right) => right.localeCompare(left))[0];
}

function codeRepositoryScopedProjectId(repositories: CodeRepository[]): string | undefined {
  return uniqueOptionalStrings(repositories.map((repository) =>
    repository.projectBinding?.projectId ?? repository.projectId ?? repository.projectContext?.projectId
  ));
}

function codeRepositoryScopedResourceId(repositories: CodeRepository[]): string | undefined {
  return uniqueOptionalStrings(repositories.map((repository) =>
    repository.projectBinding?.resourceId ?? repository.resourceId
  ));
}

function uniqueOptionalStrings(values: Array<string | undefined>): string | undefined {
  const unique = Array.from(new Set(values.filter((value): value is string => Boolean(value))));
  return unique.length === 1 ? unique[0] : undefined;
}

function uniqueSorted(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value)))).sort();
}
