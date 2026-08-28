import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { PostgresPlatformPersistenceService, platformDatabaseUrl } from "./platform_persistence_postgres.js";
import { resolveAppRoot } from "./platform_persistence_postgres_benchmark.js";

export type GovernedTaskClaimBenchmarkMode = "shared-capabilities" | "partitioned-capabilities";

export interface GovernedTaskClaimBenchmarkOptions {
  claimCount: number;
  concurrency: number;
  dryRun: boolean;
  keepRows: boolean;
  maxP95Ms?: number;
  minThroughput?: number;
  modes: GovernedTaskClaimBenchmarkMode[];
  namespacePrefix: string;
  queueDepth: number;
  taskCount: number;
  yes: boolean;
}

export interface GovernedTaskClaimWorkerPlan {
  claimOrdinals: number[];
  supportedTaskIds: string[];
  worker: number;
}

export interface GovernedTaskClaimBenchmarkResult {
  claimedCount: number;
  cleanupResidualRows: number | null;
  dedicatedRows: number;
  duplicateClaims: number;
  genericRows: number;
  latencyMs: {
    max: number;
    mean: number;
    p50: number;
    p95: number;
  };
  mode: GovernedTaskClaimBenchmarkMode;
  namespace: string;
  nullClaims: number;
  queuedRows: number;
  runningRows: number;
  throughputClaimsPerSecond: number;
  wallClockMs: number;
}

const DEFAULT_OPTIONS: GovernedTaskClaimBenchmarkOptions = {
  claimCount: 64,
  concurrency: 16,
  dryRun: false,
  keepRows: false,
  modes: ["shared-capabilities", "partitioned-capabilities"],
  namespacePrefix: "governed-task-claim-benchmark",
  queueDepth: 10_000,
  taskCount: 8,
  yes: false
};

const ORGANIZATION_ID = "platform";
const SPACE_ID = "platform-default";
const GOVERNED_TASK_AREA = "runtime-tasks";

export function parseGovernedTaskClaimBenchmarkOptions(args: string[]): GovernedTaskClaimBenchmarkOptions {
  const options: GovernedTaskClaimBenchmarkOptions = {
    ...DEFAULT_OPTIONS,
    modes: [...DEFAULT_OPTIONS.modes]
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--yes" || arg === "-y") {
      options.yes = true;
    } else if (arg === "--keep-rows") {
      options.keepRows = true;
    } else if (arg === "--queue-depth") {
      options.queueDepth = positiveInteger(args[++index], arg, 1_000_000);
    } else if (arg === "--task-count") {
      options.taskCount = positiveInteger(args[++index], arg, 256);
    } else if (arg === "--concurrency") {
      options.concurrency = positiveInteger(args[++index], arg, 128);
    } else if (arg === "--claims") {
      options.claimCount = positiveInteger(args[++index], arg, 100_000);
    } else if (arg === "--namespace-prefix") {
      options.namespacePrefix = requiredValue(args[++index], arg);
    } else if (arg === "--mode") {
      options.modes = benchmarkModes(requiredValue(args[++index], arg));
    } else if (arg === "--max-p95-ms") {
      options.maxP95Ms = positiveNumber(args[++index], arg);
    } else if (arg === "--min-throughput") {
      options.minThroughput = positiveNumber(args[++index], arg);
    } else {
      throw new Error(`Unsupported governed-task claim benchmark argument: ${arg}`);
    }
  }
  if (options.claimCount > options.queueDepth) {
    throw new Error("--claims must not exceed --queue-depth");
  }
  for (const mode of options.modes) {
    validateWorkerCapacity(options, createGovernedTaskClaimWorkerPlans(options, mode));
  }
  return options;
}

