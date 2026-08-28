import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES,
  DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS,
  runBoundedChildCommand
} from "./bounded_child_process.mjs";

export const defaultQueryPlanEvidenceOptions = {
  outputDir: "artifacts/db-query-plan-evidence",
  probeRows: 10_000,
  minActualRows: 10,
  requiredProductionSizedQueries: 1,
  commandTimeoutMs: DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS,
  maxCommandOutputBytes: DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES,
  iterations: 1,
  intervalMs: 0
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL query-plan evidence snapshot",
    "",
    "Usage:",
    "  npm run db:query-plans:evidence",
    "  npm run db:query-plans:evidence -- --strict",
    "  npm run db:query-plans:evidence -- --include-probe --yes --strict",
    "  npm run db:query-plans:evidence -- --include-probe --yes --probe-rows 10000 --min-actual-rows 10",
    "  npm run db:query-plans:evidence -- --iterations 12 --interval-ms 300000 --strict",
    "  npm run db:query-plans:evidence -- --iterations 3 --include-probe --yes --strict",
    "  npm run db:query-plans:evidence -- --iterations 12 --interval-ms 300000 --strict --resume-started-at 2026-06-20T00:00:00.000Z",
    "  npm run db:query-plans:evidence -- --output-dir artifacts/db-query-plan-evidence",
    "  npm run db:query-plans:evidence -- --no-write",
    "  npm run db:query-plans:evidence:series",
    "  npm run db:query-plans:evidence:help",
    "  npm run db:query-plans:evidence:test",
    "",
    "Behavior:",
    "  Runs the read-only db:query-plans:status check and writes a timestamped evidence report.",
    "  With --include-probe, also captures db:query-plans:probe evidence with rollback-scoped production-review proof; --yes is required before the probe writes rollback-scoped fixtures.",
    "  The probe uses --probe-rows as the fixture production-size threshold and requires at least one production-sized hot read unless --skip-production-review-probe is supplied.",
    "  Does not run the rollback-scoped high-cardinality probe unless --include-probe or --yes is supplied.",
    "  Writes latest.json and appends index.jsonl so query-plan health can be trended across scheduled runs.",
    "  Compares the current report with the previous latest.json when present and reports checked-query or attention-query regressions.",
    "  With --iterations greater than 1, repeats evidence collection and writes a series report, series-latest.json, and series-index.jsonl.",
    "  Series runs write a start manifest and progress JSONL; use --resume-started-at to reuse successful snapshot_completed rows and run only missing windows.",
    "  Every status/probe child has a bounded deadline and a shared stdout/stderr byte budget.",
    "",
    "Exit codes:",
    "  0  Evidence completed. With --strict, status/probe evidence stayed ok or planned.",
    "  1  With --strict, a child command failed, JSON evidence was missing, or query-plan attention/regression appeared.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function positiveIntegerArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

function nonNegativeIntegerArg(args, name, fallback, max = 86_400_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

export function parseQueryPlanEvidenceArgs(args) {
  const executeProbe = args.includes("--yes");
  const includeProbe = executeProbe
    || args.includes("--include-probe")
    || args.includes("--run-probe")
    || args.includes("--probe");
  return {
    strict: args.includes("--strict"),
    includeProbe,
    executeProbe,
    includeProductionReviewProbe: includeProbe ? !args.includes("--skip-production-review-probe") : undefined,
    requiredProductionSizedQueries: positiveIntegerArg(
      args,
      "--require-production-sized-queries",
      defaultQueryPlanEvidenceOptions.requiredProductionSizedQueries,
      1_000
    ),
    allowSeqscan: args.includes("--allow-seqscan"),
    writeArtifacts: !args.includes("--no-write"),
    outputDir: stringArg(args, "--output-dir", defaultQueryPlanEvidenceOptions.outputDir),
    probeRows: positiveIntegerArg(args, "--probe-rows", defaultQueryPlanEvidenceOptions.probeRows, 100_000),
    minActualRows: positiveIntegerArg(args, "--min-actual-rows", defaultQueryPlanEvidenceOptions.minActualRows, 100_000),
    commandTimeoutMs: positiveIntegerArg(
      args,
      "--command-timeout-ms",
      defaultQueryPlanEvidenceOptions.commandTimeoutMs,
      24 * 60 * 60 * 1_000
    ),
    maxCommandOutputBytes: positiveIntegerArg(
      args,
      "--max-command-output-bytes",
      defaultQueryPlanEvidenceOptions.maxCommandOutputBytes,
      256 * 1024 * 1024
    ),
    iterations: positiveIntegerArg(args, "--iterations", defaultQueryPlanEvidenceOptions.iterations, 10_000),
    intervalMs: nonNegativeIntegerArg(args, "--interval-ms", defaultQueryPlanEvidenceOptions.intervalMs),
    resumeStartedAt: stringArg(args, "--resume-started-at", undefined)
  };
}

function npmExecutable() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function npmRunArgs(script, forwardedArgs = []) {
  return ["run", script, ...(forwardedArgs.length ? ["--", ...forwardedArgs] : [])];
}

function evidenceCommand(id, description, script, args = []) {
  return {
    id,
    description,
    command: npmExecutable(),
    args: npmRunArgs(script, args)
  };
}

export function buildQueryPlanEvidenceCommandPlan(options = {}) {
  const statusArgs = [];
  if (options.strict) statusArgs.push("--strict");
  if (options.allowSeqscan) statusArgs.push("--allow-seqscan");
  const commands = [
    evidenceCommand("status", "read-only hot query-plan status evidence", "db:query-plans:status", statusArgs)
  ];
  if (options.includeProbe) {
    const probeArgs = [
      "--rows",
      String(options.probeRows ?? defaultQueryPlanEvidenceOptions.probeRows),
      "--min-actual-rows",
      String(options.minActualRows ?? defaultQueryPlanEvidenceOptions.minActualRows)
    ];
    if (options.executeProbe) probeArgs.unshift("--yes");
    if (options.strict && options.executeProbe) probeArgs.push("--strict");
    if (options.allowSeqscan) probeArgs.push("--allow-seqscan");
    if (options.includeProductionReviewProbe !== false) {
      probeArgs.push(
        "--include-production-review",
        "--production-min-rows",
        String(options.probeRows ?? defaultQueryPlanEvidenceOptions.probeRows),
        "--require-production-sized-queries",
        String(options.requiredProductionSizedQueries ?? defaultQueryPlanEvidenceOptions.requiredProductionSizedQueries)
      );
    }
    commands.push(evidenceCommand("probe", "rollback-scoped high-cardinality query-plan evidence with production-review proof", "db:query-plans:probe", probeArgs));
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
  return await runBoundedChildCommand(command, args, {
    ...options,
    parseOutput: parseJsonOutput
  });
}

function statusOf(parsed) {
  return parsed?.summary?.status ?? parsed?.status ?? "unknown";
}

function compactSummary(parsed) {
  if (!parsed) return undefined;
  const summary = parsed.summary ?? {};
  return {
    status: statusOf(parsed),
    mode: parsed.mode,
    checkedQueries: summary.checkedQueries,
    okQueries: summary.okQueries,
    attentionQueries: summary.attentionQueries,
    residualRows: summary.residualRows,
    productionReviewStatus: summary.productionReviewStatus,
    productionReviewProductionSizedQueries: summary.productionReviewProductionSizedQueries,
    productionReviewRequiredProductionSizedQueries: summary.productionReviewRequiredProductionSizedQueries,
    productionReviewCoverageSatisfied: summary.productionReviewCoverageSatisfied,
    findings: summary.findings
  };
}

function compactCommandResult(command, result) {
  return {
    id: command.id,
    description: command.description,
    command: command.command,
    args: command.args,
    exitCode: result.exitCode,
    status: statusOf(result.parsed),
    summary: compactSummary(result.parsed),
    timedOut: result.timedOut,
    outputLimitExceeded: result.outputLimitExceeded,
    parseError: result.parseError,
    error: result.error
  };
}

function numberField(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function addFinding(findings, severity, code, message, evidenceId) {
  findings.push({ severity, code, message, evidenceId });
}

function compareWithPrevious(summary, previousReport) {
  const previous = previousReport?.summary;
  if (!previous) {
    return {
      previousReportPath: undefined,
      statusCheckedQueryDelta: undefined,
      statusAttentionQueryDelta: undefined,
      probeCheckedQueryDelta: undefined,
      probeAttentionQueryDelta: undefined,
      findings: []
    };
  }
  const findings = [];
  const statusCheckedQueryDelta = summary.statusCheckedQueries - numberField(previous.statusCheckedQueries);
  const statusAttentionQueryDelta = summary.statusAttentionQueries - numberField(previous.statusAttentionQueries);
  const compareProbe = summary.probeStatus !== "skipped"
    && summary.probeStatus !== "planned"
    && previous.probeStatus !== "skipped"
    && previous.probeStatus !== "planned";
  const probeCheckedQueryDelta = compareProbe
    ? summary.probeCheckedQueries - numberField(previous.probeCheckedQueries)
    : undefined;
  const probeAttentionQueryDelta = compareProbe
    ? summary.probeAttentionQueries - numberField(previous.probeAttentionQueries)
    : undefined;
  if (statusCheckedQueryDelta < 0) {
    addFinding(findings, "attention", "query_plan_status_check_count_regressed", "read-only query-plan status checked fewer queries than the previous evidence snapshot", "status");
  }
  if (statusAttentionQueryDelta > 0) {
    addFinding(findings, "attention", "query_plan_status_attention_regressed", "read-only query-plan status has more attention queries than the previous evidence snapshot", "status");
  }
  if (compareProbe && probeCheckedQueryDelta < 0) {
    addFinding(findings, "attention", "query_plan_probe_check_count_regressed", "query-plan probe checked fewer queries than the previous evidence snapshot", "probe");
  }
  if (compareProbe && probeAttentionQueryDelta > 0) {
    addFinding(findings, "attention", "query_plan_probe_attention_regressed", "query-plan probe has more attention queries than the previous evidence snapshot", "probe");
  }
  return {
    previousReportPath: previousReport.artifacts?.reportPath,
    statusCheckedQueryDelta,
    statusAttentionQueryDelta,
    probeCheckedQueryDelta,
    probeAttentionQueryDelta,
    findings
  };
}

const okEvidenceStatuses = new Set(["ok", "planned"]);

export function summarizeQueryPlanEvidenceRun(run, previousReport) {
  const findings = [];
  for (const result of run.results) {
    if (result.timedOut) {
      addFinding(findings, "critical", "query_plan_evidence_command_timeout", "query-plan evidence child command exceeded its deadline", result.id);
    }
    if (result.outputLimitExceeded) {
      addFinding(findings, "critical", "query_plan_evidence_command_output_limit", "query-plan evidence child command exceeded its stdout/stderr byte budget", result.id);
    }
    if (result.exitCode !== 0) {
      addFinding(findings, "critical", "query_plan_evidence_command_failed", "query-plan evidence child command returned a non-zero exit code", result.id);
    }
    if (result.parseError) {
      addFinding(findings, "critical", "query_plan_evidence_json_parse_failed", "query-plan evidence child command did not return parseable JSON", result.id);
    }
    if (!result.parseError && result.status === "unknown") {
      addFinding(findings, "critical", "query_plan_evidence_json_missing", "query-plan evidence child command did not return JSON evidence", result.id);
    }
    if (!okEvidenceStatuses.has(result.status)) {
      addFinding(findings, "attention", "query_plan_evidence_status_not_ok", "query-plan evidence child command reported non-ok status", result.id);
    }
  }
  const statusResult = run.results.find((result) => result.id === "status");
  const probeResult = run.results.find((result) => result.id === "probe");
  const statusSummary = statusResult?.summary ?? {};
  const probeSummary = probeResult?.summary ?? {};
  const baseSummary = {
    status: "ok",
    plannedChecks: run.commands.length,
    executedChecks: run.results.length,
    failedChecks: run.results.filter((result) => result.exitCode !== 0).length,
    queryPlanStatus: statusResult?.status ?? "unknown",
    statusCheckedQueries: numberField(statusSummary.checkedQueries),
    statusAttentionQueries: numberField(statusSummary.attentionQueries),
    probeStatus: probeResult?.status ?? "skipped",
    probeCheckedQueries: numberField(probeSummary.checkedQueries),
    probeAttentionQueries: numberField(probeSummary.attentionQueries),
    probeResidualRows: numberField(probeSummary.residualRows),
    probeProductionReviewStatus: probeSummary.productionReviewStatus ?? "skipped",
    probeProductionReviewProductionSizedQueries: numberField(probeSummary.productionReviewProductionSizedQueries),
    probeProductionReviewRequiredProductionSizedQueries: numberField(probeSummary.productionReviewRequiredProductionSizedQueries),
    probeProductionReviewCoverageSatisfied: probeSummary.productionReviewCoverageSatisfied !== false
  };
  const comparison = compareWithPrevious(baseSummary, previousReport);
  findings.push(...comparison.findings);
  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";
  return {
    ...baseSummary,
    status,
    criticalFindings: findings.filter((finding) => finding.severity === "critical").length,
    attentionFindings: findings.filter((finding) => finding.severity === "attention").length,
    comparison,
    findings
  };
}

function safeTimestamp(timestamp) {
  return timestamp.replace(/[:.]/g, "-");
}

export function queryPlanEvidenceArtifactPaths(outputDir, checkedAt) {
  const resolvedOutputDir = resolve(outputDir);
  const fileName = `${safeTimestamp(checkedAt)}-query-plan-evidence.json`;
  return {
    outputDir: resolvedOutputDir,
    reportPath: join(resolvedOutputDir, fileName),
    indexPath: join(resolvedOutputDir, "index.jsonl"),
    latestPath: join(resolvedOutputDir, "latest.json")
  };
}

export function queryPlanEvidenceSeriesArtifactPaths(outputDir, startedAt) {
  const resolvedOutputDir = resolve(outputDir);
  const seriesDir = join(resolvedOutputDir, "series");
  const fileName = `${safeTimestamp(startedAt)}-query-plan-evidence-series.json`;
  const progressName = `${safeTimestamp(startedAt)}-query-plan-evidence-series-progress.jsonl`;
  const manifestName = `${safeTimestamp(startedAt)}-query-plan-evidence-series-manifest.json`;
  return {
    outputDir: resolvedOutputDir,
    seriesDir,
    reportPath: join(seriesDir, fileName),
    manifestPath: join(seriesDir, manifestName),
    progressPath: join(seriesDir, progressName),
    indexPath: join(seriesDir, "series-index.jsonl"),
    latestPath: join(seriesDir, "series-latest.json")
  };
}

export async function readPreviousQueryPlanEvidence(outputDir) {
  const latestPath = queryPlanEvidenceArtifactPaths(outputDir, new Date().toISOString()).latestPath;
  try {
    return JSON.parse(await readFile(latestPath, "utf8"));
  } catch {
    return undefined;
  }
}

function indexRowForReport(report) {
  return {
    checkedAt: report.checkedAt,
    status: report.summary.status,
    queryPlanStatus: report.summary.queryPlanStatus,
    statusCheckedQueries: report.summary.statusCheckedQueries,
    statusAttentionQueries: report.summary.statusAttentionQueries,
    probeStatus: report.summary.probeStatus,
    probeCheckedQueries: report.summary.probeCheckedQueries,
    probeAttentionQueries: report.summary.probeAttentionQueries,
    probeResidualRows: report.summary.probeResidualRows,
    probeProductionReviewStatus: report.summary.probeProductionReviewStatus,
    probeProductionReviewProductionSizedQueries: report.summary.probeProductionReviewProductionSizedQueries,
    probeProductionReviewRequiredProductionSizedQueries: report.summary.probeProductionReviewRequiredProductionSizedQueries,
    probeProductionReviewCoverageSatisfied: report.summary.probeProductionReviewCoverageSatisfied,
    reportPath: report.artifacts?.reportPath
  };
}

export async function writeQueryPlanEvidenceArtifacts(report, options = {}) {
  const paths = queryPlanEvidenceArtifactPaths(options.outputDir ?? defaultQueryPlanEvidenceOptions.outputDir, report.checkedAt);
  await mkdir(paths.outputDir, { recursive: true });
  const reportWithArtifacts = {
    ...report,
    artifacts: paths
  };
  await writeFile(paths.reportPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await writeFile(paths.latestPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await appendFile(paths.indexPath, `${JSON.stringify(indexRowForReport(reportWithArtifacts))}\n`, "utf8");
  return reportWithArtifacts;
}

function compactSeriesSnapshot(report, iteration) {
  return {
    iteration,
    checkedAt: report.checkedAt,
    status: report.summary?.status ?? "unknown",
    queryPlanStatus: report.summary?.queryPlanStatus ?? "unknown",
    statusCheckedQueries: numberField(report.summary?.statusCheckedQueries),
    statusAttentionQueries: numberField(report.summary?.statusAttentionQueries),
    probeStatus: report.summary?.probeStatus ?? "skipped",
    probeCheckedQueries: numberField(report.summary?.probeCheckedQueries),
    probeAttentionQueries: numberField(report.summary?.probeAttentionQueries),
    probeResidualRows: numberField(report.summary?.probeResidualRows),
    probeProductionReviewStatus: report.summary?.probeProductionReviewStatus ?? "skipped",
    probeProductionReviewProductionSizedQueries: numberField(report.summary?.probeProductionReviewProductionSizedQueries),
    probeProductionReviewRequiredProductionSizedQueries: numberField(report.summary?.probeProductionReviewRequiredProductionSizedQueries),
    probeProductionReviewCoverageSatisfied: report.summary?.probeProductionReviewCoverageSatisfied !== false,
    reportPath: report.artifacts?.reportPath
  };
}

function uniqueNumberCount(values) {
  return new Set(values.map((value) => numberField(value))).size;
}

export function summarizeQueryPlanEvidenceSeries(snapshots) {
  const findings = [];
  if (!snapshots.length) {
    addFinding(findings, "critical", "query_plan_evidence_series_empty", "query-plan evidence series did not collect any snapshots", "series");
  }
  for (const snapshot of snapshots) {
    if (snapshot.status === "critical") {
      addFinding(findings, "critical", "query_plan_evidence_series_snapshot_critical", "query-plan evidence series contains a critical snapshot", `iteration:${snapshot.iteration}`);
    } else if (snapshot.status !== "ok") {
      addFinding(findings, "attention", "query_plan_evidence_series_snapshot_not_ok", "query-plan evidence series contains a non-ok snapshot", `iteration:${snapshot.iteration}`);
    }
  }
  if (uniqueNumberCount(snapshots.map((snapshot) => snapshot.statusCheckedQueries)) > 1) {
    addFinding(findings, "attention", "query_plan_evidence_series_status_check_count_changed", "read-only query-plan status checked-query count changed during the evidence series", "status");
  }
  const probeSnapshots = snapshots.filter((snapshot) => snapshot.probeStatus !== "skipped");
  if (uniqueNumberCount(probeSnapshots.map((snapshot) => snapshot.probeCheckedQueries)) > 1) {
    addFinding(findings, "attention", "query_plan_evidence_series_probe_check_count_changed", "query-plan probe checked-query count changed during the evidence series", "probe");
  }
  const statusAttentionQueries = snapshots.map((snapshot) => numberField(snapshot.statusAttentionQueries));
  const probeAttentionQueries = probeSnapshots.map((snapshot) => numberField(snapshot.probeAttentionQueries));
  if (statusAttentionQueries.some((value) => value > 0)) {
    addFinding(findings, "attention", "query_plan_evidence_series_status_attention_present", "read-only query-plan status reported attention findings during the evidence series", "status");
  }
  if (probeAttentionQueries.some((value) => value > 0)) {
    addFinding(findings, "attention", "query_plan_evidence_series_probe_attention_present", "query-plan probe reported attention findings during the evidence series", "probe");
  }
  const productionReviewProbeSnapshots = probeSnapshots.filter((snapshot) => snapshot.probeProductionReviewStatus !== "skipped");
  if (productionReviewProbeSnapshots.some((snapshot) => snapshot.probeProductionReviewCoverageSatisfied === false)) {
    addFinding(findings, "attention", "query_plan_evidence_series_probe_production_review_coverage_missing", "query-plan probe production-review proof did not satisfy required production-sized hot read coverage", "probe");
  }
  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";
  return {
    status,
    iterations: snapshots.length,
    okSnapshots: snapshots.filter((snapshot) => snapshot.status === "ok").length,
    attentionSnapshots: snapshots.filter((snapshot) => snapshot.status === "attention").length,
    criticalSnapshots: snapshots.filter((snapshot) => snapshot.status === "critical").length,
    statusCheckedQueriesMin: snapshots.length ? Math.min(...snapshots.map((snapshot) => numberField(snapshot.statusCheckedQueries))) : 0,
    statusCheckedQueriesMax: snapshots.length ? Math.max(...snapshots.map((snapshot) => numberField(snapshot.statusCheckedQueries))) : 0,
    statusAttentionQueriesMax: statusAttentionQueries.length ? Math.max(...statusAttentionQueries) : 0,
    probeSnapshots: probeSnapshots.length,
    probeCheckedQueriesMin: probeSnapshots.length ? Math.min(...probeSnapshots.map((snapshot) => numberField(snapshot.probeCheckedQueries))) : 0,
    probeCheckedQueriesMax: probeSnapshots.length ? Math.max(...probeSnapshots.map((snapshot) => numberField(snapshot.probeCheckedQueries))) : 0,
    probeAttentionQueriesMax: probeAttentionQueries.length ? Math.max(...probeAttentionQueries) : 0,
    probeResidualRowsMax: probeSnapshots.length ? Math.max(...probeSnapshots.map((snapshot) => numberField(snapshot.probeResidualRows))) : 0,
    probeProductionReviewSnapshots: productionReviewProbeSnapshots.length,
    probeProductionReviewProductionSizedQueriesMin: productionReviewProbeSnapshots.length ? Math.min(...productionReviewProbeSnapshots.map((snapshot) => numberField(snapshot.probeProductionReviewProductionSizedQueries))) : 0,
    probeProductionReviewProductionSizedQueriesMax: productionReviewProbeSnapshots.length ? Math.max(...productionReviewProbeSnapshots.map((snapshot) => numberField(snapshot.probeProductionReviewProductionSizedQueries))) : 0,
    probeProductionReviewRequiredProductionSizedQueries: productionReviewProbeSnapshots.length ? Math.max(...productionReviewProbeSnapshots.map((snapshot) => numberField(snapshot.probeProductionReviewRequiredProductionSizedQueries))) : 0,
    probeProductionReviewCoverageSatisfied: productionReviewProbeSnapshots.every((snapshot) => snapshot.probeProductionReviewCoverageSatisfied !== false),
    criticalFindings: findings.filter((finding) => finding.severity === "critical").length,
    attentionFindings: findings.filter((finding) => finding.severity === "attention").length,
    findings
  };
}

function indexRowForSeriesReport(report) {
  return {
    startedAt: report.startedAt,
    completedAt: report.completedAt,
    status: report.summary.status,
    iterations: report.summary.iterations,
    okSnapshots: report.summary.okSnapshots,
    attentionSnapshots: report.summary.attentionSnapshots,
    criticalSnapshots: report.summary.criticalSnapshots,
    statusCheckedQueriesMin: report.summary.statusCheckedQueriesMin,
    statusCheckedQueriesMax: report.summary.statusCheckedQueriesMax,
    statusAttentionQueriesMax: report.summary.statusAttentionQueriesMax,
    probeSnapshots: report.summary.probeSnapshots,
    probeCheckedQueriesMin: report.summary.probeCheckedQueriesMin,
    probeCheckedQueriesMax: report.summary.probeCheckedQueriesMax,
    probeAttentionQueriesMax: report.summary.probeAttentionQueriesMax,
    probeResidualRowsMax: report.summary.probeResidualRowsMax,
    probeProductionReviewSnapshots: report.summary.probeProductionReviewSnapshots,
    probeProductionReviewProductionSizedQueriesMin: report.summary.probeProductionReviewProductionSizedQueriesMin,
    probeProductionReviewProductionSizedQueriesMax: report.summary.probeProductionReviewProductionSizedQueriesMax,
    probeProductionReviewRequiredProductionSizedQueries: report.summary.probeProductionReviewRequiredProductionSizedQueries,
    probeProductionReviewCoverageSatisfied: report.summary.probeProductionReviewCoverageSatisfied,
    reportPath: report.artifacts?.reportPath
  };
}

export async function writeQueryPlanEvidenceSeriesArtifacts(report, options = {}) {
  const paths = queryPlanEvidenceSeriesArtifactPaths(options.outputDir ?? defaultQueryPlanEvidenceOptions.outputDir, report.startedAt);
  await mkdir(paths.seriesDir, { recursive: true });
  const reportWithArtifacts = {
    ...report,
    artifacts: paths
  };
  await writeFile(paths.reportPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await writeFile(paths.latestPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await appendFile(paths.indexPath, `${JSON.stringify(indexRowForSeriesReport(reportWithArtifacts))}\n`, "utf8");
  return reportWithArtifacts;
}

function seriesProgressRow(report, event, detail = {}) {
  return {
    eventAt: new Date().toISOString(),
    runStartedAt: report.startedAt,
    event,
    ...detail
  };
}

function queryPlanEvidenceSeriesManifestOptions(options) {
  return {
    strict: Boolean(options.strict),
    includeProbe: Boolean(options.includeProbe),
    executeProbe: Boolean(options.executeProbe),
    includeProductionReviewProbe: Boolean(options.includeProductionReviewProbe),
    requiredProductionSizedQueries: options.requiredProductionSizedQueries,
    allowSeqscan: Boolean(options.allowSeqscan),
    outputDir: options.outputDir,
    probeRows: options.probeRows,
    minActualRows: options.minActualRows,
    commandTimeoutMs: options.commandTimeoutMs,
    maxCommandOutputBytes: options.maxCommandOutputBytes,
    iterations: options.iterations,
    intervalMs: options.intervalMs
  };
}

export async function writeQueryPlanEvidenceSeriesStartArtifacts(report, options = {}) {
  const paths = queryPlanEvidenceSeriesArtifactPaths(options.outputDir ?? defaultQueryPlanEvidenceOptions.outputDir, report.startedAt);
  await mkdir(paths.seriesDir, { recursive: true });
  const manifest = {
    startedAt: report.startedAt,
    options: queryPlanEvidenceSeriesManifestOptions(report.options),
    snapshotCommandPlan: report.snapshotCommandPlan
  };
  await writeFile(paths.manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  await appendFile(paths.progressPath, `${JSON.stringify(seriesProgressRow(report, "series_started", {
    iterations: report.iterations,
    intervalMs: report.intervalMs,
    manifestPath: paths.manifestPath
  }))}\n`, "utf8");
  return paths;
}

export async function appendQueryPlanEvidenceSeriesProgress(report, paths, event, detail = {}) {
  await appendFile(paths.progressPath, `${JSON.stringify(seriesProgressRow(report, event, detail))}\n`, "utf8");
}

async function readJsonFileIfPresent(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

async function readJsonlFileIfPresent(file) {
  let source;
  try {
    source = await readFile(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { rows: [], parseErrors: [] };
    throw error;
  }
  const rows = [];
  const parseErrors = [];
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch (error) {
      parseErrors.push({
        line: index + 1,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return { rows, parseErrors };
}

function assertQueryPlanEvidenceSeriesResumeManifest(report, manifest) {
  if (JSON.stringify(manifest?.options) !== JSON.stringify(queryPlanEvidenceSeriesManifestOptions(report.options))) {
    throw new Error("query-plan evidence series resume manifest does not match command plan");
  }
  if (JSON.stringify(manifest?.snapshotCommandPlan) !== JSON.stringify(report.snapshotCommandPlan)) {
    throw new Error("query-plan evidence series resume manifest does not match command plan");
  }
}

function reusableQueryPlanEvidenceSeriesSnapshots(progressRows) {
  const snapshotsByIteration = new Map();
  for (const row of progressRows) {
    if (row.event !== "snapshot_completed" || !Number.isFinite(Number(row.iteration))) continue;
    const snapshot = row.snapshot;
    if (!snapshot || snapshot.status !== "ok") continue;
    snapshotsByIteration.set(Number(row.iteration), {
      ...snapshot,
      resumed: true
    });
  }
  return snapshotsByIteration;
}

async function readQueryPlanEvidenceSeriesResumeState(report, options) {
  const startedAt = options.resumeStartedAt ?? report.startedAt;
  if (Number.isNaN(Date.parse(startedAt ?? ""))) {
    throw new Error("--resume-started-at must be an ISO timestamp from an existing query-plan evidence series");
  }
  const paths = queryPlanEvidenceSeriesArtifactPaths(options.outputDir ?? defaultQueryPlanEvidenceOptions.outputDir, startedAt);
  const manifest = await readJsonFileIfPresent(paths.manifestPath);
  if (!manifest) {
    throw new Error(`query-plan evidence series resume manifest not found: ${paths.manifestPath}`);
  }
  assertQueryPlanEvidenceSeriesResumeManifest(report, manifest);
  const completedReport = await readJsonFileIfPresent(paths.reportPath);
  if (completedReport?.summary) {
    return { paths, completedReport, reusableSnapshots: new Map() };
  }
  const progress = await readJsonlFileIfPresent(paths.progressPath);
  if (progress.parseErrors.length) {
    throw new Error(`query-plan evidence series resume progress contains ${progress.parseErrors.length} parse error(s): ${paths.progressPath}`);
  }
  return {
    paths,
    reusableSnapshots: reusableQueryPlanEvidenceSeriesSnapshots(progress.rows)
  };
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export async function runQueryPlanEvidence(options = {}) {
  const resolvedOptions = {
    ...parseQueryPlanEvidenceArgs([]),
    ...options,
    outputDir: options.outputDir ?? defaultQueryPlanEvidenceOptions.outputDir,
    writeArtifacts: options.writeArtifacts !== false
  };
  resolvedOptions.includeProductionReviewProbe = resolvedOptions.includeProbe
    ? resolvedOptions.includeProductionReviewProbe !== false
    : undefined;
  const checkedAt = resolvedOptions.checkedAt ?? new Date().toISOString();
  const previousReport = await readPreviousQueryPlanEvidence(resolvedOptions.outputDir);
  const commands = buildQueryPlanEvidenceCommandPlan(resolvedOptions);
  const results = [];
  for (const command of commands) {
    const rawResult = await runCommand(command.command, command.args, {
      timeoutMs: resolvedOptions.commandTimeoutMs,
      maxOutputBytes: resolvedOptions.maxCommandOutputBytes
    });
    results.push(compactCommandResult(command, rawResult));
  }
  const run = { commands, results };
  const report = {
    checkedAt,
    strict: Boolean(resolvedOptions.strict),
    includeProbe: Boolean(resolvedOptions.includeProbe),
    executeProbe: Boolean(resolvedOptions.executeProbe),
    includeProductionReviewProbe: Boolean(resolvedOptions.includeProductionReviewProbe),
    requiredProductionSizedQueries: resolvedOptions.requiredProductionSizedQueries,
    allowSeqscan: Boolean(resolvedOptions.allowSeqscan),
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    commandPlan: commands,
    results,
    summary: summarizeQueryPlanEvidenceRun(run, previousReport)
  };
  if (!resolvedOptions.writeArtifacts) return report;
  return await writeQueryPlanEvidenceArtifacts(report, {
    outputDir: resolvedOptions.outputDir
  });
}

export async function runQueryPlanEvidenceSeries(options = {}) {
  const resolvedOptions = {
    ...parseQueryPlanEvidenceArgs([]),
    ...options,
    outputDir: options.outputDir ?? defaultQueryPlanEvidenceOptions.outputDir,
    writeArtifacts: options.writeArtifacts !== false,
    iterations: options.iterations ?? defaultQueryPlanEvidenceOptions.iterations,
    intervalMs: options.intervalMs ?? defaultQueryPlanEvidenceOptions.intervalMs
  };
  resolvedOptions.includeProductionReviewProbe = resolvedOptions.includeProbe
    ? resolvedOptions.includeProductionReviewProbe !== false
    : undefined;
  const runSnapshot = resolvedOptions.runSnapshot ?? runQueryPlanEvidence;
  if (resolvedOptions.resumeStartedAt && !resolvedOptions.writeArtifacts) {
    throw new Error("--resume-started-at requires artifact writes");
  }
  const startedAt = resolvedOptions.resumeStartedAt ?? resolvedOptions.startedAt ?? new Date().toISOString();
  const snapshotCommandPlan = buildQueryPlanEvidenceCommandPlan(resolvedOptions);
  const initialReport = {
    startedAt,
    strict: Boolean(resolvedOptions.strict),
    includeProbe: Boolean(resolvedOptions.includeProbe),
    executeProbe: Boolean(resolvedOptions.executeProbe),
    allowSeqscan: Boolean(resolvedOptions.allowSeqscan),
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    options: resolvedOptions,
    snapshotCommandPlan,
    iterations: resolvedOptions.iterations,
    intervalMs: resolvedOptions.intervalMs,
    snapshots: [],
    summary: undefined
  };
  const resumeState = resolvedOptions.resumeStartedAt
    ? await readQueryPlanEvidenceSeriesResumeState(initialReport, resolvedOptions)
    : undefined;
  if (resumeState?.completedReport) {
    return resumeState.completedReport;
  }
  const progressPaths = resolvedOptions.writeArtifacts
    ? resumeState?.paths ?? await writeQueryPlanEvidenceSeriesStartArtifacts(initialReport, { outputDir: resolvedOptions.outputDir })
    : undefined;
  const reusableSnapshots = resumeState?.reusableSnapshots ?? new Map();
  if (progressPaths && resumeState) {
    await appendQueryPlanEvidenceSeriesProgress(initialReport, progressPaths, "series_resumed", {
      reusedIterations: [...reusableSnapshots.keys()],
      remainingIterations: Array.from({ length: resolvedOptions.iterations }, (_, index) => index + 1)
        .filter((iteration) => !reusableSnapshots.has(iteration))
    });
  }
  const snapshots = [];
  let abortedAtIteration;
  for (let index = 0; index < resolvedOptions.iterations; index += 1) {
    const iteration = index + 1;
    const reusableSnapshot = reusableSnapshots.get(iteration);
    if (reusableSnapshot) {
      snapshots.push(reusableSnapshot);
      if (progressPaths) {
        await appendQueryPlanEvidenceSeriesProgress(initialReport, progressPaths, "snapshot_reused", {
          iteration,
          snapshot: reusableSnapshot
        });
      }
      continue;
    }
    if (progressPaths) {
      await appendQueryPlanEvidenceSeriesProgress(initialReport, progressPaths, "snapshot_started", {
        iteration
      });
    }
    const snapshot = await runSnapshot({
      ...resolvedOptions,
      runSnapshot: undefined,
      resumeStartedAt: undefined,
      checkedAt: new Date().toISOString()
    });
    const compactSnapshot = compactSeriesSnapshot(snapshot, iteration);
    snapshots.push(compactSnapshot);
    if (progressPaths) {
      await appendQueryPlanEvidenceSeriesProgress(initialReport, progressPaths, "snapshot_completed", {
        iteration,
        snapshot: compactSnapshot
      });
    }
    if (resolvedOptions.strict && compactSnapshot.status !== "ok") {
      abortedAtIteration = iteration;
      if (progressPaths) {
        await appendQueryPlanEvidenceSeriesProgress(initialReport, progressPaths, "series_aborted", {
          iteration,
          status: compactSnapshot.status,
          reason: "strict_snapshot_not_ok"
        });
      }
      break;
    }
    if (index + 1 < resolvedOptions.iterations) {
      await sleep(resolvedOptions.intervalMs);
    }
  }
  const completedAt = new Date().toISOString();
  const report = {
    startedAt,
    completedAt,
    strict: Boolean(resolvedOptions.strict),
    includeProbe: Boolean(resolvedOptions.includeProbe),
    executeProbe: Boolean(resolvedOptions.executeProbe),
    allowSeqscan: Boolean(resolvedOptions.allowSeqscan),
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    options: resolvedOptions,
    snapshotCommandPlan,
    iterations: resolvedOptions.iterations,
    intervalMs: resolvedOptions.intervalMs,
    abortedAtIteration,
    snapshots,
    summary: summarizeQueryPlanEvidenceSeries(snapshots)
  };
  if (progressPaths) {
    await appendQueryPlanEvidenceSeriesProgress(report, progressPaths, "series_completed", {
      status: report.summary.status,
      iterations: report.summary.iterations,
      abortedAtIteration,
      criticalSnapshots: report.summary.criticalSnapshots,
      attentionSnapshots: report.summary.attentionSnapshots
    });
  }
  if (!resolvedOptions.writeArtifacts) return report;
  return await writeQueryPlanEvidenceSeriesArtifacts(report, {
    outputDir: resolvedOptions.outputDir
  });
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
  const options = parseQueryPlanEvidenceArgs(args);
  const report = options.iterations > 1
    ? await runQueryPlanEvidenceSeries(options)
    : await runQueryPlanEvidence(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.summary.status !== "ok") {
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
