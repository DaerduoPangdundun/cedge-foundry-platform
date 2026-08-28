import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { testInternals } from "./run_storage_readiness_monitor_status_gate.mjs";

const {
  EXTERNAL_DEPENDENCY_CHECK_IDS,
  REQUIRED_CHILD_QUICK_CHECK_IDS,
  actionAcceptance,
  actionConfiguration,
  actionQueueConfiguration,
  attachPromotionSummaries,
  ciArtifactPaths,
  ciDetail,
  ciHeadline,
  ciMarkdownSummary,
  gateFindings,
  helpText,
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
} = testInternals;

test("storage readiness promotion gate package script stays strict and ready-required", async () => {
  const packageJson = JSON.parse(await readFile("package.json", "utf8"));
  const script = String(packageJson.scripts?.["storage:readiness:promotion:gate"] ?? "");
  const artifactScript = String(packageJson.scripts?.["storage:readiness:promotion:gate:ci-artifacts"] ?? "");
  const summaryScript = String(packageJson.scripts?.["storage:readiness:promotion:gate:ci-summary"] ?? "");
  const markdownScript = String(packageJson.scripts?.["storage:readiness:promotion:gate:ci-markdown"] ?? "");
  const monitorArtifactScript = String(packageJson.scripts?.["storage:readiness:monitor:gate:ci-artifacts"] ?? "");
  const monitorSummaryScript = String(packageJson.scripts?.["storage:readiness:monitor:gate:ci-summary"] ?? "");
  const monitorMarkdownScript = String(packageJson.scripts?.["storage:readiness:monitor:gate:ci-markdown"] ?? "");
  const monitorHelpScript = String(packageJson.scripts?.["storage:readiness:monitor:gate:help"] ?? "");

  assert.match(script, /tools\/run_storage_readiness_monitor_status_gate\.mjs/);
  assert.match(script, /--require-ready/);
  assert.match(script, /--strict/);
  assert.match(artifactScript, /--require-ready/);
  assert.match(artifactScript, /--strict/);
  assert.match(artifactScript, /--ci-artifact-dir tmp\/storage-readiness-ci/);
  assert.match(summaryScript, /--require-ready/);
  assert.match(summaryScript, /--strict/);
  assert.match(summaryScript, /--ci-summary-only/);
  assert.match(markdownScript, /--require-ready/);
  assert.match(markdownScript, /--strict/);
  assert.match(markdownScript, /--ci-markdown-only/);
  assert.match(monitorArtifactScript, /tools\/run_storage_readiness_monitor_status_gate\.mjs/);
  assert.match(monitorArtifactScript, /--ci-artifact-dir tmp\/storage-readiness-ci/);
  assert.doesNotMatch(monitorArtifactScript, /--require-ready/);
  assert.match(monitorSummaryScript, /tools\/run_storage_readiness_monitor_status_gate\.mjs/);
  assert.match(monitorSummaryScript, /--ci-summary-only/);
  assert.doesNotMatch(monitorSummaryScript, /--require-ready/);
  assert.match(monitorMarkdownScript, /tools\/run_storage_readiness_monitor_status_gate\.mjs/);
  assert.match(monitorMarkdownScript, /--ci-markdown-only/);
  assert.doesNotMatch(monitorMarkdownScript, /--require-ready/);
  assert.match(monitorHelpScript, /tools\/run_storage_readiness_monitor_status_gate\.mjs/);
  assert.match(monitorHelpScript, /--help/);
  assert.doesNotMatch(monitorHelpScript, /--require-ready/);
});

test("storage readiness monitor status gate documents CLI help", () => {
  const text = helpText();

  assert.equal(shouldShowHelp(["--help"]), true);
  assert.equal(shouldShowHelp(["-h"]), true);
  assert.equal(shouldShowHelp([]), false);
  assert.match(text, /Storage readiness monitor status gate/);
  assert.match(text, /--require-ready/);
  assert.match(text, /--strict/);
  assert.match(text, /--ci-summary-only/);
  assert.match(text, /--ci-markdown-only/);
  assert.match(text, /--ci-artifact-dir <dir>/);
  assert.match(text, /--ci-summary-file <file>/);
  assert.match(text, /--ci-markdown-file <file>/);
  assert.match(text, /--ci-manifest-file <file>/);
  assert.match(text, /storage:readiness:monitor:gate:help/);
  assert.match(text, /storage:readiness:monitor:gate:ci-artifacts/);
  assert.match(text, /storage:readiness:promotion:gate:ci-artifacts/);
  assert.match(text, /storage:readiness:promotion:gate:ci-markdown/);
});

test("storage readiness monitor status gate keeps legacy promotionReady derived from promotionReadiness", () => {
  const blocked = promotionReadiness({
    coverage: coverageSummary(requiredCheckCoverage()),
    externalDependencies: externalDependencySummary(childQuickChecks()),
    readiness: readinessSummary(childQuickChecks())
  });
  const ready = promotionReadiness({
    coverage: coverageSummary(requiredCheckCoverage()),
    externalDependencies: externalDependencySummary(readyChildQuickChecks()),
    readiness: readinessSummary(readyChildQuickChecks())
  });

  assert.equal(blocked.ready, false);
  assert.equal(ready.ready, true);
});

test("storage readiness monitor status gate exposes promotion readiness contract metadata", () => {
  assert.deepEqual(promotionReadinessContract("promotion"), {
    version: 1,
    scope: "storage_readiness_promotion",
    mode: "promotion",
    requiredCheckCount: REQUIRED_CHILD_QUICK_CHECK_IDS.length,
    externalDependencyCount: EXTERNAL_DEPENDENCY_CHECK_IDS.length
  });
  assert.equal(promotionReadinessContract("unexpected").mode, "observation");
});