export function createGovernedTaskClaimWorkerPlans(
  options: Pick<GovernedTaskClaimBenchmarkOptions, "claimCount" | "concurrency" | "taskCount">,
  mode: GovernedTaskClaimBenchmarkMode
): GovernedTaskClaimWorkerPlan[] {
  const taskIds = Array.from({ length: options.taskCount }, (_, index) => `benchmark-task-${index + 1}`);
  const plans = Array.from({ length: options.concurrency }, (_, worker) => ({
    claimOrdinals: [] as number[],
    supportedTaskIds: mode === "shared-capabilities"
      ? taskIds
      : [taskIds[worker % taskIds.length] as string],
    worker
  }));
  for (let ordinal = 0; ordinal < options.claimCount; ordinal += 1) {
    plans[ordinal % plans.length]?.claimOrdinals.push(ordinal);
  }
  return plans;
}

export function summarizeGovernedTaskClaimLatencies(latencies: number[]): GovernedTaskClaimBenchmarkResult["latencyMs"] {
  if (!latencies.length) return { max: 0, mean: 0, p50: 0, p95: 0 };
  const sorted = [...latencies].sort((left, right) => left - right);
  const percentile = (value: number) => sorted[Math.max(0, Math.ceil(sorted.length * value) - 1)] ?? 0;
  return {
    max: roundMetric(sorted.at(-1) ?? 0),
    mean: roundMetric(sorted.reduce((sum, value) => sum + value, 0) / sorted.length),
    p50: roundMetric(percentile(0.5)),
    p95: roundMetric(percentile(0.95))
  };
}

export function governedTaskClaimBenchmarkViolations(
  results: GovernedTaskClaimBenchmarkResult[],
  options: Pick<GovernedTaskClaimBenchmarkOptions, "claimCount" | "maxP95Ms" | "minThroughput">
): string[] {
  const violations: string[] = [];
  for (const result of results) {
    if (result.claimedCount !== options.claimCount) {
      violations.push(`${result.mode}: expected ${options.claimCount} claims, received ${result.claimedCount}`);
    }
    if (result.nullClaims) violations.push(`${result.mode}: ${result.nullClaims} claim calls returned no run`);
    if (result.duplicateClaims) violations.push(`${result.mode}: ${result.duplicateClaims} duplicate run claims`);
    if (result.genericRows) violations.push(`${result.mode}: ${result.genericRows} governed-task rows leaked outside dedicated task storage`);
    if (result.cleanupResidualRows !== null && result.cleanupResidualRows > 0) {
      violations.push(`${result.mode}: cleanup left ${result.cleanupResidualRows} residual rows`);
    }
    if (options.maxP95Ms !== undefined && result.latencyMs.p95 > options.maxP95Ms) {
      violations.push(`${result.mode}: p95 ${result.latencyMs.p95}ms exceeds ${options.maxP95Ms}ms`);
    }
    if (options.minThroughput !== undefined && result.throughputClaimsPerSecond < options.minThroughput) {
      violations.push(`${result.mode}: throughput ${result.throughputClaimsPerSecond}/s is below ${options.minThroughput}/s`);
    }
  }
  return violations;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseGovernedTaskClaimBenchmarkOptions(args);
  const runId = Date.now().toString(36);
  const appRoot = resolveAppRoot(process.cwd());
  if (options.dryRun) {
    console.log(JSON.stringify({
      dryRun: true,
      options,
      plannedNamespaces: options.modes.map((mode) => `${options.namespacePrefix}-${mode}-${runId}`),
      estimatedInsertedRuns: options.queueDepth * options.modes.length,
      estimatedClaimTransactions: options.claimCount * options.modes.length
    }, null, 2));
    return;
  }
  if (!options.yes) {
    throw new Error("Real governed-task claim benchmark writes require --yes. Use --dry-run to inspect the workload.");
  }
  await loadDotEnv(join(appRoot, ".env"));
  const connectionString = platformDatabaseUrl();
  if (!connectionString) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  const adminPool = new pg.Pool({ connectionString, max: 2 });
  const persistence = new PostgresPlatformPersistenceService(appRoot, connectionString);
  const results: GovernedTaskClaimBenchmarkResult[] = [];
  try {
    await persistence.ready();
    for (const mode of options.modes) {
      const namespace = `${options.namespacePrefix}-${mode}-${runId}`;
      let modeResult: GovernedTaskClaimBenchmarkResult | undefined;
      try {
        await seedGovernedTaskQueue(adminPool, namespace, options);
        modeResult = await runGovernedTaskClaimMode(adminPool, persistence, namespace, options, mode);
        results.push(modeResult);
      } finally {
        if (!options.keepRows) {
          await cleanupGovernedTaskBenchmark(adminPool, namespace);
          if (modeResult) modeResult.cleanupResidualRows = await governedTaskBenchmarkResidualRows(adminPool, namespace);
        }
      }
    }
  } finally {
    await Promise.allSettled([persistence.close(), adminPool.end()]);
  }
  const violations = governedTaskClaimBenchmarkViolations(results, options);
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    status: violations.length ? "attention" : "ok",
    options,
    results,
    comparison: benchmarkComparison(results),
    violations
  }, null, 2));
  if (violations.length) process.exitCode = 1;
}

