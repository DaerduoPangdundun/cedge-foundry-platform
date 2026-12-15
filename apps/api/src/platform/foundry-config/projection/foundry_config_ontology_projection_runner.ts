import { isDeepStrictEqual } from "node:util";
import type { PlatformPersistenceTransaction } from "../../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectionWorker } from "../../../core/persistence/platform_projection_workers.js";
import {
  type PlatformProjectionBatchPersistence,
  type PlatformProjectionRunnerClock,
  type PlatformProjectionRunResult,
  runPlatformProjectionBatch
} from "../../../core/persistence/platform_projection_runner.js";
import { planPlatformDatasetKernelProjectionWriteBatch } from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import {
  ontologyDefinitionScopeIdentity,
  type PlatformOntologyDefinitionReplaceOperation
} from "../../../ontology/storage/platform_ontology_definition_persistence.js";
import {
  ONTOLOGY_PROJECTION_REPLAY_DATASET_ID,
  platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild
} from "#shared/platform-dataset-kernel";
import type { FoundryConfigDraftRecord } from "../contracts/foundry_config_types.js";
import { foundryConfigOntologyDefinitionProjectionOperation } from "./foundry_config_ontology_projection.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";

export const FOUNDRY_CONFIG_TRANSACTION_AREA = "foundry-config";
export const FOUNDRY_CONFIG_TRANSACTION_STREAM = "foundry-config";
export const FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID = "foundry-config.ontology-definitions";

export interface FoundryConfigTransactionPayload {
  operationKind?: string;
  ontologyProjectionWritten?: true;
  draft?: unknown;
  recordId?: string;
  [key: string]: unknown;
}

export interface FoundryConfigOntologyDefinitionProjectionState {
  projectedDrafts: number;
  projectedDefinitions: number;
  skippedTransactions: number;
  lastTransactionId?: string;
}

export interface FoundryConfigOntologyDefinitionProjectionRunnerOptions extends PlatformTenantScope {
  persistence: PlatformProjectionBatchPersistence & PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  workerId: string;
  leaseMs?: number;
  limit?: number;
  clock?: PlatformProjectionRunnerClock;
  leaseTokenFactory?: () => string;
}

export type FoundryConfigOntologyDefinitionProjectionRunResult = PlatformProjectionRunResult<
  FoundryConfigTransactionPayload,
  FoundryConfigOntologyDefinitionProjectionState
>;

export function createFoundryConfigOntologyDefinitionProjectionWorker(
  options: FoundryConfigOntologyDefinitionProjectionRunnerOptions
): PlatformProjectionWorker<FoundryConfigTransactionPayload, FoundryConfigOntologyDefinitionProjectionState> {
  const namespace = persistenceNamespace(options.storage?.namespace);
  return {
    workerId: options.workerId,
    label: "Foundry Config ontology definitions",
    namespace,
    area: FOUNDRY_CONFIG_TRANSACTION_AREA,
    stream: FOUNDRY_CONFIG_TRANSACTION_STREAM,
    projectionId: FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID,
    runBatch: () => runFoundryConfigOntologyDefinitionProjectionBatch(options)
  };
}

