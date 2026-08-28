import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

import { retentionArchiveProbeFamilyIds } from "./run_foundry_platform_db_retention_archive_probe.mjs";
import { scaleEvidenceProfileMinimums } from "./run_foundry_platform_db_scale_evidence.mjs";

export const defaultScaleGateOptions = {
  queryPlanRows: 10_000,
  queryPlanMinActualRows: 10,
  queryPlanProductionSeedRows: 100_000,
  queryPlanProductionSeedMinRows: 100_000,
  archiveRows: 5_000,
  archiveLimitRows: 5_000,
  benchmarkBatches: 100,
  benchmarkBatchSize: 200,
  benchmarkConcurrency: 10,
  minOperationsPerSecond: 100,
  minTotalOperations: 100_000,
  minWorkerCount: 10,
  scaleEvidenceProfile: "multi-hour",
  scaleEvidenceWithinMs: 604_800_000,
  requiredProductionSizedQueries: 0
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL scale gate",
    "",
    "Usage:",
    "  npm run db:scale:gate",
    "  npm run db:scale:gate -- --yes --isolated-database --strict",
    "  npm run db:scale:gate -- --yes --strict --query-plan-rows 10000 --archive-rows 5000",
    "  npm run db:scale:gate -- --yes --strict --query-plan-production-seed-rows 100000",
    "  npm run db:scale:gate -- --yes --strict --require-production-sized-queries 1",
    "  npm run db:scale:gate -- --yes --strict --benchmark-batches 100 --benchmark-batch-size 200 --benchmark-concurrency 10",
    "  npm run db:scale:gate -- --yes --strict --scale-evidence-profile multi-hour --scale-evidence-within-ms 604800000",
    "  npm run db:scale:gate:help",
    "  npm run db:scale:gate:test",
    "",
    "Behavior:",
    "  Defaults to dry-run and prints the unified large-storage gate command plan.",
    "  With --yes, runs readiness, storage, capacity, conflict-key, materialization, projection, lock, query-plan, production-data index review, and maintenance checks.",
    "  With --yes, also checks that recent completed production-duration scale evidence exists.",
    "  Use --require-production-sized-queries to reject production review or completed scale evidence that never touches production-sized hot read paths.",
    "  Completed scale evidence must also include query-plan probe production-review fixture proof for the selected profile.",
    "  Completed scale evidence must also include archive/export family coverage, exported-row proof, and zero archive residual rows.",
    "  Completed scale evidence must also prove benchmark cleanup left zero residual rows.",
    "  Maintenance evidence must report zero partition parent rebuilds, zero missing child ranges, and complete child-partition statement application.",
    "  With --yes, also runs high-cardinality query-plan probe with rollback-scoped production-review proof, cleanup-after production seed proof, archive/export probe, and benchmark soak.",
    "  The persistent production-sized seed additionally requires --isolated-database; shared and production databases must use rollback probes and live read-only review instead.",
    "  The archive/export probe must cover every non-core retention family, export the requested probe rows, and leave zero residual rows.",
    "  The mutation probes are rollback-scoped or benchmark-namespace scoped and keep their own cleanup verification.",
    "  Use --strict to fail when any child gate fails or reports a non-ok strict summary.",
    "  Skip flags exist only for emergency isolation; scheduled runs should keep every gate enabled.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL when --yes is supplied."
  ].join("\n"));
}