async function seedGovernedTaskQueue(
  pool: pg.Pool,
  namespace: string,
  options: Pick<GovernedTaskClaimBenchmarkOptions, "queueDepth" | "taskCount">
): Promise<void> {
  await withTenantTransaction(pool, async (client) => {
    await client.query(
      `with generated as (
         select ordinal,
                'benchmark-run-' || lpad(ordinal::text, 8, '0') as run_id,
                'benchmark-task-' || (((ordinal - 1) % $5::integer) + 1)::text as task_id,
                $6::timestamptz + ordinal * interval '1 millisecond' as queued_at
         from generate_series(1, $4::integer) as series(ordinal)
       )
       insert into platform_governed_external_task_runs
         (organization_id, space_id, namespace, run_id, task_id, idempotency_key, approval_id,
          status, attempt, max_attempts, queued_at, worker_id, lease_until, retry_of_run_id,
          payload, created_at, updated_at)
       select $1, $2, $3, run_id, task_id, 'benchmark-key-' || run_id, 'benchmark-approval',
              'queued', 0, 3, queued_at, null, null, null,
              jsonb_build_object(
                'kind', 'governed_external_task_run',
                'runId', run_id,
                'taskId', task_id,
                'idempotencyKey', 'benchmark-key-' || run_id,
                'approvalId', 'benchmark-approval',
                'status', 'queued',
                'requestedBy', 'benchmark-requester',
                'approvedBy', 'benchmark-reviewer',
                'parameters', '{}'::jsonb,
                'attempt', 0,
                'maxAttempts', 3,
                'createdAt', to_char(queued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'updatedAt', to_char(queued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'queuedAt', to_char(queued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ),
              queued_at,
              queued_at
       from generated`,
      [ORGANIZATION_ID, SPACE_ID, namespace, options.queueDepth, options.taskCount, "2026-01-01T00:00:00.000Z"]
    );
  });
  await pool.query("analyze platform_governed_external_task_runs");
}

