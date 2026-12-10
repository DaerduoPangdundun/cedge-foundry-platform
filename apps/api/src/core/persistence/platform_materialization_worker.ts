import type {
  PlatformMaterializationJobCompleteOperation,
  PlatformMaterializationJobKind,
  PlatformMaterializationJobRecord,
  PlatformMaterializationOutput,
  PlatformMaterializationPersistence
} from "./platform_materialization_persistence.js";
import {
  PlatformMaterializationJobLeaseLostError as MaterializationJobLeaseLostError,
  platformMaterializationJobCompleteOperation
} from "./platform_materialization_persistence.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import type { PlatformPersistenceWriteOperation } from "./platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import {
  commitPlatformDatasetKernelProjectionWriteBatch,
  type PlatformDatasetKernelProjectionCommitResult
} from "./platform_dataset_kernel_commit_gateway.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "./platform_dataset_kernel_read_planner.js";

export interface PlatformMaterializationDatasetKernelReadDiagnostic {
  kind: "platform_materialization_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: string;
  recommendedAction: string;
  failedProofStep?: string;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
}

export interface PlatformMaterializationWorkerHandlerContext {
  namespace: string;
  workerId: string;
  tenant?: PlatformTenantScope;
  /** Stages a successful terminal write with a handler-owned publication or mutation transaction. */
  prepareCompletion?: (result: PlatformMaterializationWorkerHandlerResult) => PlatformMaterializationJobCompleteOperation;
}

export interface PlatformMaterializationWorkerHandlerResult {
  /** Allows a handler to retire obsolete queued work without reporting a failure or publishing a projection. */
  terminalStatus?: "canceled";
  output?: PlatformMaterializationOutput;
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  /**
   * Proof returned by handlers that already atomically published their
   * Dataset Kernel projection.  Keeping only the receipt and active view lets
   * large handlers release row-event arrays before terminal job bookkeeping.
   */
  publishedProjection?: {
    publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
    activeView: PlatformDatasetKernelActiveView;
  };
  activeView?: PlatformDatasetKernelActiveView;
  inputSnapshotId?: string;
  inputCheckpointSeq?: number;
  progress?: PlatformMaterializationJobRecord["progress"];
  diagnostics?: string[];
  /** Domain mutation and non-active-view ledger writes committed atomically with terminal job state. */
  atomicOperations?: PlatformPersistenceWriteOperation[];
}

export type PlatformMaterializationWorkerHandler = (
  job: PlatformMaterializationJobRecord,
  context: PlatformMaterializationWorkerHandlerContext
) => Promise<PlatformMaterializationWorkerHandlerResult>;

export type PlatformMaterializationWorkerHandlers = Partial<Record<
  PlatformMaterializationJobKind,
  PlatformMaterializationWorkerHandler
>>;

export interface PlatformMaterializationWorkerRunOptions extends PlatformTenantScope {
  namespace?: string;
  workerId?: string;
  leaseMs?: number;
  kinds?: PlatformMaterializationJobKind[];
  projectId?: string;
  now?: string;
}

interface PlatformMaterializationWorkerRunResultBase {
  kind: "platform_materialization_worker_run";
  generatedAt: string;
  namespace: string;
  workerId: string;
}

export type PlatformMaterializationWorkerDatasetKernelRunResult =
  PlatformMaterializationWorkerRunResultBase & {
    ok: true;
    status: "completed";
    job: PlatformMaterializationJobRecord;
    writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
    publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
    activeView: PlatformDatasetKernelActiveView;
    kernelRead?: PlatformMaterializationDatasetKernelReadDiagnostic;
  };

export type PlatformMaterializationWorkerNonDatasetKernelRunResult =
  PlatformMaterializationWorkerRunResultBase & {
    ok: true;
    status: "completed";
    job: PlatformMaterializationJobRecord;
    writeProjection?: undefined;
    publishReceipt?: undefined;
    activeView?: undefined;
    kernelRead?: undefined;
  };

