import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  platformMaterializationJobCancelExpiredRunningOperation,
  platformMaterializationJobCancelQueuedOperation,
  type PlatformMaterializationJobRecord
} from "../../apps/api/src/core/persistence/platform_materialization_persistence.js";
import {
  readPlatformMaterializationFailureReviewState,
  listPlatformMaterializationFailureReviewStates,
  transitionPlatformMaterializationFailureReview
} from "../../apps/api/src/core/persistence/platform_materialization_failure_review.js";
import { PostgresPlatformPersistenceService } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres_tenant.js";

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_LEGACY_NAMESPACE = "foundry";
const DEFAULT_CURRENT_NAMESPACE = "foundry-platform";
const ACTOR = "materialization-history-reconciler";

type Options = {
  execute: boolean;
  organizationId: string;
  spaceId: string;
  legacyNamespace: string;
  currentNamespace: string;
  minimumAgeHours: number;
};

type CurrentSnapshot = {
  snapshot_id: string;
  indexed_at: Date | string;
  total_objects: number | string;
  total_links: number | string;
};

type ReconciliationPlan = {
  currentSnapshot: { snapshotId: string; indexedAt: string; totalObjects: number; totalLinks: number };
  queuedCancellations: Array<{ job: PlatformMaterializationJobRecord; sourceSnapshotId: string }>;
  expiredRunningCancellations: PlatformMaterializationJobRecord[];
  failureReviews: Array<{ namespace: string; job: PlatformMaterializationJobRecord }>;
};

export function parseMaterializationHistoryArgs(args: string[]): Options {
  const value = (name: string, fallback: string): string => {
    const index = args.indexOf(name);
    const candidate = index >= 0 ? args[index + 1] : undefined;
    return candidate?.trim() || fallback;
  };
  const minimumAgeHours = Number(value("--minimum-age-hours", "24"));
  if (!Number.isFinite(minimumAgeHours) || minimumAgeHours < 1) {
    throw new Error("--minimum-age-hours must be a number greater than or equal to 1");
  }
  const options = {
    execute: args.includes("--yes"),
    organizationId: value("--organization-id", DEFAULT_ORGANIZATION_ID),
    spaceId: value("--space-id", DEFAULT_SPACE_ID),
    legacyNamespace: value("--legacy-namespace", DEFAULT_LEGACY_NAMESPACE),
    currentNamespace: value("--current-namespace", DEFAULT_CURRENT_NAMESPACE),
    minimumAgeHours
  };
  if (options.legacyNamespace === options.currentNamespace) {
    throw new Error("Legacy and current namespaces must be different");
  }
  return options;
}

export function sourceSnapshotId(job: PlatformMaterializationJobRecord): string | null {
  const diagnostic = job.diagnostics?.find((entry) => entry.startsWith("sourceSnapshotId="));
  return diagnostic?.slice("sourceSnapshotId=".length).trim() || null;
}

export function isOldEnough(job: PlatformMaterializationJobRecord, now: Date, minimumAgeHours: number): boolean {
  const queuedAt = Date.parse(job.queuedAt);
  return Number.isFinite(queuedAt) && now.getTime() - queuedAt >= minimumAgeHours * 60 * 60 * 1000;
}

export function canceledJob(job: PlatformMaterializationJobRecord, canceledAt: string, reason: string): PlatformMaterializationJobRecord {
  const { workerId: _workerId, leaseToken: _leaseToken, leaseUntil: _leaseUntil, ...rest } = job;
  return {
    ...rest,
    status: "canceled",
    finishedAt: canceledAt,
    updatedAt: canceledAt,
    progress: { phase: "canceled", message: reason },
    diagnostics: [...(job.diagnostics ?? []), `canceledBy=${ACTOR}`, `cancelReason=${reason}`]
  };
}

