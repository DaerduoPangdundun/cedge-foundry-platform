import { randomUUID } from "node:crypto";
import {
  platformDatasetKernelWriteProjectionFromMarketplaceInstallations,
  type PlatformDatasetKernelActiveView,
  type PlatformDatasetKernelProjectionPublishReceipt,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  MarketplaceInstallation,
  MarketplaceResourceInstallationTransaction,
  MarketplaceResourceTransactionArtifactStatus,
  MarketplaceResourceTransactionStatus
} from "#shared/marketplace";
import {
  commitPlatformDatasetKernelProjectionWriteBatch,
  type PlatformDatasetKernelProjectionCommitResult
} from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { rethrowConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  MarketplaceCommitOutcomeUnknownError,
  MarketplaceError
} from "../core/marketplace_error.js";

export interface MarketplaceInstallationWriteResult {
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface MarketplaceResourceInstallationTransactionInput {
  installations: MarketplaceInstallation[];
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  lockKey: string;
  extraOperations?: PlatformPersistenceWriteOperation[];
}

export function marketplaceResourceInstallationTransaction(input: {
  installationId: string;
  attempt: number;
  preparedAt: string;
  updatedAt: string;
  status: MarketplaceResourceTransactionStatus;
  operationCount?: number;
  artifacts?: readonly { blobRef: string; buildId: string }[];
  artifactStatus?: MarketplaceResourceTransactionArtifactStatus;
}): MarketplaceResourceInstallationTransaction {
  return {
    protocolVersion: "marketplace-resource-installation-v1",
    transactionId: `${input.installationId}:attempt:${input.attempt}`,
    status: input.status,
    attempt: input.attempt,
    preparedAt: input.preparedAt,
    updatedAt: input.updatedAt,
    ...(input.operationCount !== undefined ? { operationCount: input.operationCount } : {}),
    ...(input.artifacts?.length ? {
      externalArtifacts: input.artifacts.map((artifact) => ({
        kind: "function_build",
        blobRef: artifact.blobRef,
        buildId: artifact.buildId,
        status: input.artifactStatus ?? "staged"
      }))
    } : {})
  };
}

export async function writeMarketplaceResourceInstallationTransaction(
  input: MarketplaceResourceInstallationTransactionInput
): Promise<MarketplaceInstallationWriteResult> {
  const experience = input.persistence.experience;
  if (!experience?.summarizeMarketplaceInstallationView || !input.persistence.withAdvisoryLock) {
    throw new MarketplaceError(
      "incremental summary and cross-instance locking are required for Marketplace installation writes",
      503
    );
  }
  const projectIds = [...new Set(input.installations.map((installation) => installation.projectId).filter(Boolean))];
  if (projectIds.length !== 1) {
    throw new MarketplaceError("Marketplace installation writes must target exactly one project active view", 400);
  }
  const projectId = projectIds[0]!;
  return input.persistence.withAdvisoryLock(
    input.lockKey,
    async () => {
      const generatedAt = new Date().toISOString();
      const activeViewSummary = await experience.summarizeMarketplaceInstallationView!(
        input.namespace,
        { ...input.tenant, projectId },
        input.installations
      );
      const writeProjection = platformDatasetKernelWriteProjectionFromMarketplaceInstallations({
        generatedAt,
        snapshotId: `marketplace-installations:${generatedAt}:${randomUUID()}`,
        installations: input.installations,
        activeViewSummary,
        projectId,
        actor: input.installations[0]?.installedBy
      });
      const operations: PlatformPersistenceWriteOperation[] = [
        ...input.installations.map((installation) => ({
          kind: "marketplace-installation.upsert" as const,
          namespace: input.namespace,
          ...input.tenant,
          installation
        })),
        ...(input.extraOperations ?? [])
      ];
      try {
        const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
          input.persistence,
          operations,
          writeProjection,
          {
            namespace: input.namespace,
            ...input.tenant,
            actor: input.installations[0]?.installedBy
          }
        );
        return installationProjectionResult(writeProjection, projectionLedger);
      } catch (error) {
        const recovered = await recoverAcknowledgedCommit(input, writeProjection, error);
        if (recovered) return recovered;
        rethrowConfiguredPersistenceError(input.persistence, error, "Persist Marketplace installations");
        throw error;
      }
    },
    { timeoutMs: 10_000 }
  );
}

export async function writeMarketplaceInstallationPrepareRecord(input: {
  installation: MarketplaceInstallation;
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
}): Promise<void> {
  try {
    await input.persistence.writeBatch([{
      kind: "marketplace-installation.upsert",
      namespace: input.namespace,
      ...input.tenant,
      installation: input.installation
    }]);
  } catch (error) {
    rethrowConfiguredPersistenceError(
      input.persistence,
      error,
      "Prepare Marketplace installation transaction"
    );
    throw error;
  }
}

async function recoverAcknowledgedCommit(
  input: MarketplaceResourceInstallationTransactionInput,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  writeError: unknown
): Promise<MarketplaceInstallationWriteResult | undefined> {
  try {
    const proof = await executePlatformDatasetKernelReadPlan(
      input.persistence,
      planPlatformDatasetKernelGovernedActiveViewRead(
        writeProjection.activeView.dataset,
        {
          namespace: input.namespace,
          ...input.tenant,
          transactionId: writeProjection.activeView.transactionId,
          limit: 1
        },
        { proofMode: "projection_head" }
      )
    );
    if (
      proof.read.status !== "ready"
      || proof.read.activeView?.transactionId !== writeProjection.activeView.transactionId
    ) {
      return undefined;
    }
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
      input.persistence,
      [],
      writeProjection,
      {
        namespace: input.namespace,
        ...input.tenant,
        actor: input.installations[0]?.installedBy,
        alreadyPublishedActiveView: proof.read.activeView
      }
    );
    return installationProjectionResult(writeProjection, projectionLedger);
  } catch (confirmationError) {
    throw new MarketplaceCommitOutcomeUnknownError(
      `Marketplace resource transaction acknowledgement and proof read both failed; reconciliation is required before compensation: ${message(writeError)}; proof: ${message(confirmationError)}`,
      { writeError, confirmationError }
    );
  }
}

function installationProjectionResult(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  result: PlatformDatasetKernelProjectionCommitResult
): MarketplaceInstallationWriteResult {
  if (!result.activeView) {
    throw new MarketplaceError("DatasetKernel projection did not publish an active view for marketplace installation writes", 500);
  }
  if (!result.receipt?.activeView) {
    throw new MarketplaceError("DatasetKernel projection did not publish a receipt for marketplace installation writes", 500);
  }
  return {
    writeProjection,
    publishReceipt: result.receipt,
    activeView: result.activeView
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