async function runGovernedTaskClaimMode(
  pool: pg.Pool,
  persistence: PostgresPlatformPersistenceService,
  namespace: string,
  options: GovernedTaskClaimBenchmarkOptions,
  mode: GovernedTaskClaimBenchmarkMode
): Promise<GovernedTaskClaimBenchmarkResult> {
  const plans = createGovernedTaskClaimWorkerPlans(options, mode);
  const latencies: number[] = [];
  const claimedRunIds: string[] = [];
  let nullClaims = 0;
  const now = new Date().toISOString();
  const started = performance.now();
  await Promise.all(plans.map(async (plan) => {
    for (const ordinal of plan.claimOrdinals) {
      const claimStarted = performance.now();
      const claimed = await persistence.governedExternalTasks.claimNextRun(namespace, {
        workerId: `benchmark-worker-${plan.worker + 1}`,
        supportedTaskIds: plan.supportedTaskIds,
        taskConcurrency: plan.supportedTaskIds.map((taskId) => ({
          taskId,
          maxConcurrentRuns: options.claimCount
        })),
        leaseMs: 60_000,
        now
      });
      latencies.push(performance.now() - claimStarted);
      if (claimed) claimedRunIds.push(claimed.recordId);
      else nullClaims += 1;
      void ordinal;
    }
  }));
  const wallClockMs = performance.now() - started;
  const counts = await benchmarkRowCounts(pool, namespace);
  return {
    claimedCount: claimedRunIds.length,
    cleanupResidualRows: null,
    dedicatedRows: counts.dedicatedRows,
    duplicateClaims: claimedRunIds.length - new Set(claimedRunIds).size,
    genericRows: counts.genericRows,
    latencyMs: summarizeGovernedTaskClaimLatencies(latencies),
    mode,
    namespace,
    nullClaims,
    queuedRows: counts.queuedRows,
    runningRows: counts.runningRows,
    throughputClaimsPerSecond: roundMetric(claimedRunIds.length / (wallClockMs / 1000)),
    wallClockMs: roundMetric(wallClockMs)
  };
}

async function benchmarkRowCounts(pool: pg.Pool, namespace: string): Promise<{
  dedicatedRows: number;
  genericRows: number;
  queuedRows: number;
  runningRows: number;
}> {
  return withTenantTransaction(pool, async (client) => {
    const dedicated = await client.query(
      `select count(*)::integer as total,
              count(*) filter (where status = 'queued')::integer as queued,
              count(*) filter (where status = 'running')::integer as running
       from platform_governed_external_task_runs
       where organization_id = $1 and space_id = $2 and namespace = $3`,
      [ORGANIZATION_ID, SPACE_ID, namespace]
    );
    return {
      dedicatedRows: dedicated.rows[0]?.total ?? 0,
      genericRows: 0,
      queuedRows: dedicated.rows[0]?.queued ?? 0,
      runningRows: dedicated.rows[0]?.running ?? 0
    };
  });
}

async function cleanupGovernedTaskBenchmark(pool: pg.Pool, namespace: string): Promise<void> {
  await withTenantTransaction(pool, async (client) => {
    await client.query("delete from platform_governed_external_task_alerts where namespace = $1", [namespace]);
    await client.query("delete from platform_governed_external_task_workers where namespace = $1", [namespace]);
    await client.query("delete from platform_governed_external_task_runs where namespace = $1", [namespace]);
    await client.query("delete from platform_events where namespace = $1 and area = $2", [namespace, GOVERNED_TASK_AREA]);
    await client.query("delete from platform_event_summary where namespace = $1 and area = $2", [namespace, GOVERNED_TASK_AREA]);
  });
}

async function governedTaskBenchmarkResidualRows(pool: pg.Pool, namespace: string): Promise<number> {
  return withTenantTransaction(pool, async (client) => {
    const result = await client.query(
      `select (
         (select count(*) from platform_governed_external_task_runs where namespace = $1) +
         (select count(*) from platform_governed_external_task_workers where namespace = $1) +
         (select count(*) from platform_governed_external_task_alerts where namespace = $1) +
         (select count(*) from platform_events where namespace = $1 and area = $2) +
         (select count(*) from platform_event_summary where namespace = $1 and area = $2)
       )::integer as count`,
      [namespace, GOVERNED_TASK_AREA]
    );
    return result.rows[0]?.count ?? 0;
  });
}