test("storage readiness monitor status gate builds compact CI summary", () => {
  assert.equal(ciHeadline({
    mode: "promotion",
    nextActionCode: "configure_object_store_backend",
    ready: false,
    status: "blocked"
  }), "storage readiness promotion blocked; next=configure_object_store_backend");
  assert.equal(ciDetail({
    blockedActionCodes: ["configure_object_store_backend"],
    configuredActionCodes: [],
    missingEnvVarCount: 1,
    reasonCodes: ["checks_not_ready"]
  }), "reasons=checks_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1");
  assert.equal(ciMarkdownSummary({
    blockedActionCodes: ["configure_object_store_backend"],
    configuredActionCodes: [],
    detail: "reasons=checks_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1",
    headline: "storage readiness observation blocked; next=configure_object_store_backend",
    missingEnvVarCount: 1,
    nextActionCode: "configure_object_store_backend",
    ready: false,
    reasonCodes: ["checks_not_ready"],
    status: "blocked"
  }), [
    "### storage readiness observation blocked; next=configure_object_store_backend",
    "",
    "- Status: blocked",
    "- Ready: no",
    "- Detail: reasons=checks_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1",
    "- Next action: `configure_object_store_backend`",
    "- Reasons: `checks_not_ready`",
    "- Blocked actions: `configure_object_store_backend`",
    "- Configured actions: none",
    "- Missing env vars: 1"
  ].join("\n"));
  assert.deepEqual(promotionCiSummary({
    ready: false,
    reasonCodes: ["checks_not_ready"],
    summary: {
      mode: "observation",
      status: "blocked",
      contract: promotionReadinessContract("observation"),
      nextActionCode: "configure_object_store_backend",
      nextActionConfigured: false,
      actionQueueConfiguration: {
        configuredActionCodes: [],
        blockedActionCodes: ["configure_object_store_backend"],
        missingEnvVarCount: 1
      }
    }
  }), {
    contractVersion: 1,
    scope: "storage_readiness_promotion",
    mode: "observation",
    status: "blocked",
    ready: false,
    reasonCodes: ["checks_not_ready"],
    headline: "storage readiness observation blocked; next=configure_object_store_backend",
    detail: "reasons=checks_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1",
    markdown: [
      "### storage readiness observation blocked; next=configure_object_store_backend",
      "",
      "- Status: blocked",
      "- Ready: no",
      "- Detail: reasons=checks_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1",
      "- Next action: `configure_object_store_backend`",
      "- Reasons: `checks_not_ready`",
      "- Blocked actions: `configure_object_store_backend`",
      "- Configured actions: none",
      "- Missing env vars: 1"
    ].join("\n"),
    nextActionCode: "configure_object_store_backend",
    nextActionConfigured: false,
    blockedActionCodes: ["configure_object_store_backend"],
    configuredActionCodes: [],
    missingEnvVarCount: 1
  });
});

test("storage readiness monitor status gate attaches top-level promotion and CI summaries", () => {
  const result = attachPromotionSummaries({
    status: {
      status: {
        childQuickChecks: childQuickChecks(),
        childQuickRequiredCheckCoverage: requiredCheckCoverage()
      }
    }
  }, { requireReady: true }, {
    PLATFORM_BLOB_BACKEND: "s3"
  });

  assert.equal(result.promotionReadiness.mode, "promotion");
  assert.equal(result.promotionReady, result.promotionReadiness.ready);
  assert.deepEqual(result.ciSummary, result.promotionReadiness.ciSummary);
  assert.equal(result.ciSummary.mode, "promotion");
  assert.equal(result.ciSummary.nextActionCode, "configure_object_store_backend");
  assert.equal(result.ciSummary.nextActionConfigured, true);
});