async function buildPlan(
  persistence: PostgresPlatformPersistenceService,
  options: Options,
  now = new Date()
): Promise<ReconciliationPlan> {
  const tenant = { organizationId: options.organizationId, spaceId: options.spaceId };
  const pool = persistence.postgresPoolForInternalAdapters();
  const latest = await queryPostgresTenant<CurrentSnapshot>(
    pool,
    tenant,
    `select snapshot_id, indexed_at, total_objects, total_links
       from platform_object_index_snapshots
      where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest
      limit 1`,
    [options.organizationId, options.spaceId, options.currentNamespace]
  );
  const current = latest.rows[0];
  if (!current) throw new Error(`Current namespace ${options.currentNamespace} has no latest Object Index snapshot`);
  const currentIndexedAt = new Date(current.indexed_at).toISOString();

  const legacyJobs = await persistence.materializations.listMaterializationJobs(options.legacyNamespace, {
    ...tenant,
    limit: 500
  });
  const currentFailedJobs = await persistence.materializations.listMaterializationJobs(options.currentNamespace, {
    ...tenant,
    status: "failed",
    limit: 500
  });

  const queued = legacyJobs.filter((job) =>
    job.kind === "object_index_compaction" && job.status === "queued" && isOldEnough(job, now, options.minimumAgeHours)
  );
  const sourceIds = queued.map(sourceSnapshotId).filter((value): value is string => Boolean(value));
  const existingSources = sourceIds.length
    ? await queryPostgresTenant<{ snapshot_id: string }>(
        pool,
        tenant,
        `select snapshot_id
           from platform_object_index_snapshots
          where organization_id = $1 and space_id = $2 and namespace = $3
            and is_storage_segment = false and snapshot_id = any($4::text[])`,
        [options.organizationId, options.spaceId, options.legacyNamespace, sourceIds]
      )
    : { rows: [] as Array<{ snapshot_id: string }> };
  const existingSourceIds = new Set(existingSources.rows.map((row) => row.snapshot_id));
  const queuedCancellations = queued.flatMap((job) => {
    const sourceId = sourceSnapshotId(job);
    return sourceId && !existingSourceIds.has(sourceId) ? [{ job, sourceSnapshotId: sourceId }] : [];
  });

  const currentTime = now.getTime();
  const currentSnapshotTime = Date.parse(currentIndexedAt);
  const expiredRunningCancellations = legacyJobs.filter((job) =>
    job.kind === "object_index_rebuild"
    && job.status === "running"
    && Boolean(job.workerId && job.leaseToken && job.leaseUntil)
    && Date.parse(job.leaseUntil ?? "") <= currentTime
    && !job.output?.snapshotId
    && Date.parse(job.requestedAt) < currentSnapshotTime
    && isOldEnough(job, now, options.minimumAgeHours)
  );
  const failureReviewCandidates = [
    ...legacyJobs.filter((job) => job.kind === "object_index_rebuild" && job.status === "failed")
      .map((job) => ({ namespace: options.legacyNamespace, job })),
    ...currentFailedJobs.filter((job) =>
      job.kind === "object_index_rebuild" && Date.parse(job.requestedAt) < currentSnapshotTime
    ).map((job) => ({ namespace: options.currentNamespace, job }))
  ];
  const [legacyReviewStates, currentReviewStates] = await Promise.all([
    listPlatformMaterializationFailureReviewStates(persistence, options.legacyNamespace, { ...tenant, limit: 500 }),
    listPlatformMaterializationFailureReviewStates(persistence, options.currentNamespace, { ...tenant, limit: 500 })
  ]);
  const resolvedReviews = new Set([
    ...legacyReviewStates.filter((state) => state.status === "resolved")
      .map((state) => `${options.legacyNamespace}\u0000${state.jobId}`),
    ...currentReviewStates.filter((state) => state.status === "resolved")
      .map((state) => `${options.currentNamespace}\u0000${state.jobId}`)
  ]);
  const failureReviews = failureReviewCandidates.filter(({ namespace, job }) =>
    !resolvedReviews.has(`${namespace}\u0000${job.jobId}`)
  );

  return {
    currentSnapshot: {
      snapshotId: current.snapshot_id,
      indexedAt: currentIndexedAt,
      totalObjects: Number(current.total_objects),
      totalLinks: Number(current.total_links)
    },
    queuedCancellations,
    expiredRunningCancellations,
    failureReviews
  };
}

function cancellationEvent(namespace: string, original: PlatformMaterializationJobRecord, canceled: PlatformMaterializationJobRecord, reason: string, options: Options) {
  return {
    kind: "event.append" as const,
    event: {
      namespace,
      area: "materializations",
      eventType: "platform_materialization.job.history_reconciled",
      recordId: original.jobId,
      organizationId: options.organizationId,
      spaceId: options.spaceId,
      payload: {
        kind: "platform_materialization_job_history_reconciliation",
        jobId: original.jobId,
        materializationId: original.materializationId,
        jobKind: original.kind,
        previousStatus: original.status,
        status: canceled.status,
        actor: ACTOR,
        reason,
        recordedAt: canceled.updatedAt
      }
    }
  };
}