export type PlatformMaterializationWorkerRunResult =
  | PlatformMaterializationWorkerDatasetKernelRunResult
  | PlatformMaterializationWorkerNonDatasetKernelRunResult
  | (PlatformMaterializationWorkerRunResultBase & {
      ok: true;
      status: "empty";
    })
  | (PlatformMaterializationWorkerRunResultBase & {
      ok: true;
      status: "canceled";
      job: PlatformMaterializationJobRecord;
    })
  | (PlatformMaterializationWorkerRunResultBase & {
      ok: false;
      status: "failed";
      job?: PlatformMaterializationJobRecord;
      error?: string;
    })
  | (PlatformMaterializationWorkerRunResultBase & {
      ok: false;
      status: "lost_lease";
      job: PlatformMaterializationJobRecord;
      error: string;
    })
  | (PlatformMaterializationWorkerRunResultBase & {
      ok: false;
      status: "unavailable";
      error: string;
    });

export interface PlatformMaterializationWorkerService {
  runOnce(options?: PlatformMaterializationWorkerRunOptions): Promise<PlatformMaterializationWorkerRunResult>;
  attachObjectSecurityPrincipalResolver?(
    resolver: PlatformMaterializationObjectSecurityPrincipalResolver
  ): void;
}

export type PlatformMaterializationObjectSecurityPrincipalResolver = (
  principalId: string,
  tenant: PlatformTenantScope
) => Promise<PlatformObjectSetPrincipal | null>;

export function createPlatformMaterializationWorkerService(
  persistence: PlatformPersistenceService,
  handlers: PlatformMaterializationWorkerHandlers = {}
): PlatformMaterializationWorkerService {
  return {
    runOnce: (options = {}) => runPlatformMaterializationWorkerOnce(persistence, handlers, options)
  };
}