function positiveIntegerArg(args, name, fallback, max = 100_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parseScaleGateArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    skipReadiness: args.includes("--skip-readiness"),
    skipStorage: args.includes("--skip-storage"),
    skipCapacity: args.includes("--skip-capacity"),
    skipConflictKeys: args.includes("--skip-conflict-keys"),
    skipMaterializations: args.includes("--skip-materializations"),
    skipProjections: args.includes("--skip-projections"),
    skipLocks: args.includes("--skip-locks"),
    skipQueryPlans: args.includes("--skip-query-plans"),
    skipMaintenance: args.includes("--skip-maintenance"),
    skipScaleEvidenceStatus: args.includes("--skip-scale-evidence-status"),
    skipQueryPlanProbe: args.includes("--skip-query-plan-probe"),
    skipQueryPlanProductionSeed: args.includes("--skip-query-plan-production-seed"),
    skipArchiveProbe: args.includes("--skip-archive-probe"),
    skipBenchmarkSoak: args.includes("--skip-benchmark-soak"),
    isolatedDatabase: args.includes("--isolated-database"),
    queryPlanRows: positiveIntegerArg(args, "--query-plan-rows", defaultScaleGateOptions.queryPlanRows),
    queryPlanMinActualRows: positiveIntegerArg(
      args,
      "--query-plan-min-actual-rows",
      defaultScaleGateOptions.queryPlanMinActualRows
    ),
    queryPlanProductionSeedRows: positiveIntegerArg(
      args,
      "--query-plan-production-seed-rows",
      defaultScaleGateOptions.queryPlanProductionSeedRows,
      1_000_000
    ),
    queryPlanProductionSeedMinRows: positiveIntegerArg(
      args,
      "--query-plan-production-seed-min-rows",
      defaultScaleGateOptions.queryPlanProductionSeedMinRows,
      1_000_000
    ),
    archiveRows: positiveIntegerArg(args, "--archive-rows", defaultScaleGateOptions.archiveRows),
    archiveLimitRows: positiveIntegerArg(args, "--archive-limit", defaultScaleGateOptions.archiveLimitRows),
    benchmarkBatches: positiveIntegerArg(args, "--benchmark-batches", defaultScaleGateOptions.benchmarkBatches, 10_000),
    benchmarkBatchSize: positiveIntegerArg(
      args,
      "--benchmark-batch-size",
      defaultScaleGateOptions.benchmarkBatchSize,
      100_000
    ),
    benchmarkConcurrency: positiveIntegerArg(
      args,
      "--benchmark-concurrency",
      defaultScaleGateOptions.benchmarkConcurrency,
      256
    ),
    minOperationsPerSecond: positiveIntegerArg(
      args,
      "--min-ops-per-second",
      defaultScaleGateOptions.minOperationsPerSecond
    ),
    minTotalOperations: positiveIntegerArg(args, "--min-total-operations", defaultScaleGateOptions.minTotalOperations),
    minWorkerCount: positiveIntegerArg(args, "--min-worker-count", defaultScaleGateOptions.minWorkerCount, 10_000),
    scaleEvidenceProfile: stringArg(args, "--scale-evidence-profile", defaultScaleGateOptions.scaleEvidenceProfile),
    scaleEvidenceWithinMs: positiveIntegerArg(
      args,
      "--scale-evidence-within-ms",
      defaultScaleGateOptions.scaleEvidenceWithinMs,
      31_536_000_000
    ),
    requiredProductionSizedQueries: nonNegativeIntegerArg(
      args,
      "--require-production-sized-queries",
      defaultScaleGateOptions.requiredProductionSizedQueries,
      10_000
    )
  };
}