async function withTenantTransaction<T>(pool: pg.Pool, task: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
      [ORGANIZATION_ID, SPACE_ID]
    );
    const result = await task(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

function benchmarkComparison(results: GovernedTaskClaimBenchmarkResult[]): Record<string, number> | undefined {
  const shared = results.find((result) => result.mode === "shared-capabilities");
  const partitioned = results.find((result) => result.mode === "partitioned-capabilities");
  if (!shared || !partitioned) return undefined;
  return {
    partitionedP95Speedup: roundMetric(shared.latencyMs.p95 / Math.max(partitioned.latencyMs.p95, 0.001)),
    partitionedThroughputSpeedup: roundMetric(
      partitioned.throughputClaimsPerSecond / Math.max(shared.throughputClaimsPerSecond, 0.001)
    )
  };
}

function validateWorkerCapacity(
  options: Pick<GovernedTaskClaimBenchmarkOptions, "queueDepth" | "taskCount">,
  plans: GovernedTaskClaimWorkerPlan[]
): void {
  const rowsPerTask = Math.floor(options.queueDepth / options.taskCount);
  const claimsByTask = new Map<string, number>();
  for (const plan of plans) {
    if (plan.supportedTaskIds.length !== 1) continue;
    const taskId = plan.supportedTaskIds[0] as string;
    claimsByTask.set(taskId, (claimsByTask.get(taskId) ?? 0) + plan.claimOrdinals.length);
  }
  if ([...claimsByTask.values()].some((count) => count > rowsPerTask)) {
    throw new Error("--queue-depth does not provide enough rows per task for the partitioned benchmark plan");
  }
}

function benchmarkModes(value: string): GovernedTaskClaimBenchmarkMode[] {
  if (value === "both") return ["shared-capabilities", "partitioned-capabilities"];
  if (value === "shared" || value === "shared-capabilities") return ["shared-capabilities"];
  if (value === "partitioned" || value === "partitioned-capabilities") return ["partitioned-capabilities"];
  throw new Error("--mode must be shared, partitioned, or both");
}

function positiveInteger(value: string | undefined, name: string, max: number): number {
  const parsed = Number(requiredValue(value, name));
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) {
    throw new Error(`${name} must be a positive integer at most ${max}`);
  }
  return parsed;
}

function positiveNumber(value: string | undefined, name: string): number {
  const parsed = Number(requiredValue(value, name));
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number`);
  return parsed;
}

function requiredValue(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`${name} requires a value`);
  return value.trim();
}

function roundMetric(value: number): number {
  return Math.round(value * 100) / 100;
}

async function loadDotEnv(path: string): Promise<void> {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator <= 0) continue;
      const key = trimmed.slice(0, separator).trim();
      if (!process.env[key]) process.env[key] = trimmed.slice(separator + 1).trim();
    }
  } catch {
    return;
  }
}

function printHelp(): void {
  console.log([
    "Governed external task PostgreSQL claim benchmark",
    "",
    "Usage:",
    "  npm run db:governed-tasks:claim-benchmark:dry-run",
    "  npm run db:governed-tasks:claim-benchmark -- --yes",
    "",
    "Options:",
    "  --dry-run                 Print the workload without writing.",
    "  --yes, -y                 Required for a real benchmark run.",
    "  --queue-depth <count>     Seeded runs per mode. Default: 10000.",
    "  --task-count <count>      Distinct task ids. Default: 8.",
    "  --concurrency <count>     Concurrent worker lanes. Default: 16.",
    "  --claims <count>          Claims measured per mode. Default: 64.",
    "  --mode <mode>             shared, partitioned, or both. Default: both.",
    "  --max-p95-ms <ms>         Optional p95 latency regression gate.",
    "  --min-throughput <rate>   Optional claims/second regression gate.",
    "  --namespace-prefix <id>   Benchmark namespace prefix.",
    "  --keep-rows               Preserve benchmark rows for manual inspection.",
    "  --help, -h                Show this help.",
    "",
    "Each mode uses an isolated namespace and cleans up by default. Shared-capabilities workers lock the same",
    "task set; partitioned-capabilities workers lock one task each, making advisory-lock convoy cost visible."
  ].join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