async function runPlatformMaterializationWorkerOnce(
  persistence: PlatformPersistenceService,
  handlers: PlatformMaterializationWorkerHandlers,
  options: PlatformMaterializationWorkerRunOptions
): Promise<PlatformMaterializationWorkerRunResult> {
  const generatedAt = options.now ?? new Date().toISOString();
  const namespace = options.namespace || "foundry";
  const workerId = options.workerId || "materialization-worker";
  const materializations = persistence.materializations;
  if (!materializations?.claimNextMaterializationJob) {
    return {
      ok: false,
      kind: "platform_materialization_worker_run",
      generatedAt,
      namespace,
      workerId,
      status: "unavailable",
      error: "materialization claim persistence is not available"
    };
  }

  const tenant = tenantOptions(options);
  const claimed = await materializations.claimNextMaterializationJob(namespace, {
    ...tenant,
    workerId,
    leaseMs: options.leaseMs,
    kinds: options.kinds,
    projectId: options.projectId,
    now: options.now
  });
  if (!claimed) {
    return {
      ok: true,
      kind: "platform_materialization_worker_run",
      generatedAt,
      namespace,
      workerId,
      status: "empty"
    };
  }

  const handler = handlers[claimed.kind];
  if (!handler) {
    const failed = terminalMaterializationJob(claimed, generatedAt, "failed", {
      diagnostics: [`no materialization worker handler registered for ${claimed.kind}`],
      progress: { phase: "failed", message: "unsupported materialization job kind" }
    });
    if (!await writeTerminalJob(materializations, namespace, failed, tenant)) {
      return lostMaterializationLeaseResult(generatedAt, namespace, workerId, failed);
    }
    return {
      ok: false,
      kind: "platform_materialization_worker_run",
      generatedAt,
      namespace,
      workerId,
      status: "failed",
      job: failed,
      error: failed.diagnostics?.[failed.diagnostics.length - 1]
    };
  }

  const leaseHeartbeat = startMaterializationLeaseHeartbeat(
    materializations,
    namespace,
    claimed,
    tenant,
    options.leaseMs
  );
  let completionInPublication: PlatformMaterializationJobRecord | undefined;
  try {
    const result = await handler(claimed, { namespace, workerId, tenant, prepareCompletion: outcome => {
      completionInPublication = terminalMaterializationJob(claimed, options.now ?? new Date().toISOString(), "succeeded", outcome);
      return platformMaterializationJobCompleteOperation(namespace, completionInPublication, tenant);
    } });
    if (completionInPublication && (result.publishedProjection || !materializationWorkerResultRequiresDatasetKernelProjection(claimed, result))) {
      const storedJob = await materializations.getMaterializationJob(namespace, claimed.jobId, tenant);
      if (storedJob?.status !== "succeeded" || storedJob.leaseToken !== claimed.leaseToken
        || storedJob.output?.snapshotId !== completionInPublication.output?.snapshotId) {
        throw new MaterializationJobLeaseLostError(namespace, claimed.jobId);
      }
      const completed = {
        ok: true,
        kind: "platform_materialization_worker_run",
        generatedAt,
        namespace,
        workerId,
        status: "completed",
        job: storedJob,
      } as const;
      return result.publishedProjection ? { ...completed, ...result.publishedProjection } : completed;
    }
    if (leaseHeartbeat.lostLease()) {
      return lostMaterializationLeaseResult(new Date().toISOString(), namespace, workerId, claimed);
    }
    const completedAt = options.now ?? new Date().toISOString();
    if (result.terminalStatus === "canceled") {
      const canceled = terminalMaterializationJob(claimed, completedAt, "canceled", {
        ...result,
        progress: result.progress ?? { phase: "canceled" }
      });
      const committed = result.atomicOperations?.length
        ? await writeTerminalJobWithAtomicOperations(
            persistence,
            materializations,
            namespace,
            canceled,
            tenant,
            result.atomicOperations
          )
        : await writeTerminalJob(materializations, namespace, canceled, tenant);
      if (!committed) {
        return lostMaterializationLeaseResult(generatedAt, namespace, workerId, canceled);
      }
      return {
        ok: true,
        kind: "platform_materialization_worker_run",
        generatedAt,
        namespace,
        workerId,
        status: "canceled",
        job: canceled
      };
    }
    assertMaterializationWorkerDatasetKernelProjection(claimed, result);
    const succeeded = terminalMaterializationJob(claimed, completedAt, "succeeded", {
      output: result.output,
      inputSnapshotId: result.inputSnapshotId,
      inputCheckpointSeq: result.inputCheckpointSeq,
      diagnostics: result.diagnostics,
      progress: result.progress ?? { phase: "succeeded" }
    });

    if (result.publishedProjection) {
      const committed = result.atomicOperations?.length
        ? await writeTerminalJobWithAtomicOperations(
            persistence,
            materializations,
            namespace,
            succeeded,
            tenant,
            result.atomicOperations
          )
        : await writeTerminalJob(materializations, namespace, succeeded, tenant);
      if (!committed) {
        return lostMaterializationLeaseResult(generatedAt, namespace, workerId, succeeded);
      }
      return {
        ok: true,
        kind: "platform_materialization_worker_run",
        generatedAt,
        namespace,
        workerId,
        status: "completed",
        job: succeeded,
        publishReceipt: result.publishedProjection.publishReceipt,
        activeView: result.publishedProjection.activeView
      };
    }

    if (!result.writeProjection) {
      const committed = result.atomicOperations?.length
        ? await writeTerminalJobWithAtomicOperations(persistence, materializations, namespace, succeeded, tenant, result.atomicOperations)
        : await writeTerminalJob(materializations, namespace, succeeded, tenant);
      if (!committed) {
        return lostMaterializationLeaseResult(generatedAt, namespace, workerId, succeeded);
      }
      return {
        ok: true,
        kind: "platform_materialization_worker_run",
        generatedAt,
        namespace,
        workerId,
        status: "completed",
        job: succeeded
      };
    }

    const writeProjection = result.writeProjection;
    const existingProjectionRead = await materializationProjectionRead(persistence, writeProjection, namespace, tenant);
    const terminalWrite = existingProjectionRead.activeView
      ? {
          committed: result.atomicOperations?.length
            ? await writeTerminalJobWithAtomicOperations(
                persistence,
                materializations,
                namespace,
                succeeded,
                tenant,
                result.atomicOperations
              )
            : await writeTerminalJob(materializations, namespace, succeeded, tenant),
          projectionLedger: await commitPlatformDatasetKernelProjectionWriteBatch(persistence, [], writeProjection, {
            namespace,
            ...(tenant ?? {}),
            alreadyPublishedActiveView: existingProjectionRead.activeView
          })
        }
      : await writeTerminalJobWithDatasetKernelProjection(
          persistence,
          materializations,
          namespace,
          succeeded,
          tenant,
          writeProjection,
          workerId,
          result.atomicOperations
        );
    if (!terminalWrite.committed) {
      return lostMaterializationLeaseResult(generatedAt, namespace, workerId, succeeded);
    }
    const confirmedProjectionRead = existingProjectionRead.activeView
      ? existingProjectionRead
      : await materializationProjectionRead(persistence, writeProjection, namespace, tenant);
    const projectionLedger = terminalWrite.projectionLedger;
    if (!projectionLedger) {
      throw new Error("DatasetKernel projection did not publish a receipt for materialization worker completion");
    }
    const activeView = confirmedProjectionRead.activeView ?? projectionLedger.activeView;
    const confirmedProjectionPublish = confirmedMaterializationProjectionPublish(
      projectionLedger,
      activeView
    );
    return {
      ok: true,
      kind: "platform_materialization_worker_run",
      generatedAt,
      namespace,
      workerId,
      status: "completed",
      job: succeeded,
      writeProjection,
      publishReceipt: confirmedProjectionPublish.publishReceipt,
      ...(confirmedProjectionRead.kernelRead ? { kernelRead: confirmedProjectionRead.kernelRead } : {}),
      activeView: confirmedProjectionPublish.activeView
    };
  } catch (error) {
    if (error instanceof MaterializationJobLeaseLostError) {
      return lostMaterializationLeaseResult(generatedAt, namespace, workerId, claimed);
    }
    const handlerError = materializationWorkerErrorMessage(error);
    const failedAt = options.now ?? new Date().toISOString();
    const failed = terminalMaterializationJob(claimed, failedAt, "failed", {
      diagnostics: [handlerError],
      progress: { phase: "failed", message: "materialization job handler failed" }
    });
    try {
      if (!await writeTerminalJob(materializations, namespace, failed, tenant)) {
        return lostMaterializationLeaseResult(generatedAt, namespace, workerId, failed);
      }
    } catch (terminalError) {
      const terminalMessage = materializationWorkerErrorMessage(terminalError);
      return {
        ok: false,
        kind: "platform_materialization_worker_run",
        generatedAt,
        namespace,
        workerId,
        status: "failed",
        job: failed,
        error: `${handlerError}; failed to persist terminal state: ${terminalMessage}`
      };
    }
    return {
      ok: false,
      kind: "platform_materialization_worker_run",
      generatedAt,
      namespace,
      workerId,
      status: "failed",
      job: failed,
      error: failed.diagnostics?.[failed.diagnostics.length - 1]
    };
  } finally {
    await leaseHeartbeat.stop();
  }
}