function nonNegativeIntegerArg(args, name, fallback, max = 100_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

function npmExecutable() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function npmRunArgs(script, forwardedArgs = []) {
  return ["run", script, ...(forwardedArgs.length ? ["--", ...forwardedArgs] : [])];
}

function gateCommand(id, description, script, args = []) {
  return {
    id,
    description,
    command: npmExecutable(),
    args: npmRunArgs(script, args)
  };
}

function pushMinimumArg(args, name, value) {
  if (Number.isFinite(Number(value))) {
    args.push(name, String(value));
  }
}

export function assertScaleGateIsolation(options) {
  if (options.execute && !options.skipQueryPlanProductionSeed && !options.isolatedDatabase) {
    throw new Error("executing the production-sized scale gate requires --isolated-database unless the persistent seed is explicitly skipped");
  }
}

export function buildScaleGateCommandPlan(options) {
  const commands = [];
  if (!options.skipReadiness) {
    commands.push(gateCommand("readiness", "schema baseline and critical-index readiness", "db:readiness:status"));
  }
  if (!options.skipStorage) {
    commands.push(gateCommand("storage", "high-growth storage and compaction pressure", "db:storage:status:strict"));
  }
  if (!options.skipCapacity) {
    commands.push(gateCommand("capacity", "capacity, bloat-pressure, stale-statistics, and index-usage diagnostics", "db:capacity:status:strict"));
  }
  if (!options.skipConflictKeys) {
    commands.push(gateCommand("conflict-keys", "tenant-scoped idempotency and ref-table indexes", "db:conflict-keys:status:strict"));
  }
  if (!options.skipMaterializations) {
    commands.push(gateCommand("materializations", "materialization queue backlog and lease health", "db:materializations:status:strict"));
  }
  if (!options.skipProjections) {
    commands.push(gateCommand("projections", "projection checkpoint lag and lease health", "db:projections:status:strict"));
  }
  if (!options.skipLocks) {
    commands.push(gateCommand("locks", "lock pressure and long transactions", "db:locks:status:strict"));
  }
  if (!options.skipQueryPlans) {
    commands.push(gateCommand("query-plans", "hot read query plans on current data", "db:query-plans:status:strict"));
    const productionReviewArgs = [];
    if (Number(options.requiredProductionSizedQueries) > 0) {
      productionReviewArgs.push("--require-production-sized-queries", String(options.requiredProductionSizedQueries));
    }
    commands.push(gateCommand("query-plan-production-review", "production-data hot read index review", "db:query-plans:production-review:strict", productionReviewArgs));
  }
  if (!options.skipMaintenance) {
    commands.push(gateCommand("maintenance", "scheduled dry-run maintenance plan with strict findings", "db:maintenance:run", ["--strict"]));
  }
  if (!options.skipScaleEvidenceStatus) {
    const scaleEvidenceMinimums = scaleEvidenceProfileMinimums(options.scaleEvidenceProfile);
    const scaleEvidenceStatusArgs = [
      "--strict",
      "--require-completed-profile",
      options.scaleEvidenceProfile,
      "--require-completed-within-ms",
      String(options.scaleEvidenceWithinMs)
    ];
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-query-plan-iterations", scaleEvidenceMinimums?.queryPlanIterations);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-query-plan-interval-ms", scaleEvidenceMinimums?.queryPlanIntervalMs);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-query-plan-rows", scaleEvidenceMinimums?.queryPlanProbeRows);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-query-plan-actual-rows", scaleEvidenceMinimums?.queryPlanMinActualRows);
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-min-query-plan-probe-production-review-sized-queries",
      scaleEvidenceMinimums?.queryPlanProductionReviewRequiredQueries
    );
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-min-query-plan-production-seed-rows",
      scaleEvidenceMinimums?.queryPlanProductionSeedRows
    );
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-min-query-plan-production-seed-review-sized-queries",
      scaleEvidenceMinimums?.queryPlanProductionReviewRequiredQueries
    );
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-max-query-plan-production-seed-cleanup-residual-rows",
      scaleEvidenceMinimums?.queryPlanProductionSeedCleanupResidualRowsMax
    );
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-benchmark-iterations", scaleEvidenceMinimums?.benchmarkIterations);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-benchmark-interval-ms", scaleEvidenceMinimums?.benchmarkIntervalMs);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-benchmark-batches", scaleEvidenceMinimums?.benchmarkBatches);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-benchmark-batch-size", scaleEvidenceMinimums?.benchmarkBatchSize);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-benchmark-concurrency", scaleEvidenceMinimums?.benchmarkConcurrency);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-series-total-operations", scaleEvidenceMinimums?.minSeriesTotalOperations);
    pushMinimumArg(scaleEvidenceStatusArgs, "--require-completed-min-worker-count", scaleEvidenceMinimums?.minWorkerCount);
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-max-benchmark-cleanup-residual-rows",
      scaleEvidenceMinimums?.benchmarkCleanupResidualRowsMax
    );
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-min-archive-probe-families",
      scaleEvidenceMinimums?.archiveProbeFamilies
    );
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-min-archive-probe-rows",
      scaleEvidenceMinimums?.archiveProbeExportedRows
    );
    pushMinimumArg(
      scaleEvidenceStatusArgs,
      "--require-completed-max-archive-probe-residual-rows",
      scaleEvidenceMinimums?.archiveProbeResidualRowsMax
    );
    if (Number(options.requiredProductionSizedQueries) > 0) {
      scaleEvidenceStatusArgs.push(
        "--require-completed-min-production-review-sized-queries",
        String(options.requiredProductionSizedQueries)
      );
    }
    commands.push(gateCommand("scale-evidence-status", "recent completed production-duration scale evidence", "db:scale:evidence:status", scaleEvidenceStatusArgs));
  }
  if (!options.skipQueryPlanProbe) {
    const productionReviewProbeRequiredQueries = Math.max(1, Math.floor(Number(options.requiredProductionSizedQueries) || 0));
    commands.push(gateCommand("query-plan-probe", "rollback-scoped high-cardinality query-plan proof", "db:query-plans:probe", [
      "--yes",
      "--strict",
      "--rows",
      String(options.queryPlanRows),
      "--min-actual-rows",
      String(options.queryPlanMinActualRows),
      "--include-production-review",
      "--production-min-rows",
      String(options.queryPlanRows),
      "--require-production-sized-queries",
      String(productionReviewProbeRequiredQueries)
    ]));
  }
  if (!options.skipQueryPlanProductionSeed) {
    const productionSeedRequiredQueries = Math.max(1, Math.floor(Number(options.requiredProductionSizedQueries) || 0));
    commands.push(gateCommand("query-plan-production-seed", "persistent production-sized query-plan proof with same-run cleanup", "db:query-plans:production-seed", [
      "--yes",
      ...(options.isolatedDatabase ? ["--isolated-database"] : []),
      "--cleanup-after",
      "--rows",
      String(options.queryPlanProductionSeedRows),
      "--production-min-rows",
      String(options.queryPlanProductionSeedMinRows),
      "--require-production-sized-queries",
      String(productionSeedRequiredQueries)
    ]));
  }
  if (!options.skipArchiveProbe) {
    commands.push(gateCommand("archive-probe", "rollback-scoped archive/export proof for retention families", "db:retention:archive:probe", [
      "--yes",
      "--strict",
      "--rows",
      String(options.archiveRows),
      "--limit",
      String(options.archiveLimitRows)
    ]));
  }
  if (!options.skipBenchmarkSoak) {
    commands.push(gateCommand("benchmark-soak", "mixed object/file concurrent write soak with cleanup proof", "db:benchmark:soak", [
      "--yes",
      "--strict",
      "--batches",
      String(options.benchmarkBatches),
      "--batch-size",
      String(options.benchmarkBatchSize),
      "--concurrency",
      String(options.benchmarkConcurrency),
      "--min-ops-per-second",
      String(options.minOperationsPerSecond),
      "--min-total-operations",
      String(options.minTotalOperations),
      "--min-worker-count",
      String(options.minWorkerCount)
    ]));
  }
  return commands;
}

