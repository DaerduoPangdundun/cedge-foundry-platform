import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS,
  requiredQuickCheckArgs
} from "./storage_readiness_required_checks.mjs";

const REQUIRED_CHILD_QUICK_CHECK_IDS = REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS;
const EXTERNAL_DEPENDENCY_CHECK_IDS = [
  "source-mirror-external-preflight",
  "object-store-real-bucket-preflight"
];
const PROMOTION_READINESS_CONTRACT_VERSION = 1;
const CI_ARTIFACTS_CONTRACT_VERSION = 1;
const REMEDIATION_ACTION_PRIORITIES = {
  restore_external_dependency_check: 0,
  configure_windchill_source_base_url: 10,
  configure_windchill_source_credentials: 20,
  configure_windchill_project_scope: 30,
  configure_windchill_wrs_domains: 40,
  configure_object_store_backend: 50,
  configure_object_store_bucket: 60,
  configure_object_store_credentials: 70
};

async function main() {
  const args = process.argv.slice(2);
  if (shouldShowHelp(args)) {
    console.log(helpText());
    return;
  }
  const options = await parseArgs(args);
  const monitorRun = await runCommand(process.execPath, monitorArgs(options));
  const monitor = parseJson(`${monitorRun.stdout}${monitorRun.stderr}`);
  const statusRun = await runCommand(process.execPath, statusArgs(options));
  const status = parseJson(`${statusRun.stdout}${statusRun.stderr}`);
  const findings = gateFindings({ monitorRun, monitor, statusRun, status });
  const result = {
    ok: findings.length === 0,
    kind: "storage_readiness_monitor_status_gate",
    generatedAt: new Date().toISOString(),
    outputDir: options.outputDir,
    strict: options.strict,
    repeatCount: options.repeatCount,
    intervalMs: options.intervalMs,
    requireMinDurationMs: options.requireMinDurationMs,
    requireReady: options.requireReady,
    monitor: summarizeMonitor(monitorRun, monitor),
    status: summarizeStatus(statusRun, status),
    findings
  };
  attachPromotionSummaries(result, options, process.env);
  result.ciArtifacts = await writeCiArtifacts(result, options);
  const output = outputPayload(result, options);
  console.log(typeof output === "string" ? output : JSON.stringify(output, null, 2));
  if (options.strict && !result.ok) {
    process.exitCode = 1;
  }
}

function outputPayload(result, options) {
  if (options.ciMarkdownOnly) return result.ciSummary?.markdown || "";
  return options.ciSummaryOnly ? result.ciSummary : result;
}

async function writeCiArtifacts(result, options) {
  const paths = ciArtifactPaths(options);
  const files = [];
  const writtenFiles = [];
  if (paths.summaryFile) {
    const text = `${JSON.stringify(result.ciSummary, null, 2)}\n`;
    await writeTextFile(paths.summaryFile, text);
    files.push(ciArtifactFile("summary_json", paths.summaryFile, "application/json", text));
    writtenFiles.push(paths.summaryFile);
  }
  if (paths.markdownFile) {
    const text = `${result.ciSummary?.markdown || ""}\n`;
    await writeTextFile(paths.markdownFile, text);
    files.push(ciArtifactFile("summary_markdown", paths.markdownFile, "text/markdown", text));
    writtenFiles.push(paths.markdownFile);
  }
  const artifactIndex = {
    ...paths,
    artifactPortableDir: paths.artifactDir ? portablePath(paths.artifactDir) : "",
    contractVersion: CI_ARTIFACTS_CONTRACT_VERSION,
    fileCount: files.length,
    files,
    gateKind: stringField(result?.kind),
    gateOk: result?.ok === true,
    generatedAt: stringField(result?.generatedAt),
    kinds: files.map((file) => file.kind),
    manifestPortablePath: paths.manifestFile ? portablePath(paths.manifestFile) : "",
    manifestWritten: false,
    promotionDetail: stringField(result?.ciSummary?.detail),
    promotionHeadline: stringField(result?.ciSummary?.headline),
    promotionMode: stringField(result?.ciSummary?.mode),
    promotionNextActionCode: stringField(result?.ciSummary?.nextActionCode),
    promotionNextActionConfigured: result?.ciSummary?.nextActionConfigured === true,
    promotionReady: result?.ciSummary?.ready === true,
    promotionReasonCodes: codeList(result?.ciSummary?.reasonCodes),
    promotionStatus: stringField(result?.ciSummary?.status),
    remediationBlockedActionCodes: codeList(result?.ciSummary?.blockedActionCodes),
    remediationConfiguredActionCodes: codeList(result?.ciSummary?.configuredActionCodes),
    remediationMissingEnvVarCount: numberField(result?.ciSummary?.missingEnvVarCount),
    scope: "storage_readiness_ci_artifacts",
    markdownPortableFile: paths.markdownFile ? portablePath(paths.markdownFile) : "",
    summaryPortableFile: paths.summaryFile ? portablePath(paths.summaryFile) : "",
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    writtenFiles
  };
  if (paths.manifestFile) {
    artifactIndex.manifestWritten = true;
    artifactIndex.writtenFiles.push(paths.manifestFile);
    await writeTextFile(paths.manifestFile, `${JSON.stringify(artifactIndex, null, 2)}\n`);
  }
  return artifactIndex;
}