export async function runFoundryConfigOntologyDefinitionProjectionBatch(
  options: FoundryConfigOntologyDefinitionProjectionRunnerOptions
): Promise<FoundryConfigOntologyDefinitionProjectionRunResult> {
  const storage = options.storage ?? {};
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(options);
  return runPlatformProjectionBatch<FoundryConfigTransactionPayload, FoundryConfigOntologyDefinitionProjectionState>({
    persistence: options.persistence,
    namespace,
    area: FOUNDRY_CONFIG_TRANSACTION_AREA,
    stream: FOUNDRY_CONFIG_TRANSACTION_STREAM,
    projectionId: FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID,
    workerId: options.workerId,
    leaseMs: options.leaseMs ?? 30000,
    ...tenant,
    ...(options.limit === undefined ? {} : { limit: options.limit }),
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.leaseTokenFactory ? { leaseTokenFactory: options.leaseTokenFactory } : {}),
    plan: async (batch) => {
      const operations: PlatformOntologyDefinitionReplaceOperation[] = [];
      let projectedDrafts = 0;
      let projectedDefinitions = 0;
      let skippedTransactions = 0;

      for (const transaction of batch.transactions) {
        const operation = foundryConfigOntologyDefinitionProjectionOperationFromTransaction(transaction, storage);
        if (!operation || await projectionRevisionIsCurrent(options.persistence, operation, tenant)) {
          skippedTransactions += 1;
          continue;
        }
        projectedDrafts += 1;
        projectedDefinitions += operation.definitions.length;
        operations.push({
          ...operation,
          ...tenant
        });
      }

      const lastTransaction = batch.transactions[batch.transactions.length - 1];
      let writes: PlatformPersistenceWriteOperation[] = [];
      if (operations.length) {
        const snapshotId = `${ONTOLOGY_PROJECTION_REPLAY_DATASET_ID}:${lastTransaction?.transactionId ?? "unknown"}`;
        const generatedAt = options.clock?.now().toISOString() ?? new Date().toISOString();
        const writeProjection = platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
          coverage: "change_batch",
          datasetId: ONTOLOGY_PROJECTION_REPLAY_DATASET_ID,
          generatedAt,
          snapshotId,
          operations
        });
        writes = planPlatformDatasetKernelProjectionWriteBatch(
          operations,
          writeProjection,
          {
            namespace,
            actor: options.workerId,
            ...tenant
          }
        );
      }

      const previous = batch.checkpoint?.state;
      return {
        operations: writes,
        state: {
          projectedDrafts: (previous?.projectedDrafts ?? 0) + projectedDrafts,
          projectedDefinitions: (previous?.projectedDefinitions ?? 0) + projectedDefinitions,
          skippedTransactions: (previous?.skippedTransactions ?? 0) + skippedTransactions,
          ...(lastTransaction ? { lastTransactionId: lastTransaction.transactionId } : {})
        }
      };
    }
  });
}

export function foundryConfigOntologyDefinitionProjectionOperationFromTransaction(
  transaction: PlatformPersistenceTransaction<FoundryConfigTransactionPayload>,
  storage: PlatformStorageOptions = {}
): PlatformOntologyDefinitionReplaceOperation | undefined {
  if (transaction.area !== FOUNDRY_CONFIG_TRANSACTION_AREA || transaction.stream !== FOUNDRY_CONFIG_TRANSACTION_STREAM) {
    return undefined;
  }
  if (transaction.payload.operationKind !== "foundry-config.published-draft.upsert") {
    return undefined;
  }
  if (transaction.payload.ontologyProjectionWritten === true) return undefined;
  const draft = transaction.payload.draft;
  if (!isFoundryConfigDraftRecord(draft)) {
    return undefined;
  }
  const operation = foundryConfigOntologyDefinitionProjectionOperation(draft, storage);
  return operation?.kind === "ontology-definition.projections.replace" ? operation : undefined;
}

async function projectionRevisionIsCurrent(
  persistence: PlatformPersistenceService,
  operation: PlatformOntologyDefinitionReplaceOperation,
  tenant: PlatformTenantScope
): Promise<boolean> {
  const definitions = persistence.ontologyDefinitions;
  if (!definitions?.listPublishedRevision) return false;
  const existing = await definitions.listPublishedRevision(operation.namespace, operation.draftId, operation.publishedVersion, tenant);
  if (existing.length !== operation.definitions.length) return false;
  const key = (definition: PlatformOntologyDefinitionReplaceOperation["definitions"][number]) =>
    JSON.stringify([definition.definitionType, definition.definitionId, ...ontologyDefinitionScopeIdentity(definition)]);
  const remaining = new Map(operation.definitions.map(definition => [key(definition), definition]));
  if (remaining.size !== operation.definitions.length) return false;
  return existing.every(row => {
    const identity = key(row);
    const expected = remaining.get(identity);
    if (!expected) return false;
    remaining.delete(identity);
    return row.title === operation.title && row.sourceKind === operation.sourceKind
      && Date.parse(row.publishedAt) === Date.parse(operation.publishedAt)
      && row.resourceName === expected.resourceName
      && isDeepStrictEqual(row.payload, expected.payload);
  });
}

function isFoundryConfigDraftRecord(value: unknown): value is FoundryConfigDraftRecord {
  if (!isRecord(value)) return false;
  return typeof value.draftId === "string" &&
    typeof value.kind === "string" &&
    typeof value.title === "string" &&
    typeof value.status === "string" &&
    typeof value.updatedAt === "string" &&
    isRecord(value.payload);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