export function parseJsonOutput(output) {
  const lines = String(output ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().startsWith("{"));
  if (start < 0) return undefined;
  return JSON.parse(lines.slice(start).join("\n"));
}

async function runCommand(command, args, options = {}) {
  return await new Promise((resolve) => {
    const useWindowsCmd = process.platform === "win32" && command.endsWith(".cmd");
    const resolvedCommand = useWindowsCmd ? process.env.ComSpec ?? "cmd.exe" : command;
    const resolvedArgs = useWindowsCmd ? ["/d", "/s", "/c", command, ...args] : args;
    const child = spawn(resolvedCommand, resolvedArgs, {
      cwd: options.cwd ?? process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (exitCode) => {
      let parsed;
      let parseError;
      try {
        parsed = parseJsonOutput(stdout);
      } catch (error) {
        parseError = error instanceof Error ? error.message : String(error);
      }
      resolve({
        command,
        args,
        exitCode: exitCode ?? 1,
        stdout,
        stderr,
        parsed,
        parseError
      });
    });
    child.on("error", (error) => {
      resolve({
        command,
        args,
        exitCode: 1,
        stdout,
        stderr,
        error: error.message
      });
    });
  });
}

function statusOf(parsed) {
  return parsed?.summary?.status ?? parsed?.status ?? parsed?.summary?.readinessStatus ?? "unknown";
}

function archiveProbeEvidence(parsed) {
  if (!parsed) return undefined;
  return {
    status: parsed.summary?.status ?? parsed.status,
    familyIds: Array.isArray(parsed.plan?.familyIds) ? parsed.plan.familyIds : [],
    fixtureFamilies: Number(parsed.summary?.fixtureFamilies ?? 0),
    expectedProbeRowsPerFamily: Number(parsed.summary?.expectedProbeRowsPerFamily ?? 0),
    exportedProbeRows: Number(parsed.summary?.exportedProbeRows ?? 0),
    residualRows: Number(parsed.summary?.residualRows ?? 0),
    reasons: Array.isArray(parsed.summary?.reasons) ? parsed.summary.reasons : []
  };
}

function maintenanceEvidence(parsed) {
  if (!parsed) return undefined;
  const summary = parsed.summary ?? {};
  return {
    status: summary.status ?? parsed.status,
    partitionStatus: summary.partitionStatus,
    partitionParentRebuildFamilies: Number(summary.partitionParentRebuildFamilies ?? 0),
    partitionChildPartitions: Number(summary.partitionChildPartitions ?? 0),
    partitionStatements: Number(summary.partitionStatements ?? 0),
    partitionExecutedStatements: Number(summary.partitionExecutedStatements ?? 0)
  };
}

function scaleEvidenceStatusEvidence(parsed) {
  if (!parsed) return undefined;
  const requiredCompleted = parsed.requiredCompleted ?? {};
  const actualContract = parsed.requiredCompletedActualEvidenceContract ?? {};
  const actual = actualContract.actual ?? {};
  return {
    status: parsed.status ?? parsed.summary?.status,
    requiredCompletedStatus: requiredCompleted.status,
    requiredCompletedProfile: requiredCompleted.profile,
    requiredCompletedActualEvidenceStatus: actualContract.status,
    queryPlanOkSnapshots: Number(actual.queryPlanOkSnapshots ?? requiredCompleted.queryPlanOkSnapshots ?? 0),
    queryPlanAttentionSnapshots: Number(actual.queryPlanAttentionSnapshots ?? requiredCompleted.queryPlanAttentionSnapshots ?? 0),
    queryPlanCriticalSnapshots: Number(actual.queryPlanCriticalSnapshots ?? requiredCompleted.queryPlanCriticalSnapshots ?? 0),
    benchmarkOkSnapshots: Number(actual.benchmarkOkSnapshots ?? requiredCompleted.benchmarkOkSnapshots ?? 0),
    benchmarkAttentionSnapshots: Number(actual.benchmarkAttentionSnapshots ?? requiredCompleted.benchmarkAttentionSnapshots ?? 0),
    benchmarkCriticalSnapshots: Number(actual.benchmarkCriticalSnapshots ?? requiredCompleted.benchmarkCriticalSnapshots ?? 0),
    actualEvidenceFindingFields: Array.isArray(actualContract.findings)
      ? actualContract.findings.map((finding) => finding.field).filter(Boolean)
      : []
  };
}

function compactCommandResult(command, result) {
  const compact = {
    id: command.id,
    description: command.description,
    command: command.command,
    args: command.args,
    exitCode: result.exitCode,
    status: statusOf(result.parsed),
    parseError: result.parseError,
    error: result.error
  };
  if (command.id === "archive-probe") {
    compact.archiveProbe = archiveProbeEvidence(result.parsed);
  }
  if (command.id === "maintenance") {
    compact.maintenance = maintenanceEvidence(result.parsed);
  }
  if (command.id === "scale-evidence-status") {
    compact.scaleEvidenceStatus = scaleEvidenceStatusEvidence(result.parsed);
  }
  return compact;
}

function addFinding(findings, severity, code, message, gateId) {
  findings.push({ severity, code, message, gateId });
}

function summarizeArchiveProbeEvidence(result, findings) {
  if (result.id !== "archive-probe") return;
  const evidence = result.archiveProbe;
  if (!evidence) {
    addFinding(findings, "critical", "archive_probe_evidence_missing", "archive probe did not expose structured probe evidence", result.id);
    return;
  }

  const expectedFamilyIds = [...retentionArchiveProbeFamilyIds].sort();
  const actualFamilyIds = [...evidence.familyIds].sort();
  if (actualFamilyIds.length !== expectedFamilyIds.length || actualFamilyIds.some((id, index) => id !== expectedFamilyIds[index])) {
    addFinding(findings, "critical", "archive_probe_family_coverage_mismatch", "archive probe did not cover every non-core watched retention family", result.id);
  }
  if (evidence.fixtureFamilies !== expectedFamilyIds.length) {
    addFinding(findings, "critical", "archive_probe_fixture_family_count_mismatch", "archive probe fixture family count does not match the expected non-core retention family count", result.id);
  }
  const expectedRows = evidence.fixtureFamilies * evidence.expectedProbeRowsPerFamily;
  if (evidence.expectedProbeRowsPerFamily <= 0 || evidence.exportedProbeRows < expectedRows) {
    addFinding(findings, "critical", "archive_probe_rows_below_expected", "archive probe exported fewer probe rows than requested", result.id);
  }
  if (evidence.residualRows !== 0) {
    addFinding(findings, "critical", "archive_probe_residual_rows", "archive probe left rollback-scoped residual rows", result.id);
  }
  if (evidence.reasons.length > 0) {
    addFinding(findings, "critical", "archive_probe_reported_reasons", "archive probe reported attention reasons", result.id);
  }
}

function summarizeMaintenanceEvidence(result, findings) {
  if (result.id !== "maintenance") return;
  const evidence = result.maintenance;
  if (!evidence) {
    addFinding(findings, "critical", "maintenance_evidence_missing", "maintenance gate did not expose structured partition evidence", result.id);
    return;
  }
  if (evidence.partitionParentRebuildFamilies > 0) {
    addFinding(findings, "critical", "maintenance_partition_parent_rebuild", "maintenance gate found partition families that still require parent-table rebuild review", result.id);
  }
  if (evidence.partitionChildPartitions > 0 || evidence.partitionStatements > 0) {
    addFinding(findings, "critical", "maintenance_partition_child_ranges_missing", "maintenance gate found missing child partition ranges", result.id);
  }
  if (
    evidence.partitionStatements > 0
    && evidence.partitionExecutedStatements !== evidence.partitionStatements
  ) {
    addFinding(findings, "critical", "maintenance_partition_child_apply_incomplete", "maintenance gate did not execute every planned child partition statement", result.id);
  }
}

function summarizeScaleEvidenceStatus(result, findings) {
  if (result.id !== "scale-evidence-status") return;
  const evidence = result.scaleEvidenceStatus;
  if (!evidence) {
    addFinding(findings, "critical", "scale_evidence_status_evidence_missing", "scale evidence status gate did not expose structured completed-run evidence", result.id);
    return;
  }
  if (evidence.requiredCompletedStatus && !evidence.requiredCompletedActualEvidenceStatus) {
    addFinding(findings, "critical", "scale_evidence_actual_contract_missing", "scale evidence status gate did not expose the completed-run actual evidence contract", result.id);
  }
  if (evidence.requiredCompletedActualEvidenceStatus && evidence.requiredCompletedActualEvidenceStatus !== "ok") {
    addFinding(findings, "critical", "scale_evidence_actual_contract_not_ok", "scale evidence completed-run actual evidence contract is not ok", result.id);
  }
  if (
    evidence.queryPlanAttentionSnapshots > 0
    || evidence.queryPlanCriticalSnapshots > 0
    || evidence.benchmarkAttentionSnapshots > 0
    || evidence.benchmarkCriticalSnapshots > 0
  ) {
    addFinding(findings, "critical", "scale_evidence_child_window_quality", "scale evidence completed-run child windows include attention or critical snapshots", result.id);
  }
}

export function summarizeScaleGateRun(run) {
  const findings = [];
  if (!run.execute) {
    return {
      status: "planned",
      execute: false,
      plannedChecks: run.commands.length,
      executedChecks: 0,
      failedChecks: 0,
      findings: []
    };
  }

  for (const result of run.results) {
    if (result.exitCode !== 0) {
      addFinding(findings, "critical", "gate_failed", "scale gate child command returned a non-zero exit code", result.id);
    }
    if (result.parseError) {
      addFinding(findings, "critical", "gate_json_parse_failed", "scale gate child command did not return parseable JSON", result.id);
    }
    if (!result.parseError && result.status === "unknown") {
      addFinding(findings, "critical", "gate_json_missing", "scale gate child command did not return JSON evidence", result.id);
    }
    if (!["ok", "ready"].includes(result.status)) {
      addFinding(findings, "critical", "gate_status_not_ok", "scale gate child command reported a non-ok status", result.id);
    }
    summarizeMaintenanceEvidence(result, findings);
    summarizeArchiveProbeEvidence(result, findings);
    summarizeScaleEvidenceStatus(result, findings);
  }

  const maintenance = run.results.find((result) => result.id === "maintenance")?.maintenance;
  const archiveProbe = run.results.find((result) => result.id === "archive-probe")?.archiveProbe;
  const scaleEvidenceStatus = run.results.find((result) => result.id === "scale-evidence-status")?.scaleEvidenceStatus;

  return {
    status: findings.some((finding) => finding.severity === "critical") ? "critical" : "ok",
    execute: true,
    plannedChecks: run.commands.length,
    executedChecks: run.results.length,
    failedChecks: findings.filter((finding) => finding.code === "gate_failed").length,
    maintenancePartitionStatus: maintenance?.partitionStatus,
    maintenancePartitionParentRebuildFamilies: maintenance?.partitionParentRebuildFamilies,
    maintenancePartitionChildPartitions: maintenance?.partitionChildPartitions,
    maintenancePartitionStatements: maintenance?.partitionStatements,
    maintenancePartitionExecutedStatements: maintenance?.partitionExecutedStatements,
    archiveProbeFamilies: archiveProbe?.fixtureFamilies,
    archiveProbeExpectedRowsPerFamily: archiveProbe?.expectedProbeRowsPerFamily,
    archiveProbeExportedRows: archiveProbe?.exportedProbeRows,
    archiveProbeResidualRows: archiveProbe?.residualRows,
    archiveProbeReasonCount: archiveProbe?.reasons?.length,
    scaleEvidenceRequiredCompletedProfile: scaleEvidenceStatus?.requiredCompletedProfile,
    scaleEvidenceRequiredCompletedStatus: scaleEvidenceStatus?.requiredCompletedStatus,
    scaleEvidenceActualContractStatus: scaleEvidenceStatus?.requiredCompletedActualEvidenceStatus,
    scaleEvidenceQueryPlanOkSnapshots: scaleEvidenceStatus?.queryPlanOkSnapshots,
    scaleEvidenceQueryPlanAttentionSnapshots: scaleEvidenceStatus?.queryPlanAttentionSnapshots,
    scaleEvidenceQueryPlanCriticalSnapshots: scaleEvidenceStatus?.queryPlanCriticalSnapshots,
    scaleEvidenceBenchmarkOkSnapshots: scaleEvidenceStatus?.benchmarkOkSnapshots,
    scaleEvidenceBenchmarkAttentionSnapshots: scaleEvidenceStatus?.benchmarkAttentionSnapshots,
    scaleEvidenceBenchmarkCriticalSnapshots: scaleEvidenceStatus?.benchmarkCriticalSnapshots,
    findings
  };
}

export async function runScaleGate(options) {
  const commands = buildScaleGateCommandPlan(options);
  if (!options.execute) {
    const run = { execute: false, commands, results: [] };
    return {
      ...run,
      summary: summarizeScaleGateRun(run)
    };
  }

  const results = [];
  for (const command of commands) {
    const rawResult = await runCommand(command.command, command.args);
    results.push(compactCommandResult(command, rawResult));
  }
  const run = { execute: true, commands, results };
  return {
    ...run,
    summary: summarizeScaleGateRun(run)
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseScaleGateArgs(args);
  assertScaleGateIsolation(options);
  const result = await runScaleGate(options);
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    strict: options.strict,
    options,
    commandPlan: result.commands,
    results: result.results,
    summary: result.summary
  }, null, 2));
  if (options.strict && result.summary.status !== "ok" && result.summary.status !== "planned") {
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