interface MaterializationLeaseHeartbeat {
  lostLease(): boolean;
  stop(): Promise<void>;
}

function startMaterializationLeaseHeartbeat(
  materializations: PlatformMaterializationPersistence,
  namespace: string,
  claimed: PlatformMaterializationJobRecord,
  tenant: PlatformTenantScope | undefined,
  requestedLeaseMs: number | undefined
): MaterializationLeaseHeartbeat {
  if (!materializations.renewMaterializationJobLease || !claimed.leaseToken) {
    return { lostLease: () => false, stop: async () => undefined };
  }
  const claimedAtMs = Date.parse(claimed.updatedAt);
  const claimedUntilMs = Date.parse(claimed.leaseUntil ?? "");
  const observedLeaseMs = claimedUntilMs - claimedAtMs;
  const leaseMs = Number.isFinite(requestedLeaseMs)
    ? Math.max(1000, Math.min(Math.floor(requestedLeaseMs ?? 30_000), 30 * 60 * 1000))
    : Math.max(1000, Number.isFinite(observedLeaseMs) ? observedLeaseMs : 30_000);
  const heartbeatMs = Math.max(250, Math.min(10_000, Math.floor(leaseMs / 3)));
  let stopped = false;
  let lost = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();

  const schedule = () => {
    if (stopped || lost) return;
    timer = setTimeout(() => {
      inFlight = (async () => {
        try {
          const renewed = await materializations.renewMaterializationJobLease!(namespace, {
            jobId: claimed.jobId,
            workerId: claimed.workerId ?? "",
            leaseToken: claimed.leaseToken!,
            leaseMs
          }, tenant);
          if (!renewed) {
            lost = true;
            return;
          }
          schedule();
        } catch {
          lost = true;
        }
      })();
    }, heartbeatMs);
  };

  schedule();
  return {
    lostLease: () => lost,
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      await inFlight;
    }
  };
}