function ciArtifactFile(kind, filePath, mediaType, text) {
  return {
    kind,
    path: filePath,
    portablePath: portablePath(filePath),
    mediaType,
    bytes: Buffer.byteLength(text, "utf8"),
    sha256: sha256(text)
  };
}

function portablePath(filePath) {
  return String(filePath).replaceAll("\\", "/");
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function ciArtifactPaths(options) {
  const artifactDir = stringField(options?.ciArtifactDir);
  return {
    artifactDir,
    summaryFile: stringField(options?.ciSummaryFile) || (artifactDir ? join(artifactDir, "ci-summary.json") : ""),
    markdownFile: stringField(options?.ciMarkdownFile) || (artifactDir ? join(artifactDir, "ci-summary.md") : ""),
    manifestFile: stringField(options?.ciManifestFile) || (artifactDir ? join(artifactDir, "ci-artifacts.json") : "")
  };
}

async function writeTextFile(filePath, text) {
  const parent = dirname(filePath);
  if (parent && parent !== ".") {
    await mkdir(parent, { recursive: true });
  }
  await writeFile(filePath, text, "utf8");
}

function shouldShowHelp(args) {
  return args.includes("--help") || args.includes("-h");
}

function helpText() {
  return [
    "Storage readiness monitor status gate",
    "",
    "Usage:",
    "  node tools/storage/run_storage_readiness_monitor_status_gate.mjs [options]",
    "",
    "Modes:",
    "  --require-ready       Treat readiness blockers as promotion blockers.",
    "  --strict              Exit non-zero when the monitor/status gate fails.",
    "",
    "CI output:",
    "  --ci-summary-only     Print compact ciSummary JSON instead of the full gate result.",
    "  --ci-markdown-only    Print ciSummary.markdown text for Step Summary or PR comments.",
    "  --ci-artifact-dir <dir>",
    "  --ci-summary-file <file>",
    "  --ci-markdown-file <file>",
    "  --ci-manifest-file <file>",
    "",
    "Runtime:",
    "  --output-dir <dir>",
    "  --repeat-count <n>",
    "  --external-repeat-count <n>",
    "  --interval-ms <ms>",
    "  --require-min-duration-ms <ms>",
    "  --skip-operator-ui",
    "",
    "NPM shortcuts:",
    "  npm run storage:readiness:monitor:gate",
    "  npm run storage:readiness:monitor:gate:ci-artifacts",
    "  npm run storage:readiness:monitor:gate:ci-summary",
    "  npm run storage:readiness:monitor:gate:ci-markdown",
    "  npm run storage:readiness:monitor:gate:help",
    "  npm run storage:readiness:promotion:gate",
    "  npm run storage:readiness:promotion:gate:ci-artifacts",
    "  npm run storage:readiness:promotion:gate:ci-summary",
    "  npm run storage:readiness:promotion:gate:ci-markdown"
  ].join("\n");
}

function attachPromotionSummaries(result, options, env = {}) {
  result.readinessSummary = readinessSummary(result.status.status.childQuickChecks);
  result.coverageSummary = coverageSummary(result.status.status.childQuickRequiredCheckCoverage);
  result.externalDependencySummary = externalDependencySummary(result.status.status.childQuickChecks);
  result.promotionReadiness = promotionReadiness({
    coverage: result.coverageSummary,
    externalDependencies: result.externalDependencySummary,
    env,
    mode: options.requireReady ? "promotion" : "observation",
    readiness: result.readinessSummary
  });
  result.promotionReady = result.promotionReadiness.ready;
  result.ciSummary = result.promotionReadiness.ciSummary;
  return result;
}

function monitorArgs(options) {
  return [
    "tools/storage/run_storage_readiness_monitor_gate.mjs",
    "--output-dir", options.outputDir,
    "--repeat-count", String(options.repeatCount),
    "--external-repeat-count", String(options.externalRepeatCount),
    "--interval-ms", String(options.intervalMs),
    "--require-min-duration-ms", String(options.requireMinDurationMs),
    "--min-repeat-index-rows", String(options.minRepeatIndexRows),
    "--min-repeat-distinct-index-report-paths", String(options.minRepeatDistinctIndexReportPaths),
    ...(options.skipOperatorUi ? ["--skip-operator-ui"] : []),
    ...(options.requireReady ? ["--require-ready"] : []),
    ...(options.strictMonitor ? ["--strict"] : []),
    ...(options.strictChildren ? ["--strict-children"] : [])
  ];
}

function statusArgs(options) {
  return [
    "tools/storage/check_storage_readiness_monitor_status.mjs",
    "--output-dir", options.outputDir,
    "--require-artifact-index",
    "--min-index-rows", String(options.minMonitorIndexRows),
    "--min-distinct-index-report-paths", String(options.minMonitorDistinctIndexReportPaths),
    "--min-repeat-index-rows", String(options.minRepeatIndexRows),
    "--min-repeat-distinct-index-report-paths", String(options.minRepeatDistinctIndexReportPaths),
    "--min-child-quick-index-rows", String(options.repeatCount),
    "--min-child-quick-distinct-index-report-paths", String(options.repeatCount),
    ...requiredQuickCheckArgs(),
    "--require-min-duration-ms", String(options.requireMinDurationMs),
    ...(options.requireReady ? ["--require-ready"] : []),
    ...(options.strictStatus ? ["--strict"] : [])
  ];
}

function gateFindings({ monitorRun, monitor, statusRun, status }) {
  const findings = [];
  if (monitorRun.exitCode !== 0 || monitor?.ok !== true) {
    findings.push(finding("monitor_gate_failed", "storage readiness monitor gate did not complete successfully"));
  }
  if (statusRun.exitCode !== 0 || status?.ok !== true) {
    findings.push(finding("monitor_status_failed", "storage readiness monitor status did not verify successfully"));
  }
  return findings;
}

function summarizeMonitor(run, monitor) {
  return {
    ok: run.exitCode === 0 && monitor?.ok === true,
    exitCode: run.exitCode,
    repeatCount: numberField(monitor?.repeatCount),
    repeatDurationMs: numberField(monitor?.repeat?.durationMs),
    findings: codeList(monitor?.findings),
    artifacts: {
      reportPath: stringField(monitor?.artifacts?.reportPath),
      latestPath: stringField(monitor?.artifacts?.latestPath),
      indexPath: stringField(monitor?.artifacts?.indexPath)
    },
    repeat: {
      childQuickIndexRows: numberField(monitor?.repeat?.childQuickArtifacts?.statusIndexRows),
      childQuickDistinctIndexReportPaths: numberField(monitor?.repeat?.childQuickArtifacts?.statusDistinctIndexReportPaths),
      requiredQuickCheckIds: requiredQuickCheckIds(monitor?.repeat),
      childQuickRequiredCheckIds: requiredQuickCheckIds(monitor?.repeat, "childQuickRequiredCheckIds"),
      childQuickRequiredCheckCoverage: requiredCheckCoverage(monitor?.repeat, "childQuickRequiredCheckCoverage"),
      childQuickChecks: childQuickChecks(monitor?.repeat?.childQuickChecks)
    },
    status: {
      artifactIndexRows: numberField(monitor?.status?.artifacts?.indexRows),
      artifactDistinctIndexReportPaths: numberField(monitor?.status?.artifacts?.distinctIndexReportPaths)
    }
  };
}

function summarizeStatus(run, status) {
  return {
    ok: run.exitCode === 0 && status?.ok === true,
    exitCode: run.exitCode,
    findings: codeList(status?.findings),
    artifacts: {
      verified: status?.summary?.artifacts?.verified === true,
      indexRows: numberField(status?.summary?.artifacts?.indexRows),
      distinctIndexReportPaths: numberField(status?.summary?.artifacts?.distinctIndexReportPaths)
    },
    repeat: {
      durationMs: numberField(status?.summary?.repeat?.durationMs),
      requiredQuickCheckIds: requiredQuickCheckIds(status?.summary?.repeat),
      childQuickRequiredCheckIds: requiredQuickCheckIds(status?.summary?.repeat, "childQuickRequiredCheckIds"),
      childQuickRequiredCheckCoverage: requiredCheckCoverage(status?.summary?.repeat, "childQuickRequiredCheckCoverage"),
      childQuickChecks: childQuickChecks(status?.summary?.repeat?.childQuickChecks),
      childQuickIndexRows: numberField(status?.summary?.repeat?.childQuickIndexRows),
      childQuickDistinctIndexReportPaths: numberField(status?.summary?.repeat?.childQuickDistinctIndexReportPaths)
    },
    status: {
      artifactIndexRows: numberField(status?.summary?.status?.artifactIndexRows),
      artifactDistinctIndexReportPaths: numberField(status?.summary?.status?.artifactDistinctIndexReportPaths),
      requiredQuickCheckIds: requiredQuickCheckIds(status?.summary?.status),
      childQuickRequiredCheckIds: requiredQuickCheckIds(status?.summary?.status, "childQuickRequiredCheckIds"),
      childQuickRequiredCheckCoverage: requiredCheckCoverage(status?.summary?.status, "childQuickRequiredCheckCoverage"),
      childQuickChecks: childQuickChecks(status?.summary?.status?.childQuickChecks)
    }
  };
}

function readinessSummary(checks) {
  const normalizedChecks = childQuickChecks(checks);
  return {
    total: normalizedChecks.length,
    ready: normalizedChecks.filter((check) => check.status === "ready").length,
    notReady: normalizedChecks.filter((check) => check.status === "not_ready").length,
    warning: normalizedChecks.filter((check) => check.status === "warning").length,
    failed: normalizedChecks.filter((check) => check.status === "failed").length,
    readyForPromotion: normalizedChecks.length > 0 &&
      normalizedChecks.every((check) => check.status === "ready"),
    blockers: normalizedChecks
      .filter((check) => check.status === "not_ready" || check.status === "failed")
      .map((check) => ({
        id: check.id,
        status: check.status,
        findings: uniqueList(check.findings)
      }))
  };
}

function coverageSummary(coverage) {
  const normalizedCoverage = requiredCheckCoverage({ coverage }, "coverage");
  return {
    required: normalizedCoverage.required.length,
    present: normalizedCoverage.present.length,
    missing: normalizedCoverage.missing.length,
    complete: normalizedCoverage.required.length > 0 &&
      normalizedCoverage.missing.length === 0 &&
      normalizedCoverage.present.length === normalizedCoverage.required.length,
    missingCheckIds: normalizedCoverage.missing
  };
}

function externalDependencySummary(checks) {
  const checksById = new Map(childQuickChecks(checks).map((check) => [check.id, check]));
  const dependencies = EXTERNAL_DEPENDENCY_CHECK_IDS.map((id) => {
    const check = checksById.get(id);
    const status = check?.status || "missing";
    const findings = uniqueList(check?.findings);
    return {
      id,
      status,
      ready: status === "ready",
      blocker: status !== "ready",
      findings,
      remediationActions: remediationActions(id, findings, status)
    };
  });
  const blockedActions = uniqueList(dependencies.flatMap((dependency) => dependency.remediationActions));
  return {
    total: dependencies.length,
    ready: dependencies.filter((dependency) => dependency.ready).length,
    blocked: dependencies.filter((dependency) => dependency.blocker).length,
    readyForPromotion: dependencies.length > 0 &&
      dependencies.every((dependency) => dependency.ready),
    blockedActions,
    actionDetails: blockedActions.map(remediationActionDetail),
    dependencies
  };
}

function promotionReadiness({ coverage, env = {}, externalDependencies, mode = "observation", readiness }) {
  const coverageComplete = coverage?.complete === true;
  const allChecksReady = readiness?.readyForPromotion === true;
  const externalDependenciesReady = externalDependencies?.readyForPromotion === true;
  const reasonCodes = [
    ...(!coverageComplete ? ["coverage_incomplete"] : []),
    ...(!allChecksReady ? ["checks_not_ready"] : []),
    ...(!externalDependenciesReady ? ["external_dependencies_not_ready"] : [])
  ];
  const missingCheckIds = codeList(coverage?.missingCheckIds);
  const readinessBlockers = Array.isArray(readiness?.blockers)
    ? readiness.blockers.map((blocker) => ({
      id: stringField(blocker.id),
      status: stringField(blocker.status),
      findings: codeList(blocker.findings)
    }))
    : [];
  const externalDependencyBlockers = Array.isArray(externalDependencies?.dependencies)
    ? externalDependencies.dependencies
      .filter((dependency) => dependency?.blocker === true)
      .map((dependency) => ({
        id: stringField(dependency.id),
        status: stringField(dependency.status),
        findings: codeList(dependency.findings),
        remediationActions: codeList(dependency.remediationActions)
      }))
    : [];
  const blockedActions = codeList(externalDependencies?.blockedActions);
  const actionQueue = remediationActionQueue(
    blockedActions,
    remediationActionSources(externalDependencies?.dependencies),
    env
  );
  const nextAction = actionQueue[0] ?? null;
  const actionQueueConfigurationSummary = actionQueueConfiguration(actionQueue);
  const contract = promotionReadinessContract(mode);
  const ready = coverageComplete && allChecksReady && externalDependenciesReady;
  const summary = {
    mode: contract.mode,
    contract,
    status: ready ? "ready" : "blocked",
    reasonCount: reasonCodes.length,
    missingCheckCount: missingCheckIds.length,
    readinessBlockerCount: readinessBlockers.length,
    externalDependencyBlockerCount: externalDependencyBlockers.length,
    blockedActionCount: blockedActions.length,
    nextActionCode: nextAction?.code || "",
    nextActionConfigured: nextAction?.configuration?.satisfied === true,
    nextActionMissingEnvVarCount: Array.isArray(nextAction?.configuration?.missingEnvVars)
      ? nextAction.configuration.missingEnvVars.length
      : 0,
    actionQueueConfiguration: actionQueueConfigurationSummary
  };
  return {
    ready,
    mode: contract.mode,
    contract,
    nextAction,
    reasonCodes,
    summary,
    ciSummary: promotionCiSummary({ ready, reasonCodes, summary }),
    coverageComplete,
    allChecksReady,
    externalDependenciesReady,
    blockers: {
      missingCheckIds,
      readiness: readinessBlockers,
      externalDependencies: externalDependencyBlockers,
      blockedActions,
      actionQueue,
      actionDetails: actionDetails(externalDependencies?.actionDetails)
    }
  };
}

function promotionCiSummary({ ready, reasonCodes, summary }) {
  const queueConfiguration = objectField(summary?.actionQueueConfiguration);
  const status = stringField(summary?.status);
  const mode = stringField(summary?.mode);
  const nextActionCode = stringField(summary?.nextActionCode);
  const blockedActionCodes = codeList(queueConfiguration.blockedActionCodes);
  const configuredActionCodes = codeList(queueConfiguration.configuredActionCodes);
  const missingEnvVarCount = numberField(queueConfiguration.missingEnvVarCount);
  const headline = ciHeadline({ mode, nextActionCode, ready, status });
  const detail = ciDetail({ blockedActionCodes, configuredActionCodes, missingEnvVarCount, reasonCodes });
  return {
    contractVersion: numberField(summary?.contract?.version),
    scope: stringField(summary?.contract?.scope),
    mode,
    status,
    ready: ready === true,
    reasonCodes: codeList(reasonCodes),
    headline,
    detail,
    markdown: ciMarkdownSummary({
      blockedActionCodes,
      configuredActionCodes,
      detail,
      headline,
      missingEnvVarCount,
      nextActionCode,
      ready,
      reasonCodes,
      status
    }),
    nextActionCode,
    nextActionConfigured: summary?.nextActionConfigured === true,
    blockedActionCodes,
    configuredActionCodes,
    missingEnvVarCount
  };
}

function ciHeadline({ mode, nextActionCode, ready, status }) {
  if (ready === true) return `storage readiness ${mode || "observation"} ready`;
  const action = nextActionCode || "none";
  return `storage readiness ${mode || "observation"} ${status || "blocked"}; next=${action}`;
}

function ciDetail({ blockedActionCodes, configuredActionCodes, missingEnvVarCount, reasonCodes }) {
  return [
    `reasons=${codeList(reasonCodes).join("|") || "none"}`,
    `blockedActions=${codeList(blockedActionCodes).length}`,
    `configuredActions=${codeList(configuredActionCodes).length}`,
    `missingEnvVars=${numberField(missingEnvVarCount)}`
  ].join("; ");
}

function ciMarkdownSummary({
  blockedActionCodes,
  configuredActionCodes,
  detail,
  headline,
  missingEnvVarCount,
  nextActionCode,
  ready,
  reasonCodes,
  status
}) {
  return [
    `### ${headline || "storage readiness summary"}`,
    "",
    `- Status: ${status || "unknown"}`,
    `- Ready: ${ready === true ? "yes" : "no"}`,
    `- Detail: ${detail || "none"}`,
    `- Next action: ${nextActionCode ? markdownCode(nextActionCode) : "none"}`,
    `- Reasons: ${markdownCodeList(reasonCodes)}`,
    `- Blocked actions: ${markdownCodeList(blockedActionCodes)}`,
    `- Configured actions: ${markdownCodeList(configuredActionCodes)}`,
    `- Missing env vars: ${numberField(missingEnvVarCount)}`
  ].join("\n");
}

function markdownCodeList(values) {
  const codes = codeList(values);
  return codes.length ? codes.map(markdownCode).join(", ") : "none";
}

function markdownCode(value) {
  return `\`${String(value).replaceAll("`", "")}\``;
}

function promotionReadinessContract(mode = "observation") {
  return {
    version: PROMOTION_READINESS_CONTRACT_VERSION,
    scope: "storage_readiness_promotion",
    mode: mode === "promotion" ? "promotion" : "observation",
    requiredCheckCount: REQUIRED_CHILD_QUICK_CHECK_IDS.length,
    externalDependencyCount: EXTERNAL_DEPENDENCY_CHECK_IDS.length
  };
}

function actionQueueConfiguration(queue) {
  const actions = Array.isArray(queue) ? queue : [];
  const configuredActions = actions.filter((action) => action?.configuration?.satisfied === true);
  const blockedActions = actions.filter((action) => action?.configuration?.satisfied !== true);
  return {
    total: actions.length,
    configured: configuredActions.length,
    blocked: blockedActions.length,
    satisfied: actions.length > 0 && configuredActions.length === actions.length,
    configuredActionCodes: codeList(configuredActions.map((action) => action.code)),
    blockedActionCodes: codeList(blockedActions.map((action) => action.code)),
    missingEnvVarCount: uniqueList(actions.flatMap((action) => codeList(action?.configuration?.missingEnvVars))).length
  };
}

function remediationActionQueue(actions, sourcesByAction = new Map(), env = {}) {
  return codeList(actions)
    .map((code, order) => {
      const detail = remediationActionDetail(code);
      return {
        ...detail,
        acceptance: actionAcceptance(detail.requirements),
        configuration: actionConfiguration(detail.requirements, env),
        priority: REMEDIATION_ACTION_PRIORITIES[code] ?? 999,
        sources: actionSources(sourcesByAction, code),
        order
      };
    })
    .sort((left, right) => left.priority - right.priority || left.order - right.order)
    .map(({ order, ...action }) => action);
}

function actionAcceptance(requirements) {
  const normalizedRequirements = Array.isArray(requirements)
    ? requirements.map(requirement)
    : [];
  return {
    requirementCount: normalizedRequirements.length,
    requirementKinds: uniqueList(normalizedRequirements.map((item) => item.kind).filter(Boolean)),
    envVars: uniqueList(normalizedRequirements.flatMap((item) => [
      ...(item.envVar ? [item.envVar] : []),
      ...codeList(item.envVars)
    ])),
    allowedValues: uniqueList(normalizedRequirements.flatMap((item) => codeList(item.values)))
  };
}

function actionConfiguration(requirements, env = {}) {
  const normalizedRequirements = Array.isArray(requirements)
    ? requirements.map(requirement)
    : [];
  const requirementStatuses = normalizedRequirements.map((item) => requirementStatus(item, env));
  const envVars = uniqueList(requirementStatuses.flatMap((item) => item.envVars));
  return {
    configuredEnvVars: envVars.filter((name) => hasEnvValue(env, name)),
    missingEnvVars: envVars.filter((name) => !hasEnvValue(env, name)),
    requirementStatuses,
    satisfiedRequirementCount: requirementStatuses.filter((item) => item.satisfied).length,
    satisfied: requirementStatuses.length > 0 &&
      requirementStatuses.every((item) => item.satisfied)
  };
}

function requirementStatus(value, env) {
  const normalized = requirement(value);
  const envVars = uniqueList([
    ...(normalized.envVar ? [normalized.envVar] : []),
    ...codeList(normalized.envVars)
  ]);
  const configuredEnvVars = envVars.filter((name) => hasEnvValue(env, name));
  const values = codeList(normalized.values);
  const configuredValue = normalized.envVar ? stringField(env?.[normalized.envVar]) : "";
  let satisfied = false;
  if (normalized.kind === "anyOf") {
    satisfied = configuredEnvVars.length > 0;
  } else if (normalized.kind === "allOf") {
    satisfied = envVars.length > 0 && configuredEnvVars.length === envVars.length;
  } else if (normalized.kind === "allowedValues") {
    satisfied = Boolean(normalized.envVar) && values.includes(configuredValue);
  }
  return {
    kind: normalized.kind,
    envVars,
    configuredEnvVars,
    missingEnvVars: envVars.filter((name) => !hasEnvValue(env, name)),
    satisfied
  };
}

function hasEnvValue(env, name) {
  return typeof env?.[name] === "string" && env[name].trim() !== "";
}

function remediationActionSources(dependencies) {
  const sourcesByAction = new Map();
  if (!Array.isArray(dependencies)) return sourcesByAction;
  for (const dependency of dependencies) {
    const actions = codeList(dependency?.remediationActions);
    for (const action of actions) {
      const existing = sourcesByAction.get(action) ?? [];
      existing.push({
        dependencyId: stringField(dependency?.id),
        status: stringField(dependency?.status),
        findings: codeList(dependency?.findings)
      });
      sourcesByAction.set(action, existing);
    }
  }
  return sourcesByAction;
}

function actionSources(sourcesByAction, code) {
  return Array.isArray(sourcesByAction?.get?.(code))
    ? sourcesByAction.get(code)
    : [];
}

function actionDetails(value) {
  return Array.isArray(value)
    ? value.map((detail) => ({
      code: stringField(detail.code),
      description: stringField(detail.description),
      envVars: codeList(detail.envVars),
      requirements: Array.isArray(detail.requirements)
        ? detail.requirements.map(requirement)
        : []
    }))
    : [];
}

function requirement(value) {
  const normalized = objectField(value);
  return {
    kind: stringField(normalized.kind),
    ...(stringField(normalized.envVar) ? { envVar: stringField(normalized.envVar) } : {}),
    ...(codeList(normalized.envVars).length ? { envVars: codeList(normalized.envVars) } : {}),
    ...(codeList(normalized.values).length ? { values: codeList(normalized.values) } : {}),
    ...(stringField(normalized.valueHint) ? { valueHint: stringField(normalized.valueHint) } : {})
  };
}

const REMEDIATION_ACTION_DETAILS = {
  configure_windchill_source_base_url: {
    description: "Configure the Windchill source base URL for external source mirror preflight.",
    envVars: [
      "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
      "PLATFORM_WINDCHILL_BASE_URL",
      "WINDCHILL_BASE_URL",
      "WINDCHILL_URL"
    ],
    requirements: [
      {
        kind: "anyOf",
        envVars: [
          "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
          "PLATFORM_WINDCHILL_BASE_URL",
          "WINDCHILL_BASE_URL",
          "WINDCHILL_URL"
        ],
        valueHint: "http(s) URL"
      }
    ]
  },
  configure_windchill_source_credentials: {
    description: "Configure Windchill source username and password together.",
    envVars: [
      "PLATFORM_WINDCHILL_SOURCE_USERNAME",
      "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
      "PLATFORM_WINDCHILL_USERNAME",
      "PLATFORM_WINDCHILL_PASSWORD",
      "WINDCHILL_USERNAME",
      "WINDCHILL_PASSWORD"
    ],
    requirements: [
      {
        kind: "allOf",
        envVars: [
          "PLATFORM_WINDCHILL_SOURCE_USERNAME",
          "PLATFORM_WINDCHILL_SOURCE_PASSWORD"
        ]
      },
      {
        kind: "allOf",
        envVars: [
          "PLATFORM_WINDCHILL_USERNAME",
          "PLATFORM_WINDCHILL_PASSWORD"
        ]
      },
      {
        kind: "allOf",
        envVars: [
          "WINDCHILL_USERNAME",
          "WINDCHILL_PASSWORD"
        ]
      }
    ]
  },
  configure_windchill_project_scope: {
    description: "Bind Windchill source sync to at least one platform project.",
    envVars: [
      "PLATFORM_WINDCHILL_PROJECT_IDS",
      "WINDCHILL_PROJECT_IDS"
    ],
    requirements: [
      {
        kind: "anyOf",
        envVars: [
          "PLATFORM_WINDCHILL_PROJECT_IDS",
          "WINDCHILL_PROJECT_IDS"
        ],
        valueHint: "comma-separated project ids"
      }
    ]
  },
  configure_windchill_wrs_domains: {
    description: "Configure at least one Windchill WRS domain for source preflight.",
    envVars: [
      "PLATFORM_WINDCHILL_WRS_DOMAINS",
      "WINDCHILL_WRS_DOMAINS"
    ],
    requirements: [
      {
        kind: "anyOf",
        envVars: [
          "PLATFORM_WINDCHILL_WRS_DOMAINS",
          "WINDCHILL_WRS_DOMAINS"
        ],
        valueHint: "comma-separated WRS domains"
      }
    ]
  },
  configure_object_store_backend: {
    description: "Switch blob storage from local-fs to a real object store backend.",
    envVars: [
      "PLATFORM_BLOB_BACKEND"
    ],
    requirements: [
      {
        kind: "allowedValues",
        envVar: "PLATFORM_BLOB_BACKEND",
        values: [
          "s3",
          "oss"
        ]
      }
    ]
  },
  configure_object_store_bucket: {
    description: "Configure the bucket for the selected S3 or OSS blob backend.",
    envVars: [
      "PLATFORM_BLOB_S3_BUCKET",
      "PLATFORM_BLOB_OSS_BUCKET"
    ],
    requirements: [
      {
        kind: "anyOf",
        envVars: [
          "PLATFORM_BLOB_S3_BUCKET",
          "PLATFORM_BLOB_OSS_BUCKET"
        ]
      }
    ]
  },
  configure_object_store_credentials: {
    description: "Configure object store access key and secret key together.",
    envVars: [
      "PLATFORM_BLOB_S3_ACCESS_KEY_ID",
      "PLATFORM_BLOB_S3_SECRET_ACCESS_KEY",
      "PLATFORM_BLOB_OSS_ACCESS_KEY_ID",
      "PLATFORM_BLOB_OSS_SECRET_ACCESS_KEY"
    ],
    requirements: [
      {
        kind: "allOf",
        envVars: [
          "PLATFORM_BLOB_S3_ACCESS_KEY_ID",
          "PLATFORM_BLOB_S3_SECRET_ACCESS_KEY"
        ]
      },
      {
        kind: "allOf",
        envVars: [
          "PLATFORM_BLOB_OSS_ACCESS_KEY_ID",
          "PLATFORM_BLOB_OSS_SECRET_ACCESS_KEY"
        ]
      }
    ]
  },
  restore_external_dependency_check: {
    description: "Restore the missing external dependency readiness check in the child quick snapshot.",
    envVars: [],
    requirements: []
  }
};

function remediationActions(id, findings, status) {
  if (status === "ready") return [];
  const actions = [];
  if (id === "source-mirror-external-preflight") {
    if (findings.includes("base_url_missing") || findings.includes("base_url_invalid")) {
      actions.push("configure_windchill_source_base_url");
    }
    if (
      findings.includes("credentials_missing") ||
      findings.includes("credentials_incomplete")
    ) {
      actions.push("configure_windchill_source_credentials");
    }
    if (findings.includes("project_scope_missing")) {
      actions.push("configure_windchill_project_scope");
    }
    if (findings.includes("domains_missing")) {
      actions.push("configure_windchill_wrs_domains");
    }
  }
  if (id === "object-store-real-bucket-preflight") {
    if (findings.includes("backend_not_object_store")) {
      actions.push("configure_object_store_backend");
    }
    if (findings.includes("bucket_missing")) {
      actions.push("configure_object_store_bucket");
    }
    if (findings.includes("credentials_incomplete")) {
      actions.push("configure_object_store_credentials");
    }
  }
  if (!actions.length && status === "missing") {
    actions.push("restore_external_dependency_check");
  }
  return uniqueList(actions);
}

function remediationActionDetail(code) {
  const detail = REMEDIATION_ACTION_DETAILS[code] ?? {
    description: "Review the readiness blocker and add a remediation mapping.",
    envVars: []
  };
  return {
    code,
    description: detail.description,
    envVars: detail.envVars,
    requirements: detail.requirements ?? []
  };
}

async function parseArgs(args) {
  const outputDir = stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR);
  const repeatCount = positiveIntegerArg(args, "--repeat-count", 2);
  return {
    ciArtifactDir: stringArg(args, "--ci-artifact-dir"),
    ciMarkdownFile: stringArg(args, "--ci-markdown-file"),
    ciMarkdownOnly: args.includes("--ci-markdown-only"),
    ciManifestFile: stringArg(args, "--ci-manifest-file"),
    ciSummaryFile: stringArg(args, "--ci-summary-file"),
    ciSummaryOnly: args.includes("--ci-summary-only"),
    externalRepeatCount: positiveIntegerArg(args, "--external-repeat-count", 2),
    intervalMs: nonNegativeIntegerArg(args, "--interval-ms", 0),
    minMonitorDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-monitor-distinct-index-report-paths", 1),
    minMonitorIndexRows: nonNegativeIntegerArg(args, "--min-monitor-index-rows", 1),
    minRepeatDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-repeat-distinct-index-report-paths", 1),
    minRepeatIndexRows: nonNegativeIntegerArg(args, "--min-repeat-index-rows", 1),
    outputDir: outputDir || await mkdtemp(join(tmpdir(), "foundry-storage-readiness-monitor-status-gate-")),
    repeatCount,
    requireMinDurationMs: nonNegativeIntegerArg(args, "--require-min-duration-ms", 0),
    requireReady: args.includes("--require-ready"),
    skipOperatorUi: args.includes("--skip-operator-ui"),
    strict: args.includes("--strict"),
    strictChildren: args.includes("--strict-children"),
    strictMonitor: !args.includes("--no-strict-monitor"),
    strictStatus: !args.includes("--no-strict-status")
  };
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      shell: false,
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (exitCode) => {
      resolve({ exitCode: exitCode ?? 1, stdout, stderr });
    });
  });
}