test("storage readiness monitor status gate can emit CI summary or Markdown only", () => {
  const result = attachPromotionSummaries({
    generatedAt: "2026-06-28T00:00:00.000Z",
    kind: "storage_readiness_monitor_status_gate",
    ok: true,
    status: {
      status: {
        childQuickChecks: readyChildQuickChecks(),
        childQuickRequiredCheckCoverage: requiredCheckCoverage({
          present: REQUIRED_CHILD_QUICK_CHECK_IDS
        })
      }
    }
  }, { requireReady: false });

  assert.equal(outputPayload(result, { ciMarkdownOnly: false, ciSummaryOnly: false }), result);
  assert.equal(outputPayload(result, { ciSummaryOnly: true }), result.ciSummary);
  assert.equal(outputPayload(result, { ciMarkdownOnly: true, ciSummaryOnly: true }), result.ciSummary.markdown);
  assert.match(outputPayload(result, { ciMarkdownOnly: true }), /^### storage readiness observation ready/);
  assert.equal(outputPayload(result, { ciSummaryOnly: true }).headline, "storage readiness observation ready");
});

test("storage readiness monitor status gate can write CI summary artifacts", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "foundry-storage-ci-artifacts-"));
  const artifactDir = join(outputDir, "artifacts");
  const summaryFile = join(outputDir, "nested", "ci-summary.json");
  const markdownFile = join(outputDir, "nested", "ci-summary.md");
  const result = attachPromotionSummaries({
    generatedAt: "2026-06-28T00:00:00.000Z",
    kind: "storage_readiness_monitor_status_gate",
    ok: true,
    status: {
      status: {
        childQuickChecks: readyChildQuickChecks(),
        childQuickRequiredCheckCoverage: requiredCheckCoverage({
          present: REQUIRED_CHILD_QUICK_CHECK_IDS
        })
      }
    }
  }, { requireReady: false });

  assert.deepEqual(ciArtifactPaths({ ciArtifactDir: artifactDir }), {
    artifactDir,
    summaryFile: join(artifactDir, "ci-summary.json"),
    markdownFile: join(artifactDir, "ci-summary.md"),
    manifestFile: join(artifactDir, "ci-artifacts.json")
  });
  assert.deepEqual(ciArtifactPaths({
    ciArtifactDir: artifactDir,
    ciMarkdownFile: markdownFile,
    ciManifestFile: join(outputDir, "custom", "ci-artifacts.json"),
    ciSummaryFile: summaryFile
  }), {
    artifactDir,
    summaryFile,
    markdownFile,
    manifestFile: join(outputDir, "custom", "ci-artifacts.json")
  });
  assert.deepEqual(await writeCiArtifacts(result, {}), {
    artifactDir: "",
    artifactPortableDir: "",
    summaryFile: "",
    markdownFile: "",
    manifestFile: "",
    contractVersion: 1,
    fileCount: 0,
    files: [],
    gateKind: "storage_readiness_monitor_status_gate",
    gateOk: true,
    generatedAt: "2026-06-28T00:00:00.000Z",
    kinds: [],
    manifestPortablePath: "",
    manifestWritten: false,
    promotionDetail: "reasons=none; blockedActions=0; configuredActions=0; missingEnvVars=0",
    promotionHeadline: "storage readiness observation ready",
    promotionMode: "observation",
    promotionNextActionCode: "",
    promotionNextActionConfigured: false,
    promotionReady: true,
    promotionReasonCodes: [],
    promotionStatus: "ready",
    remediationBlockedActionCodes: [],
    remediationConfiguredActionCodes: [],
    remediationMissingEnvVarCount: 0,
    scope: "storage_readiness_ci_artifacts",
    markdownPortableFile: "",
    summaryPortableFile: "",
    totalBytes: 0,
    writtenFiles: []
  });

  const artifactResult = await writeCiArtifacts(result, { ciArtifactDir: artifactDir });
  const artifactSummaryText = await readFile(join(artifactDir, "ci-summary.json"), "utf8");
  const artifactMarkdownText = await readFile(join(artifactDir, "ci-summary.md"), "utf8");
  const artifactManifestText = await readFile(join(artifactDir, "ci-artifacts.json"), "utf8");
  assert.deepEqual(artifactResult, {
    artifactDir,
    artifactPortableDir: portablePath(artifactDir),
    summaryFile: join(artifactDir, "ci-summary.json"),
    markdownFile: join(artifactDir, "ci-summary.md"),
    manifestFile: join(artifactDir, "ci-artifacts.json"),
    contractVersion: 1,
    fileCount: 2,
    files: [
      {
        kind: "summary_json",
        path: join(artifactDir, "ci-summary.json"),
        portablePath: portablePath(join(artifactDir, "ci-summary.json")),
        mediaType: "application/json",
        bytes: Buffer.byteLength(artifactSummaryText, "utf8"),
        sha256: sha256(artifactSummaryText)
      },
      {
        kind: "summary_markdown",
        path: join(artifactDir, "ci-summary.md"),
        portablePath: portablePath(join(artifactDir, "ci-summary.md")),
        mediaType: "text/markdown",
        bytes: Buffer.byteLength(artifactMarkdownText, "utf8"),
        sha256: sha256(artifactMarkdownText)
      }
    ],
    gateKind: "storage_readiness_monitor_status_gate",
    gateOk: true,
    generatedAt: "2026-06-28T00:00:00.000Z",
    kinds: ["summary_json", "summary_markdown"],
    manifestPortablePath: portablePath(join(artifactDir, "ci-artifacts.json")),
    manifestWritten: true,
    promotionDetail: "reasons=none; blockedActions=0; configuredActions=0; missingEnvVars=0",
    promotionHeadline: "storage readiness observation ready",
    promotionMode: "observation",
    promotionNextActionCode: "",
    promotionNextActionConfigured: false,
    promotionReady: true,
    promotionReasonCodes: [],
    promotionStatus: "ready",
    remediationBlockedActionCodes: [],
    remediationConfiguredActionCodes: [],
    remediationMissingEnvVarCount: 0,
    scope: "storage_readiness_ci_artifacts",
    markdownPortableFile: portablePath(join(artifactDir, "ci-summary.md")),
    summaryPortableFile: portablePath(join(artifactDir, "ci-summary.json")),
    totalBytes: Buffer.byteLength(artifactSummaryText, "utf8") + Buffer.byteLength(artifactMarkdownText, "utf8"),
    writtenFiles: [
      join(artifactDir, "ci-summary.json"),
      join(artifactDir, "ci-summary.md"),
      join(artifactDir, "ci-artifacts.json")
    ]
  });
  assert.deepEqual(JSON.parse(artifactManifestText), artifactResult);
  assert.equal(JSON.parse(artifactSummaryText).headline, "storage readiness observation ready");
  assert.match(artifactMarkdownText, /^### storage readiness observation ready/);

  const explicitResult = await writeCiArtifacts(result, {
    ciMarkdownFile: markdownFile,
    ciSummaryFile: summaryFile
  });
  const explicitSummaryText = await readFile(summaryFile, "utf8");
  const explicitMarkdownText = await readFile(markdownFile, "utf8");
  assert.deepEqual(explicitResult, {
    artifactDir: "",
    artifactPortableDir: "",
    summaryFile,
    markdownFile,
    manifestFile: "",
    contractVersion: 1,
    fileCount: 2,
    files: [
      {
        kind: "summary_json",
        path: summaryFile,
        portablePath: portablePath(summaryFile),
        mediaType: "application/json",
        bytes: Buffer.byteLength(explicitSummaryText, "utf8"),
        sha256: sha256(explicitSummaryText)
      },
      {
        kind: "summary_markdown",
        path: markdownFile,
        portablePath: portablePath(markdownFile),
        mediaType: "text/markdown",
        bytes: Buffer.byteLength(explicitMarkdownText, "utf8"),
        sha256: sha256(explicitMarkdownText)
      }
    ],
    gateKind: "storage_readiness_monitor_status_gate",
    gateOk: true,
    generatedAt: "2026-06-28T00:00:00.000Z",
    kinds: ["summary_json", "summary_markdown"],
    manifestPortablePath: "",
    manifestWritten: false,
    promotionDetail: "reasons=none; blockedActions=0; configuredActions=0; missingEnvVars=0",
    promotionHeadline: "storage readiness observation ready",
    promotionMode: "observation",
    promotionNextActionCode: "",
    promotionNextActionConfigured: false,
    promotionReady: true,
    promotionReasonCodes: [],
    promotionStatus: "ready",
    remediationBlockedActionCodes: [],
    remediationConfiguredActionCodes: [],
    remediationMissingEnvVarCount: 0,
    scope: "storage_readiness_ci_artifacts",
    markdownPortableFile: portablePath(markdownFile),
    summaryPortableFile: portablePath(summaryFile),
    totalBytes: Buffer.byteLength(explicitSummaryText, "utf8") + Buffer.byteLength(explicitMarkdownText, "utf8"),
    writtenFiles: [summaryFile, markdownFile]
  });

  assert.equal(JSON.parse(explicitSummaryText).headline, "storage readiness observation ready");
  assert.match(explicitMarkdownText, /^### storage readiness observation ready/);
  assert.equal(portablePath("tmp\\storage-readiness-ci\\ci-summary.json"), "tmp/storage-readiness-ci/ci-summary.json");
});