async function executePlan(persistence: PostgresPlatformPersistenceService, plan: ReconciliationPlan, options: Options) {
  const tenant = { organizationId: options.organizationId, spaceId: options.spaceId };
  const canceledAt = new Date().toISOString();
  const operations = [];
  for (const candidate of plan.queuedCancellations) {
    const reason = `legacy compaction source snapshot ${candidate.sourceSnapshotId} is absent`;
    const canceled = canceledJob(candidate.job, canceledAt, reason);
    operations.push(
      platformMaterializationJobCancelQueuedOperation(options.legacyNamespace, canceled, tenant),
      cancellationEvent(options.legacyNamespace, candidate.job, canceled, reason, options)
    );
  }
  for (const job of plan.expiredRunningCancellations) {
    if (!job.workerId || !job.leaseToken) throw new Error(`Missing lease identity for ${job.jobId}`);
    const reason = `legacy running lease expired before current snapshot ${plan.currentSnapshot.snapshotId}`;
    const canceled = canceledJob(job, canceledAt, reason);
    operations.push(
      platformMaterializationJobCancelExpiredRunningOperation(
        options.legacyNamespace,
        canceled,
        job.workerId,
        job.leaseToken,
        canceledAt,
        tenant
      ),
      cancellationEvent(options.legacyNamespace, job, canceled, reason, options)
    );
  }
  if (operations.length) await persistence.writeBatch(operations);

  let resolved = 0;
  for (const candidate of plan.failureReviews) {
    const existing = await readPlatformMaterializationFailureReviewState(
      persistence,
      candidate.namespace,
      candidate.job.jobId,
      tenant
    );
    if (existing?.status === "resolved") continue;
    const reason = `Superseded by healthy Object Index snapshot ${plan.currentSnapshot.snapshotId} in ${options.currentNamespace}`;
    if (!existing || existing.status === "open") {
      await transitionPlatformMaterializationFailureReview(persistence, {
        ...tenant,
        namespace: candidate.namespace,
        job: candidate.job,
        action: "claim",
        actor: ACTOR,
        recordedAt: new Date().toISOString(),
        reason
      });
    }
    await transitionPlatformMaterializationFailureReview(persistence, {
      ...tenant,
      namespace: candidate.namespace,
      job: candidate.job,
      action: "resolve",
      resolution: "superseded",
      actor: ACTOR,
      recordedAt: new Date().toISOString(),
      reason
    });
    resolved += 1;
  }
  return { canceled: operations.length / 2, resolved };
}

function planOutput(plan: ReconciliationPlan, options: Options) {
  return {
    mode: options.execute ? "execute" : "dry-run",
    tenant: { organizationId: options.organizationId, spaceId: options.spaceId },
    legacyNamespace: options.legacyNamespace,
    currentNamespace: options.currentNamespace,
    minimumAgeHours: options.minimumAgeHours,
    currentSnapshot: plan.currentSnapshot,
    queuedCancellations: plan.queuedCancellations.map(({ job, sourceSnapshotId }) => ({ jobId: job.jobId, sourceSnapshotId })),
    expiredRunningCancellations: plan.expiredRunningCancellations.map((job) => ({ jobId: job.jobId, leaseUntil: job.leaseUntil })),
    failureReviews: plan.failureReviews.map(({ namespace, job }) => ({ namespace, jobId: job.jobId }))
  };
}

async function loadDotEnv(path: string) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      if (process.env[key]) continue;
      process.env[key] = trimmed.slice(index + 1).trim();
    }
  } catch {
    // Environment variables may already be injected by the runtime.
  }
}

function repoRoot(start: string): string {
  let current = start;
  for (;;) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "apps", "api"))) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error("Could not resolve repository root");
    current = parent;
  }
}

function help() {
  console.log([
    "Foundry materialization history reconciler (dry-run by default)",
    "",
    "Usage:",
    "  npm run db:materializations:reconcile-history",
    "  npm run db:materializations:reconcile-history -- --yes",
    "",
    "The tool never deletes jobs or snapshots and never changes a namespace.",
    "It cancels only old queued compactions with absent source snapshots, cancels only exact expired running leases,",
    "and resolves superseded failed Object Index jobs through the governed failure-review lifecycle."
  ].join("\n"));
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const options = parseMaterializationHistoryArgs(args);
  const root = repoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
    || process.env.FOUNDRY_DATABASE_URL
    || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL is required");
  const persistence = new PostgresPlatformPersistenceService(root, connectionString);
  try {
    await persistence.ready();
    const plan = await buildPlan(persistence, options);
    console.log(JSON.stringify(planOutput(plan, options), null, 2));
    if (!options.execute) return;
    const result = await executePlan(persistence, plan, options);
    console.log(JSON.stringify({ status: "reconciled", ...result }, null, 2));
  } finally {
    await persistence.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
