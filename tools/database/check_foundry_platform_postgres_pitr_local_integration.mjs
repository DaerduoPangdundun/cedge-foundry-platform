import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const HOUR_MS = 60 * 60 * 1000;
const REQUIRED_RECONCILIATION = new Set([
  "base_seed",
  "full_diff_incr_chain",
  "before_target_marker",
  "after_target_marker_excluded",
  "database_system_identifier",
  "recovery_promoted",
  "zero_published_ports",
  "dedicated_network",
  "last_replay_before_target"
]);

export const defaultPitrLocalIntegrationStatusOptions = {
  evidenceDir: "artifacts/postgres-pitr-integration",
  warningAgeHours: 14 * 24,
  criticalAgeHours: 31 * 24,
  targetRtoMinutes: 15,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  maximumEvidenceFiles: 64,
  maximumEvidenceBytes: 1024 * 1024,
  strict: false
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL local S3 PITR integration status",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:integration:status",
    "  npm run docker:backup:pitr:integration:status:strict",
    "",
    "Behavior:",
    "  Reads bounded local-only PITR integration evidence and never connects to PostgreSQL or Docker.",
    "  Verifies freshness, RTO, encrypted full/diff/incr chain, target-time boundary, isolation, and cleanup.",
    "  Local integration evidence never establishes off-host or production PITR readiness."
  ].join("\n"));
}

function numberArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parsePitrLocalIntegrationStatusArgs(args) {
  return {
    evidenceDir: stringArg(args, "--evidence-dir", defaultPitrLocalIntegrationStatusOptions.evidenceDir),
    warningAgeHours: numberArg(args, "--warning-age-hours", defaultPitrLocalIntegrationStatusOptions.warningAgeHours, 1, 8760),
    criticalAgeHours: numberArg(args, "--critical-age-hours", defaultPitrLocalIntegrationStatusOptions.criticalAgeHours, 2, 17_520),
    targetRtoMinutes: numberArg(args, "--target-rto-minutes", defaultPitrLocalIntegrationStatusOptions.targetRtoMinutes, 1, 240),
    clockSkewToleranceMs: numberArg(args, "--clock-skew-tolerance-minutes", defaultPitrLocalIntegrationStatusOptions.clockSkewToleranceMs / 60_000, 1, 60) * 60_000,
    maximumEvidenceFiles: Math.floor(numberArg(args, "--maximum-evidence-files", defaultPitrLocalIntegrationStatusOptions.maximumEvidenceFiles, 1, 1000)),
    maximumEvidenceBytes: Math.floor(numberArg(args, "--maximum-evidence-bytes", defaultPitrLocalIntegrationStatusOptions.maximumEvidenceBytes, 1024, 16 * 1024 * 1024)),
    strict: args.includes("--strict")
  };
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

function finding(severity, code, message) {
  return { severity, code, message };
}

function timestamps(evidence) {
  const values = {
    startedAt: Date.parse(evidence?.startedAt ?? ""),
    completedAt: Date.parse(evidence?.completedAt ?? ""),
    beforeMarkerAt: Date.parse(evidence?.beforeMarkerAt ?? ""),
    targetTime: Date.parse(evidence?.targetTime ?? ""),
    afterMarkerAt: Date.parse(evidence?.afterMarkerAt ?? ""),
    lastReplayedTransactionAt: Date.parse(evidence?.lastReplayedTransactionAt ?? "")
  };
  return { ...values, valid: Object.values(values).every(Number.isFinite) };
}

export function evaluatePitrLocalIntegrationEvidence(evidence, options = {}) {
  const resolved = { ...defaultPitrLocalIntegrationStatusOptions, ...options };
  const nowMs = Date.parse(options.now ?? new Date().toISOString());
  const findings = [];
  const reconciliation = Array.isArray(evidence?.reconciliation) ? evidence.reconciliation : [];
  const reconciliationNames = new Set(reconciliation.filter((item) => item?.matched === true).map((item) => item.name));
  const chainTypes = new Set((Array.isArray(evidence?.backupChain) ? evidence.backupChain : []).map((backup) => backup?.type));
  const time = timestamps(evidence);
  const structurallyValid = evidence?.kind === "platform_postgres_pitr_local_s3_integration_evidence"
    && evidence?.status === "ok"
    && evidence?.localOnly === true
    && evidence?.establishesOffHostReadiness === false
    && evidence?.establishesProductionReadiness === false
    && evidence?.transport?.type === "s3-compatible"
    && evidence?.transport?.tls === true
    && evidence?.repositoryEncryption === "aes-256-cbc"
    && typeof evidence?.backupLabel === "string" && evidence.backupLabel.length > 0
    && typeof evidence?.chainFullBackupLabel === "string" && evidence.chainFullBackupLabel.length > 0
    && ["full", "diff", "incr"].every((type) => chainTypes.has(type))
    && typeof evidence?.databaseSystemId === "string" && /^\d+$/u.test(evidence.databaseSystemId)
    && Number.isFinite(Number(evidence?.repository?.objectCount)) && Number(evidence.repository.objectCount) > 0
    && Number.isFinite(Number(evidence?.repository?.totalBytes)) && Number(evidence.repository.totalBytes) > 0
    && evidence?.isolation?.publishedPorts === 0
    && evidence?.isolation?.dedicatedNetwork === true
    && evidence?.isolation?.ephemeralVolumes === true
    && evidence?.cleanupVerified === true
    && reconciliation.every((item) => item?.matched === true)
    && [...REQUIRED_RECONCILIATION].every((name) => reconciliationNames.has(name));
  if (!structurallyValid) findings.push(finding("critical", "pitr_local_integration_evidence_invalid", "local PITR integration evidence is incomplete or violates its isolation contract"));
  if (!time.valid
    || !(time.startedAt <= time.beforeMarkerAt
      && time.beforeMarkerAt <= time.targetTime
      && time.targetTime < time.afterMarkerAt
      && time.afterMarkerAt <= time.completedAt
      && time.lastReplayedTransactionAt <= time.targetTime)) {
    findings.push(finding("critical", "pitr_local_integration_boundary_invalid", "target-time recovery evidence has an invalid marker or replay boundary"));
  }
  const age = time.valid ? normalizeEvidenceAge(time.completedAt, nowMs, resolved) : undefined;
  const ageHours = age?.ageMs === undefined ? undefined : age.ageMs / HOUR_MS;
  if (age && !age.clockSkewCompliant) findings.push(finding("critical", "pitr_local_integration_clock_skew_detected", "local PITR integration completion time is too far in the future"));
  else if (ageHours !== undefined && ageHours > resolved.criticalAgeHours) findings.push(finding("critical", "pitr_local_integration_evidence_critical_stale", "local PITR integration evidence exceeded the critical age"));
  else if (ageHours !== undefined && ageHours > resolved.warningAgeHours) findings.push(finding("attention", "pitr_local_integration_evidence_stale", "local PITR integration evidence exceeded the warning age"));
  const durationSeconds = Number(evidence?.durationSeconds);
  const rtoCompliant = Number.isFinite(durationSeconds) && durationSeconds >= 0 && durationSeconds <= resolved.targetRtoMinutes * 60;
  if (!rtoCompliant) findings.push(finding("critical", "pitr_local_integration_rto_missed", "local PITR integration duration exceeded the target RTO"));
  const status = findings.some((item) => item.severity === "critical") ? "critical" : findings.length ? "attention" : "ok";
  return {
    status,
    summary: {
      localPitrIntegrationReady: status === "ok",
      establishesOffHostReadiness: false,
      establishesProductionReadiness: false,
      completedAt: evidence?.completedAt,
      ageHours,
      futureSkewMs: age?.futureSkewMs,
      clockSkewToleranceMs: resolved.clockSkewToleranceMs,
      clockSkewCompliant: age?.clockSkewCompliant ?? false,
      durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : undefined,
      targetRtoMinutes: resolved.targetRtoMinutes,
      rtoCompliant,
      backupLabel: evidence?.backupLabel,
      backupType: evidence?.backupType,
      chainFullBackupLabel: evidence?.chainFullBackupLabel,
      backupChainTypes: [...chainTypes].filter(Boolean).sort(),
      databaseSystemId: evidence?.databaseSystemId,
      targetTime: evidence?.targetTime,
      repositoryObjects: Number(evidence?.repository?.objectCount ?? 0),
      repositoryBytes: Number(evidence?.repository?.totalBytes ?? 0),
      reconciliationChecks: reconciliation.length,
      reconciliationMatched: reconciliation.filter((item) => item?.matched === true).length,
      cleanupVerified: evidence?.cleanupVerified === true,
      findings
    }
  };
}

async function readLatestEvidence(root, options) {
  const evidenceDir = resolve(root, options.evidenceDir);
  if (!insideRoot(root, evidenceDir)) throw new Error("evidenceDir must resolve below the repository root");
  let names;
  try {
    names = (await readdir(evidenceDir)).filter((name) => /^local-s3-integration-\d+\.json$/u.test(name)).sort().reverse();
  } catch (error) {
    if (error?.code === "ENOENT") return { evidenceDir };
    throw error;
  }
  if (names.length > options.maximumEvidenceFiles) names = names.slice(0, options.maximumEvidenceFiles);
  const evidencePath = names[0] ? join(evidenceDir, names[0]) : undefined;
  if (!evidencePath) return { evidenceDir };
  const metadata = await stat(evidencePath);
  if (metadata.size > options.maximumEvidenceBytes) throw new Error(`local PITR integration evidence exceeds ${options.maximumEvidenceBytes} bytes`);
  return { evidenceDir, evidencePath, evidence: JSON.parse((await readFile(evidencePath, "utf8")).replace(/^\uFEFF/u, "")) };
}

export async function checkPitrLocalIntegrationStatus(options = {}, dependencies = {}) {
  const resolved = { ...defaultPitrLocalIntegrationStatusOptions, ...options };
  if (resolved.criticalAgeHours <= resolved.warningAgeHours) resolved.criticalAgeHours = resolved.warningAgeHours + 24;
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  let loaded;
  try {
    loaded = await readLatestEvidence(root, resolved);
  } catch (error) {
    return {
      checkedAt: (dependencies.now?.() ?? new Date()).toISOString(),
      status: "critical",
      summary: {
        localPitrIntegrationReady: false,
        establishesOffHostReadiness: false,
        establishesProductionReadiness: false,
        findings: [finding("critical", "pitr_local_integration_evidence_unreadable", error instanceof Error ? error.message : String(error))]
      }
    };
  }
  if (!loaded.evidence) {
    return {
      checkedAt: (dependencies.now?.() ?? new Date()).toISOString(),
      status: "attention",
      summary: {
        localPitrIntegrationReady: false,
        establishesOffHostReadiness: false,
        establishesProductionReadiness: false,
        evidenceDir: loaded.evidenceDir,
        findings: [finding("attention", "pitr_local_integration_evidence_missing", "no successful local PITR integration evidence is available")]
      }
    };
  }
  const checkedAt = (dependencies.now?.() ?? new Date()).toISOString();
  const evaluated = evaluatePitrLocalIntegrationEvidence(loaded.evidence, { ...resolved, now: checkedAt });
  return {
    checkedAt,
    status: evaluated.status,
    summary: { ...evaluated.summary, evidencePath: loaded.evidencePath }
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const options = parsePitrLocalIntegrationStatusArgs(args);
  const report = await checkPitrLocalIntegrationStatus(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