function parseJson(output) {
  const start = output.indexOf("{");
  if (start < 0) return undefined;
  return JSON.parse(output.slice(start));
}

function stringArg(args, name, fallback = undefined) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1]?.trim();
  if (!value) throw new Error(`${name} requires a value`);
  return value;
}

function positiveIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

function codeList(value) {
  return Array.isArray(value)
    ? value.map((entry) => typeof entry === "string" ? entry : stringField(entry?.code)).filter(Boolean)
    : [];
}

function uniqueList(values) {
  return [...new Set(Array.isArray(values) ? values : [])];
}

function requiredQuickCheckIds(value, key = "requiredQuickCheckIds") {
  return Array.isArray(value?.[key])
    ? value[key].map((entry) => stringField(entry)).filter(Boolean)
    : [];
}

function requiredCheckCoverage(value, key = "requiredCheckCoverage") {
  const coverage = objectField(value?.[key]);
  return {
    required: codeList(coverage.required),
    present: codeList(coverage.present),
    missing: codeList(coverage.missing)
  };
}

function childQuickChecks(value) {
  return Array.isArray(value)
    ? value.map((check) => ({
      id: stringField(check.id),
      ok: check.ok === true,
      status: stringField(check.status),
      findings: codeList(check.findings)
    }))
    : [];
}

function stringField(value) {
  return typeof value === "string" ? value : "";
}

function objectField(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function finding(code, message) {
  return { code, message };
}

export const testInternals = {
  EXTERNAL_DEPENDENCY_CHECK_IDS,
  REQUIRED_CHILD_QUICK_CHECK_IDS,
  actionAcceptance,
  actionConfiguration,
  actionQueueConfiguration,
  attachPromotionSummaries,
  ciDetail,
  ciArtifactPaths,
  ciHeadline,
  ciMarkdownSummary,
  helpText,
  gateFindings,
  monitorArgs,
  outputPayload,
  parseArgs,
  coverageSummary,
  externalDependencySummary,
  promotionCiSummary,
  promotionReadinessContract,
  promotionReadiness,
  remediationActionDetail,
  remediationActionQueue,
  remediationActionSources,
  remediationActions,
  readinessSummary,
  statusArgs,
  summarizeMonitor,
  summarizeStatus,
  shouldShowHelp,
  writeCiArtifacts
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