function portablePath(filePath) {
  return String(filePath).replaceAll("\\", "/");
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

test("storage readiness monitor status gate parses defaults and thresholds", async () => {
  assert.deepEqual(await parseArgs([
    "--output-dir", "tmp/readiness-monitor-status-gate",
    "--ci-artifact-dir", "tmp/ci-artifacts",
    "--ci-summary-file", "tmp/ci-summary.json",
    "--ci-markdown-file", "tmp/ci-summary.md",
    "--ci-manifest-file", "tmp/ci-artifacts.json",
    "--repeat-count", "3",
    "--external-repeat-count", "4",
    "--interval-ms", "250",
    "--require-min-duration-ms", "500",
    "--min-monitor-index-rows", "2",
    "--min-monitor-distinct-index-report-paths", "2",
    "--min-repeat-index-rows", "2",
    "--min-repeat-distinct-index-report-paths", "2",
    "--skip-operator-ui",
    "--ci-markdown-only",
    "--ci-summary-only",
    "--require-ready",
    "--strict",
    "--strict-children"
  ]), {
    ciArtifactDir: "tmp/ci-artifacts",
    ciMarkdownFile: "tmp/ci-summary.md",
    ciMarkdownOnly: true,
    ciManifestFile: "tmp/ci-artifacts.json",
    ciSummaryFile: "tmp/ci-summary.json",
    ciSummaryOnly: true,
    externalRepeatCount: 4,
    intervalMs: 250,
    minMonitorDistinctIndexReportPaths: 2,
    minMonitorIndexRows: 2,
    minRepeatDistinctIndexReportPaths: 2,
    minRepeatIndexRows: 2,
    outputDir: "tmp/readiness-monitor-status-gate",
    repeatCount: 3,
    requireMinDurationMs: 500,
    requireReady: true,
    skipOperatorUi: true,
    strict: true,
    strictChildren: true,
    strictMonitor: true,
    strictStatus: true
  });
});

test("storage readiness monitor status gate builds monitor and status commands", () => {
  const options = {
    externalRepeatCount: 2,
    intervalMs: 250,
    minMonitorDistinctIndexReportPaths: 1,
    minMonitorIndexRows: 1,
    minRepeatDistinctIndexReportPaths: 1,
    minRepeatIndexRows: 1,
    outputDir: "tmp/readiness-monitor-status-gate",
    repeatCount: 2,
    requireMinDurationMs: 250,
    requireReady: true,
    skipOperatorUi: true,
    strictChildren: false,
    strictMonitor: true,
    strictStatus: true
  };

  assert.deepEqual(monitorArgs(options), [
    "tools/storage/run_storage_readiness_monitor_gate.mjs",
    "--output-dir", "tmp/readiness-monitor-status-gate",
    "--repeat-count", "2",
    "--external-repeat-count", "2",
    "--interval-ms", "250",
    "--require-min-duration-ms", "250",
    "--min-repeat-index-rows", "1",
    "--min-repeat-distinct-index-report-paths", "1",
    "--skip-operator-ui",
    "--require-ready",
    "--strict"
  ]);
  assert.deepEqual(statusArgs(options), [
    "tools/storage/check_storage_readiness_monitor_status.mjs",
    "--output-dir", "tmp/readiness-monitor-status-gate",
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--min-repeat-index-rows", "1",
    "--min-repeat-distinct-index-report-paths", "1",
    "--min-child-quick-index-rows", "2",
    "--min-child-quick-distinct-index-report-paths", "2",
    ...REQUIRED_CHILD_QUICK_CHECK_IDS.flatMap((id) => ["--require-child-quick-check", id]),
    "--require-min-duration-ms", "250",
    "--require-ready",
    "--strict"
  ]);
});

test("storage readiness monitor status gate reports monitor and status failures", () => {
  const findings = gateFindings({
    monitorRun: { exitCode: 1 },
    monitor: { ok: false },
    statusRun: { exitCode: 1 },
    status: { ok: false }
  });

  assert.deepEqual(findings.map((finding) => finding.code), [
    "monitor_gate_failed",
    "monitor_status_failed"
  ]);
});

test("storage readiness monitor status gate summarizes child quick readiness", () => {
  const checks = childQuickChecks();
  checks[0] = {
    ...checks[0],
    findings: ["repeat_source_not_ready", "repeat_source_not_ready", "repeat_credentials_not_verified"]
  };

  assert.deepEqual(readinessSummary(checks), {
    total: 5,
    ready: 3,
    notReady: 2,
    warning: 0,
    failed: 0,
    readyForPromotion: false,
    blockers: [
      {
        id: "source-mirror-external-preflight",
        status: "not_ready",
        findings: ["repeat_source_not_ready", "repeat_credentials_not_verified"]
      },
      { id: "object-store-real-bucket-preflight", status: "not_ready", findings: ["backend_not_object_store"] }
    ]
  });

  assert.equal(readinessSummary(readyChildQuickChecks()).readyForPromotion, true);
});

test("storage readiness monitor status gate summarizes child quick coverage", () => {
  assert.deepEqual(coverageSummary(requiredCheckCoverage()), {
    required: 5,
    present: 5,
    missing: 0,
    complete: true,
    missingCheckIds: []
  });

  assert.deepEqual(coverageSummary({
    required: REQUIRED_CHILD_QUICK_CHECK_IDS,
    present: REQUIRED_CHILD_QUICK_CHECK_IDS.filter((id) => id !== "incremental-persistence-semantics"),
    missing: ["incremental-persistence-semantics"]
  }), {
    required: 5,
    present: 4,
    missing: 1,
    complete: false,
    missingCheckIds: ["incremental-persistence-semantics"]
  });
});

test("storage readiness monitor status gate summarizes external dependency blockers", () => {
  const checks = childQuickChecks();
  checks[0] = {
    ...checks[0],
    findings: ["base_url_missing", "credentials_missing", "project_scope_missing", "base_url_missing"]
  };

  assert.deepEqual(externalDependencySummary(checks), {
    total: 2,
    ready: 0,
    blocked: 2,
    readyForPromotion: false,
    blockedActions: [
      "configure_windchill_source_base_url",
      "configure_windchill_source_credentials",
      "configure_windchill_project_scope",
      "configure_object_store_backend"
    ],
    actionDetails: [
      {
        code: "configure_windchill_source_base_url",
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
      {
        code: "configure_windchill_source_credentials",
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
      {
        code: "configure_windchill_project_scope",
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
      {
        code: "configure_object_store_backend",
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
      }
    ],
    dependencies: [
      {
        id: "source-mirror-external-preflight",
        status: "not_ready",
        ready: false,
        blocker: true,
        findings: ["base_url_missing", "credentials_missing", "project_scope_missing"],
        remediationActions: [
          "configure_windchill_source_base_url",
          "configure_windchill_source_credentials",
          "configure_windchill_project_scope"
        ]
      },
      {
        id: "object-store-real-bucket-preflight",
        status: "not_ready",
        ready: false,
        blocker: true,
        findings: ["backend_not_object_store"],
        remediationActions: ["configure_object_store_backend"]
      }
    ]
  });

  assert.deepEqual(externalDependencySummary(readyChildQuickChecks()), {
    total: 2,
    ready: 2,
    blocked: 0,
    readyForPromotion: true,
    blockedActions: [],
    actionDetails: [],
    dependencies: EXTERNAL_DEPENDENCY_CHECK_IDS.map((id) => ({
      id,
      status: "ready",
      ready: true,
      blocker: false,
      findings: [],
      remediationActions: []
    }))
  });
});

test("storage readiness monitor status gate maps external blocker remediation actions", () => {
  assert.deepEqual(remediationActions("source-mirror-external-preflight", [
    "base_url_invalid",
    "credentials_incomplete",
    "domains_missing"
  ], "not_ready"), [
    "configure_windchill_source_base_url",
    "configure_windchill_source_credentials",
    "configure_windchill_wrs_domains"
  ]);
  assert.deepEqual(remediationActions("object-store-real-bucket-preflight", [
    "bucket_missing",
    "credentials_incomplete"
  ], "not_ready"), [
    "configure_object_store_bucket",
    "configure_object_store_credentials"
  ]);
  assert.deepEqual(remediationActions("source-mirror-external-preflight", [], "missing"), [
    "restore_external_dependency_check"
  ]);
  assert.deepEqual(remediationActions("object-store-real-bucket-preflight", [
    "backend_not_object_store"
  ], "ready"), []);
});

test("storage readiness monitor status gate describes remediation action env vars", () => {
  assert.deepEqual(remediationActionDetail("configure_object_store_credentials"), {
    code: "configure_object_store_credentials",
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
  });
  assert.deepEqual(remediationActionDetail("unknown_action"), {
    code: "unknown_action",
    description: "Review the readiness blocker and add a remediation mapping.",
    envVars: [],
    requirements: []
  });
});

test("storage readiness monitor status gate summarizes action acceptance requirements", () => {
  assert.deepEqual(actionAcceptance(remediationActionDetail("configure_object_store_backend").requirements), {
    requirementCount: 1,
    requirementKinds: ["allowedValues"],
    envVars: ["PLATFORM_BLOB_BACKEND"],
    allowedValues: ["s3", "oss"]
  });
  assert.deepEqual(actionAcceptance(remediationActionDetail("configure_windchill_source_credentials").requirements), {
    requirementCount: 3,
    requirementKinds: ["allOf"],
    envVars: [
      "PLATFORM_WINDCHILL_SOURCE_USERNAME",
      "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
      "PLATFORM_WINDCHILL_USERNAME",
      "PLATFORM_WINDCHILL_PASSWORD",
      "WINDCHILL_USERNAME",
      "WINDCHILL_PASSWORD"
    ],
    allowedValues: []
  });
});

test("storage readiness monitor status gate summarizes action configuration without values", () => {
  assert.deepEqual(actionConfiguration(remediationActionDetail("configure_object_store_backend").requirements, {
    PLATFORM_BLOB_BACKEND: "s3"
  }), {
    configuredEnvVars: ["PLATFORM_BLOB_BACKEND"],
    missingEnvVars: [],
    requirementStatuses: [
      {
        kind: "allowedValues",
        envVars: ["PLATFORM_BLOB_BACKEND"],
        configuredEnvVars: ["PLATFORM_BLOB_BACKEND"],
        missingEnvVars: [],
        satisfied: true
      }
    ],
    satisfiedRequirementCount: 1,
    satisfied: true
  });
  assert.deepEqual(actionConfiguration(remediationActionDetail("configure_windchill_source_credentials").requirements, {
    PLATFORM_WINDCHILL_SOURCE_USERNAME: "wcadmin"
  }), {
    configuredEnvVars: ["PLATFORM_WINDCHILL_SOURCE_USERNAME"],
    missingEnvVars: [
      "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
      "PLATFORM_WINDCHILL_USERNAME",
      "PLATFORM_WINDCHILL_PASSWORD",
      "WINDCHILL_USERNAME",
      "WINDCHILL_PASSWORD"
    ],
    requirementStatuses: [
      {
        kind: "allOf",
        envVars: [
          "PLATFORM_WINDCHILL_SOURCE_USERNAME",
          "PLATFORM_WINDCHILL_SOURCE_PASSWORD"
        ],
        configuredEnvVars: ["PLATFORM_WINDCHILL_SOURCE_USERNAME"],
        missingEnvVars: ["PLATFORM_WINDCHILL_SOURCE_PASSWORD"],
        satisfied: false
      },
      {
        kind: "allOf",
        envVars: [
          "PLATFORM_WINDCHILL_USERNAME",
          "PLATFORM_WINDCHILL_PASSWORD"
        ],
        configuredEnvVars: [],
        missingEnvVars: [
          "PLATFORM_WINDCHILL_USERNAME",
          "PLATFORM_WINDCHILL_PASSWORD"
        ],
        satisfied: false
      },
      {
        kind: "allOf",
        envVars: [
          "WINDCHILL_USERNAME",
          "WINDCHILL_PASSWORD"
        ],
        configuredEnvVars: [],
        missingEnvVars: [
          "WINDCHILL_USERNAME",
          "WINDCHILL_PASSWORD"
        ],
        satisfied: false
      }
    ],
    satisfiedRequirementCount: 0,
    satisfied: false
  });
});

test("storage readiness monitor status gate prioritizes remediation action queue", () => {
  const queue = remediationActionQueue([
    "configure_object_store_backend",
    "unknown_action",
    "configure_windchill_project_scope",
    "restore_external_dependency_check",
    "configure_windchill_source_base_url"
  ]);
  assert.deepEqual(queue.map((action) => ({
    code: action.code,
    priority: action.priority,
    sources: action.sources
  })), [
    { code: "restore_external_dependency_check", priority: 0, sources: [] },
    { code: "configure_windchill_source_base_url", priority: 10, sources: [] },
    { code: "configure_windchill_project_scope", priority: 30, sources: [] },
    { code: "configure_object_store_backend", priority: 50, sources: [] },
    { code: "unknown_action", priority: 999, sources: [] }
  ]);
});

test("storage readiness monitor status gate summarizes action queue configuration", () => {
  assert.deepEqual(actionQueueConfiguration(remediationActionQueue([
    "configure_windchill_source_base_url",
    "configure_object_store_backend"
  ], new Map(), {
    PLATFORM_WINDCHILL_SOURCE_BASE_URL: "https://windchill.example.test/Windchill"
  })), {
    total: 2,
    configured: 1,
    blocked: 1,
    satisfied: false,
    configuredActionCodes: ["configure_windchill_source_base_url"],
    blockedActionCodes: ["configure_object_store_backend"],
    missingEnvVarCount: 4
  });
  assert.deepEqual(actionQueueConfiguration([]), {
    total: 0,
    configured: 0,
    blocked: 0,
    satisfied: false,
    configuredActionCodes: [],
    blockedActionCodes: [],
    missingEnvVarCount: 0
  });
});

test("storage readiness monitor status gate links remediation actions to blocker sources", () => {
  const sources = remediationActionSources(externalDependencySummary(childQuickChecks()).dependencies);
  assert.deepEqual(sources.get("configure_object_store_backend"), [
    {
      dependencyId: "object-store-real-bucket-preflight",
      status: "not_ready",
      findings: ["backend_not_object_store"]
    }
  ]);
});

test("storage readiness monitor status gate summarizes promotion readiness blockers", () => {
  const readiness = readinessSummary(childQuickChecks());
  const coverage = coverageSummary(requiredCheckCoverage());
  const externalDependencies = externalDependencySummary(childQuickChecks());

  assert.deepEqual(promotionReadiness({ coverage, externalDependencies, readiness }), {
    ready: false,
    mode: "observation",
    contract: {
      version: 1,
      scope: "storage_readiness_promotion",
      mode: "observation",
      requiredCheckCount: 5,
      externalDependencyCount: 2
    },
    nextAction: {
      code: "configure_object_store_backend",
      description: "Switch blob storage from local-fs to a real object store backend.",
      envVars: ["PLATFORM_BLOB_BACKEND"],
      requirements: [
        {
          kind: "allowedValues",
          envVar: "PLATFORM_BLOB_BACKEND",
          values: ["s3", "oss"]
        }
      ],
      acceptance: {
        requirementCount: 1,
        requirementKinds: ["allowedValues"],
        envVars: ["PLATFORM_BLOB_BACKEND"],
        allowedValues: ["s3", "oss"]
      },
      configuration: {
        configuredEnvVars: [],
        missingEnvVars: ["PLATFORM_BLOB_BACKEND"],
        requirementStatuses: [
          {
            kind: "allowedValues",
            envVars: ["PLATFORM_BLOB_BACKEND"],
            configuredEnvVars: [],
            missingEnvVars: ["PLATFORM_BLOB_BACKEND"],
            satisfied: false
          }
        ],
        satisfiedRequirementCount: 0,
        satisfied: false
      },
      priority: 50,
      sources: [
        {
          dependencyId: "object-store-real-bucket-preflight",
          status: "not_ready",
          findings: ["backend_not_object_store"]
        }
      ]
    },
    reasonCodes: [
      "checks_not_ready",
      "external_dependencies_not_ready"
    ],
    summary: {
      mode: "observation",
      contract: {
        version: 1,
        scope: "storage_readiness_promotion",
        mode: "observation",
        requiredCheckCount: 5,
        externalDependencyCount: 2
      },
      status: "blocked",
      reasonCount: 2,
      missingCheckCount: 0,
      readinessBlockerCount: 2,
      externalDependencyBlockerCount: 2,
      blockedActionCount: 1,
      nextActionCode: "configure_object_store_backend",
      nextActionConfigured: false,
      nextActionMissingEnvVarCount: 1,
      actionQueueConfiguration: {
        total: 1,
        configured: 0,
        blocked: 1,
        satisfied: false,
        configuredActionCodes: [],
        blockedActionCodes: ["configure_object_store_backend"],
        missingEnvVarCount: 1
      }
    },
    ciSummary: {
      contractVersion: 1,
      scope: "storage_readiness_promotion",
      mode: "observation",
      status: "blocked",
      ready: false,
      reasonCodes: [
        "checks_not_ready",
        "external_dependencies_not_ready"
      ],
      headline: "storage readiness observation blocked; next=configure_object_store_backend",
      detail: "reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1",
      markdown: [
        "### storage readiness observation blocked; next=configure_object_store_backend",
        "",
        "- Status: blocked",
        "- Ready: no",
        "- Detail: reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=1; configuredActions=0; missingEnvVars=1",
        "- Next action: `configure_object_store_backend`",
        "- Reasons: `checks_not_ready`, `external_dependencies_not_ready`",
        "- Blocked actions: `configure_object_store_backend`",
        "- Configured actions: none",
        "- Missing env vars: 1"
      ].join("\n"),
      nextActionCode: "configure_object_store_backend",
      nextActionConfigured: false,
      blockedActionCodes: ["configure_object_store_backend"],
      configuredActionCodes: [],
      missingEnvVarCount: 1
    },
    coverageComplete: true,
    allChecksReady: false,
    externalDependenciesReady: false,
    blockers: {
      missingCheckIds: [],
      readiness: [
        { id: "source-mirror-external-preflight", status: "not_ready", findings: [] },
        { id: "object-store-real-bucket-preflight", status: "not_ready", findings: ["backend_not_object_store"] }
      ],
      externalDependencies: [
        {
          id: "source-mirror-external-preflight",
          status: "not_ready",
          findings: [],
          remediationActions: []
        },
        {
          id: "object-store-real-bucket-preflight",
          status: "not_ready",
          findings: ["backend_not_object_store"],
          remediationActions: ["configure_object_store_backend"]
        }
      ],
      blockedActions: ["configure_object_store_backend"],
      actionQueue: [
        {
          code: "configure_object_store_backend",
          description: "Switch blob storage from local-fs to a real object store backend.",
          envVars: ["PLATFORM_BLOB_BACKEND"],
          requirements: [
            {
              kind: "allowedValues",
              envVar: "PLATFORM_BLOB_BACKEND",
              values: ["s3", "oss"]
            }
          ],
          acceptance: {
            requirementCount: 1,
            requirementKinds: ["allowedValues"],
            envVars: ["PLATFORM_BLOB_BACKEND"],
            allowedValues: ["s3", "oss"]
          },
          configuration: {
            configuredEnvVars: [],
            missingEnvVars: ["PLATFORM_BLOB_BACKEND"],
            requirementStatuses: [
              {
                kind: "allowedValues",
                envVars: ["PLATFORM_BLOB_BACKEND"],
                configuredEnvVars: [],
                missingEnvVars: ["PLATFORM_BLOB_BACKEND"],
                satisfied: false
              }
            ],
            satisfiedRequirementCount: 0,
            satisfied: false
          },
          priority: 50,
          sources: [
            {
              dependencyId: "object-store-real-bucket-preflight",
              status: "not_ready",
              findings: ["backend_not_object_store"]
            }
          ]
        }
      ],
      actionDetails: [
        {
          code: "configure_object_store_backend",
          description: "Switch blob storage from local-fs to a real object store backend.",
          envVars: ["PLATFORM_BLOB_BACKEND"],
          requirements: [
            {
              kind: "allowedValues",
              envVar: "PLATFORM_BLOB_BACKEND",
              values: ["s3", "oss"]
            }
          ]
        }
      ]
    }
  });

  assert.equal(promotionReadiness({
    coverage,
    externalDependencies,
    mode: "promotion",
    readiness
  }).summary.mode, "promotion");

  assert.deepEqual(promotionReadiness({
    coverage: coverageSummary(requiredCheckCoverage()),
    externalDependencies: externalDependencySummary(readyChildQuickChecks()),
    readiness: readinessSummary(readyChildQuickChecks())
  }), {
    ready: true,
    mode: "observation",
    contract: {
      version: 1,
      scope: "storage_readiness_promotion",
      mode: "observation",
      requiredCheckCount: 5,
      externalDependencyCount: 2
    },
    nextAction: null,
    reasonCodes: [],
    summary: {
      mode: "observation",
      contract: {
        version: 1,
        scope: "storage_readiness_promotion",
        mode: "observation",
        requiredCheckCount: 5,
        externalDependencyCount: 2
      },
      status: "ready",
      reasonCount: 0,
      missingCheckCount: 0,
      readinessBlockerCount: 0,
      externalDependencyBlockerCount: 0,
      blockedActionCount: 0,
      nextActionCode: "",
      nextActionConfigured: false,
      nextActionMissingEnvVarCount: 0,
      actionQueueConfiguration: {
        total: 0,
        configured: 0,
        blocked: 0,
        satisfied: false,
        configuredActionCodes: [],
        blockedActionCodes: [],
        missingEnvVarCount: 0
      }
    },
    ciSummary: {
      contractVersion: 1,
      scope: "storage_readiness_promotion",
      mode: "observation",
      status: "ready",
      ready: true,
      reasonCodes: [],
      headline: "storage readiness observation ready",
      detail: "reasons=none; blockedActions=0; configuredActions=0; missingEnvVars=0",
      markdown: [
        "### storage readiness observation ready",
        "",
        "- Status: ready",
        "- Ready: yes",
        "- Detail: reasons=none; blockedActions=0; configuredActions=0; missingEnvVars=0",
        "- Next action: none",
        "- Reasons: none",
        "- Blocked actions: none",
        "- Configured actions: none",
        "- Missing env vars: 0"
      ].join("\n"),
      nextActionCode: "",
      nextActionConfigured: false,
      blockedActionCodes: [],
      configuredActionCodes: [],
      missingEnvVarCount: 0
    },
    coverageComplete: true,
    allChecksReady: true,
    externalDependenciesReady: true,
    blockers: {
      missingCheckIds: [],
      readiness: [],
      externalDependencies: [],
      blockedActions: [],
      actionQueue: [],
      actionDetails: []
    }
  });
});

test("storage readiness monitor status gate summarizes monitor and status evidence", () => {
  assert.deepEqual(summarizeMonitor({ exitCode: 0 }, {
    ok: true,
    repeatCount: 2,
    findings: [],
    artifacts: {
      reportPath: "monitor.json",
      latestPath: "monitor-latest.json",
      indexPath: "monitor-index.jsonl"
    },
    repeat: {
      durationMs: 1000,
      requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage(),
      childQuickChecks: childQuickChecks(),
      childQuickArtifacts: {
        statusIndexRows: 2,
        statusDistinctIndexReportPaths: 2
      }
    },
    status: {
      artifacts: {
        indexRows: 1,
        distinctIndexReportPaths: 1
      }
    }
  }), {
    ok: true,
    exitCode: 0,
    repeatCount: 2,
    repeatDurationMs: 1000,
    findings: [],
    artifacts: {
      reportPath: "monitor.json",
      latestPath: "monitor-latest.json",
      indexPath: "monitor-index.jsonl"
    },
    repeat: {
      childQuickIndexRows: 2,
      childQuickDistinctIndexReportPaths: 2,
      requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage(),
      childQuickChecks: childQuickChecks()
    },
    status: {
      artifactIndexRows: 1,
      artifactDistinctIndexReportPaths: 1
    }
  });

  assert.deepEqual(summarizeStatus({ exitCode: 0 }, {
    ok: true,
    findings: [],
    summary: {
      artifacts: {
        verified: true,
        indexRows: 1,
        distinctIndexReportPaths: 1
      },
      repeat: {
        durationMs: 1000,
        requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
        childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
        childQuickRequiredCheckCoverage: requiredCheckCoverage(),
        childQuickChecks: childQuickChecks(),
        childQuickIndexRows: 2,
        childQuickDistinctIndexReportPaths: 2
      },
      status: {
        artifactIndexRows: 1,
        artifactDistinctIndexReportPaths: 1,
        requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
        childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
        childQuickRequiredCheckCoverage: requiredCheckCoverage(),
        childQuickChecks: childQuickChecks()
      }
    }
  }), {
    ok: true,
    exitCode: 0,
    findings: [],
    artifacts: {
      verified: true,
      indexRows: 1,
      distinctIndexReportPaths: 1
    },
    repeat: {
      durationMs: 1000,
      requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage(),
      childQuickChecks: childQuickChecks(),
      childQuickIndexRows: 2,
      childQuickDistinctIndexReportPaths: 2
    },
    status: {
      artifactIndexRows: 1,
      artifactDistinctIndexReportPaths: 1,
      requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage(),
      childQuickChecks: childQuickChecks()
    }
  });
});

function requiredCheckCoverage() {
  return {
    required: REQUIRED_CHILD_QUICK_CHECK_IDS,
    present: REQUIRED_CHILD_QUICK_CHECK_IDS,
    missing: []
  };
}

function childQuickChecks() {
  return [
    { id: "source-mirror-external-preflight", ok: true, status: "not_ready", findings: [] },
    { id: "source-mirror-replay-server", ok: true, status: "ready", findings: [] },
    { id: "incremental-persistence-semantics", ok: true, status: "ready", findings: [] },
    { id: "object-store-real-bucket-preflight", ok: false, status: "not_ready", findings: ["backend_not_object_store"] },
    { id: "materialization-scheduler-server", ok: true, status: "ready", findings: [] }
  ];
}

function readyChildQuickChecks() {
  return REQUIRED_CHILD_QUICK_CHECK_IDS.map((id) => ({
    id,
    ok: true,
    status: "ready",
    findings: []
  }));
}