async function writeTerminalJobWithAtomicOperations(
  persistence: PlatformPersistenceService,
  materializations: PlatformMaterializationPersistence,
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant: PlatformTenantScope | undefined,
  operations: PlatformPersistenceWriteOperation[]
): Promise<boolean> {
  if (!operations.length) return writeTerminalJob(materializations, namespace, job, tenant);
  await persistence.writeBatch([
    ...operations,
    platformMaterializationJobCompleteOperation(namespace, job, tenant)
  ]);
  return true;
}

interface TerminalMaterializationWriteResult {
  committed: boolean;
  projectionLedger?: PlatformDatasetKernelProjectionCommitResult;
}

interface MaterializationProjectionReadResult {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformMaterializationDatasetKernelReadDiagnostic;
}

interface ConfirmedMaterializationProjectionPublish {
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

function confirmedMaterializationProjectionPublish(
  result: PlatformDatasetKernelProjectionCommitResult,
  activeView: PlatformDatasetKernelActiveView | undefined
): ConfirmedMaterializationProjectionPublish {
  if (!activeView) {
    throw new Error("DatasetKernel projection did not publish an active view for materialization worker completion");
  }
  if (!result.receipt?.activeView) {
    throw new Error("DatasetKernel projection did not publish a receipt for materialization worker completion");
  }
  return {
    publishReceipt: result.receipt,
    activeView
  };
}

const DATASET_KERNEL_MATERIALIZATION_TARGET_KINDS = new Set([
  "projection",
  "project_resource",
  "global_search",
  "resource_summary",
  "workflow_lineage"
]);

const NON_DATASET_KERNEL_PROJECTION_JOB_KINDS = new Set<PlatformMaterializationJobKind>([
  "object_index_compaction",
  "workflow_lineage_compaction",
  "global_search_compaction",
  "resource_summary_compaction"
]);

function assertMaterializationWorkerDatasetKernelProjection(
  job: PlatformMaterializationJobRecord,
  result: PlatformMaterializationWorkerHandlerResult
): void {
  if (!materializationWorkerResultRequiresDatasetKernelProjection(job, result)) return;
  if (result.writeProjection || result.publishedProjection) return;
  throw new Error(`materialization job ${job.kind} must return a DatasetKernel write projection`);
}

function materializationWorkerResultRequiresDatasetKernelProjection(
  job: PlatformMaterializationJobRecord,
  result: PlatformMaterializationWorkerHandlerResult
): boolean {
  if (job.kind === "project_resource_blob_cleanup") return false;
  if (NON_DATASET_KERNEL_PROJECTION_JOB_KINDS.has(job.kind)) return false;
  return result.output?.kind === "projection" || DATASET_KERNEL_MATERIALIZATION_TARGET_KINDS.has(job.target.kind);
}

async function materializationProjectionRead(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  namespace: string,
  tenant?: PlatformTenantScope
): Promise<MaterializationProjectionReadResult> {
  if (!writeProjection.activeView.transactionId) return {};
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    writeProjection.activeView.dataset,
    {
      namespace,
      ...(tenant ?? {}),
      transactionId: writeProjection.activeView.transactionId
    },
    { proofMode: "projection_head" }
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  return {
    ...(readResult.read.status === "ready" && readResult.read.activeView
      ? { activeView: readResult.read.activeView }
      : {}),
    kernelRead: materializationDatasetKernelReadDiagnostic(readResult)
  };
}

function materializationDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): PlatformMaterializationDatasetKernelReadDiagnostic {
  return {
    kind: "platform_materialization_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep ? { failedProofStep: result.failedProofStep } : {}),
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {})
  };
}

function terminalMaterializationJob(
  job: PlatformMaterializationJobRecord,
  finishedAt: string,
  status: "succeeded" | "failed" | "canceled",
  result: PlatformMaterializationWorkerHandlerResult
): PlatformMaterializationJobRecord {
  return {
    ...job,
    status,
    finishedAt,
    updatedAt: finishedAt,
    ...(result.inputSnapshotId ? { inputSnapshotId: result.inputSnapshotId } : {}),
    ...(result.inputCheckpointSeq !== undefined ? { inputCheckpointSeq: result.inputCheckpointSeq } : {}),
    ...(result.output ? { output: result.output } : {}),
    progress: result.progress ?? job.progress,
    diagnostics: appendDiagnostics(job.diagnostics, result.diagnostics)
  };
}

async function writeTerminalJob(
  materializations: PlatformMaterializationPersistence,
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant?: PlatformTenantScope
): Promise<boolean> {
  return materializations.completeMaterializationJob(namespace, job, tenant);
}

async function writeTerminalJobWithDatasetKernelProjection(
  persistence: PlatformPersistenceService,
  materializations: PlatformMaterializationPersistence,
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant: PlatformTenantScope | undefined,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  actor: string,
  atomicOperations: PlatformPersistenceWriteOperation[] = []
): Promise<TerminalMaterializationWriteResult> {
  const terminalJobOperation = platformMaterializationJobCompleteOperation(namespace, job, tenant);
  try {
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
      persistence,
      [...atomicOperations, terminalJobOperation],
      writeProjection,
      {
        namespace,
        ...(tenant ?? {}),
        actor
      }
    );
    return { committed: true, projectionLedger };
  } catch (error) {
    if (error instanceof MaterializationJobLeaseLostError) return { committed: false };
    throw error;
  }
}

function lostMaterializationLeaseResult(
  generatedAt: string,
  namespace: string,
  workerId: string,
  job: PlatformMaterializationJobRecord
): PlatformMaterializationWorkerRunResult {
  return {
    ok: false,
    kind: "platform_materialization_worker_run",
    generatedAt,
    namespace,
    workerId,
    status: "lost_lease",
    job,
    error: "materialization job lease was lost before terminal update"
  };
}

function appendDiagnostics(
  existing: string[] | undefined,
  incoming: string[] | undefined
): string[] | undefined {
  const diagnostics = [
    ...(existing ?? []),
    ...(incoming ?? [])
  ].map((item) => item.trim()).filter(Boolean);
  return diagnostics.length ? diagnostics.slice(-20) : undefined;
}

function tenantOptions(options: PlatformMaterializationWorkerRunOptions): PlatformTenantScope | undefined {
  return options.organizationId || options.spaceId
    ? {
        organizationId: options.organizationId,
        spaceId: options.spaceId
      }
    : undefined;
}

function materializationWorkerErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim() || "materialization worker handler failed";
}
