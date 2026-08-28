import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";

export const protectionDiagnosticSpecs = [
  { id: "backup", label: "Encrypted backup and restore verification", file: "check_foundry_platform_postgres_backups.ts", tsx: true, args: ["--summary-only"] },
  { id: "scheduler", label: "Backup scheduler health", file: "check_foundry_platform_postgres_backup_scheduler.mjs" },
  { id: "replica", label: "Off-host backup replica", file: "check_foundry_platform_postgres_backup_replica.mjs" },
  { id: "pitr", label: "Point-in-time recovery readiness", file: "check_foundry_platform_postgres_pitr_readiness.mjs" },
  { id: "storage", label: "Database and host storage capacity", file: "check_foundry_platform_db_storage.mjs" }
];

function finding(severity, code, message, diagnostic) {
  return { severity, code, message, diagnostic };
}

function parseJsonOutput(output) {
  const value = String(output ?? "").replace(/^\uFEFF/u, "").trim();
  if (!value) throw new Error("diagnostic returned no JSON output");
  return JSON.parse(value);
}

function secretEnvironmentValues(environment) {
  return Object.entries(environment ?? {})
    .filter(([key, value]) => /(?:PASSWORD|PASS|SECRET|TOKEN|API_KEY|ACCESS_KEY|CIPHER|CREDENTIAL)/iu.test(key)
      && typeof value === "string" && value.length >= 4)
    .map(([, value]) => value)
    .sort((left, right) => right.length - left.length);
}

export function redactProtectionDiagnosticText(value, environment = process.env) {
  if (value === undefined || value === null || value === "") return undefined;
  let redacted = String(value)
    .replace(/((?:postgres(?:ql)?|https?|s3):\/\/[^:\s/@]+:)[^@\s/]+@/giu, "$1<redacted>@")
    .replace(/\b((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key(?:_id)?|secret[_-]?access[_-]?key|cipher[_-]?pass)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/giu, "$1<redacted>")
    .replace(/([?&](?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)=)[^&\s]*/giu, "$1<redacted>")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/giu, "$1<redacted>");
  for (const secret of secretEnvironmentValues(environment)) {
    redacted = redacted.split(secret).join("<redacted>");
  }
  return redacted.slice(-2000);
}

function diagnosticSummary(result, environment) {
  const parsed = result.parsed;
  const summary = parsed?.summary ?? {};
  const common = {
    status: parsed?.status ?? "unavailable",
    available: Boolean(parsed),
    exitCode: result.exitCode,
    error: redactProtectionDiagnosticText(result.error, environment),
    stderr: redactProtectionDiagnosticText(result.stderr, environment)
  };
  if (result.id === "backup") return {
    ...common,
    protectionReady: Boolean(summary.protectionReady),
    verifiedBackups: summary.verified ?? 0,
    encryptedBackups: summary.encrypted ?? 0,
    rpoCompliant: Boolean(summary.rpoCompliant),
    rtoCompliant: Boolean(summary.rtoCompliant),
    latestBackupAt: summary.latestBackupAt,
    latestRestoreVerifiedAt: summary.latestRestoreVerifiedAt
  };
  if (result.id === "scheduler") return {
    ...common,
    latestOutcome: summary.latestOutcome,
    latestCompletedAt: summary.latestCompletedAt,
    taskInstalled: Boolean(summary.taskInstalled),
    taskState: summary.taskState,
    taskLastResult: summary.taskLastResult,
    nextRunTime: summary.taskNextRunTime
  };
  if (result.id === "replica") return {
    ...common,
    configured: Boolean(summary.configured),
    offHostReady: Boolean(summary.offHostReady),
    remoteReceiptVerified: Boolean(summary.remoteReceiptVerified),
    completedAt: summary.completedAt
  };
  if (result.id === "pitr") return {
    ...common,
    pitrReady: Boolean(summary.pitrReady),
    archiveEnabled: Boolean(summary.archiveEnabled),
    archiveTargetConfigured: Boolean(summary.archiveTargetConfigured),
    baseBackupPresent: Boolean(summary.baseBackupPresent),
    baseBackupOffHostVerified: Boolean(summary.baseBackupOffHostVerified),
    schedulerSuccessPresent: Boolean(summary.schedulerSuccessPresent),
    recoveryDrillPresent: Boolean(summary.recoveryDrillPresent)
  };
  return {
    ...common,
    databaseStatus: summary.status,
    hostStorageStatus: summary.hostStorageStatus,
    dockerStorageStatus: summary.dockerStorageStatus,
    hostBackingDiskAvailableBytes: summary.hostBackingDiskAvailableBytes ?? 0,
    hostBackingDiskAvailableRatio: summary.hostBackingDiskAvailableRatio ?? 0,
    dockerExternalDanglingVolumeBytes: summary.dockerExternalDanglingVolumeBytes ?? 0,
    dockerFoundryActiveVolumeCount: summary.dockerFoundryActiveVolumeCount ?? 0
  };
}

export function summarizePostgresProtection(results, options = {}) {
  const environment = options.environment ?? process.env;
  const checks = Object.fromEntries(results.map((result) => [result.id, diagnosticSummary(result, environment)]));
  const findings = [];
  for (const result of results) {
    if (!result.parsed || result.exitCode !== 0) {
      findings.push(finding("critical", `${result.id}_diagnostic_unavailable`, `${result.label} could not establish current evidence`, result.id));
    }
  }
  const backupReady = checks.backup?.available && checks.backup.status === "ok" && checks.backup.protectionReady;
  if (checks.backup?.available && !backupReady) {
    findings.push(finding("critical", "local_backup_protection_not_ready", "verified encrypted backup and isolated restore evidence are not ready", "backup"));
  }
  const schedulerReady = checks.scheduler?.available && checks.scheduler.status === "ok";
  if (checks.scheduler?.available && !schedulerReady) {
    findings.push(finding(checks.scheduler.status === "critical" ? "critical" : "attention", "backup_scheduler_not_ready", "scheduled backup continuity is not ready", "scheduler"));
  }
  const storageReady = checks.storage?.available && checks.storage.status === "ok";
  const storageSafe = checks.storage?.available && checks.storage.status !== "critical";
  if (checks.storage?.available && !storageReady) {
    findings.push(finding(checks.storage.status === "critical" ? "critical" : "attention", "storage_capacity_not_ready", "database or host storage capacity requires attention", "storage"));
  }
  const offHostReady = checks.replica?.available && checks.replica.status === "ok" && checks.replica.offHostReady;
  if (checks.replica?.available && !offHostReady) {
    findings.push(finding(checks.replica.status === "critical" ? "critical" : "attention", "off_host_replica_not_ready", "current verified backup has no proven off-host replica", "replica"));
  }
  const pitrReady = checks.pitr?.available && checks.pitr.status === "ok" && checks.pitr.pitrReady;
  if (checks.pitr?.available && !pitrReady) {
    findings.push(finding(checks.pitr.status === "critical" ? "critical" : "attention", "point_in_time_recovery_not_ready", "WAL archive, physical backup schedule, and recovery drill are not fully proven", "pitr"));
  }
  const localRecoveryReady = Boolean(backupReady && schedulerReady && storageSafe);
  const protectionReady = Boolean(localRecoveryReady && storageReady && offHostReady && pitrReady);
  const status = findings.some((item) => item.severity === "critical") ? "critical"
    : findings.length ? "attention" : "ok";
  return {
    status,
    summary: {
      protectionReady,
      localRecoveryReady,
      capacityReady: Boolean(storageReady),
      offHostReplicaReady: Boolean(offHostReady),
      pointInTimeRecoveryReady: Boolean(pitrReady),
      findings
    },
    checks
  };
}

async function executeDiagnostic(root, spec, runCommand) {
  const script = join(root, "tools", "database", spec.file);
  const args = spec.tsx
    ? [join(root, "node_modules", "tsx", "dist", "cli.mjs"), script, ...(spec.args ?? [])]
    : [script, ...(spec.args ?? [])];
  const result = await runCommand(process.execPath, args, {
    cwd: root,
    timeoutMs: 30_000,
    maxOutputBytes: 4 * 1024 * 1024
  });
  if (result.exitCode !== 0 || result.overflow) {
    return {
      ...spec,
      ...result,
      error: result.overflow ? "diagnostic output exceeded the bounded capture" : "diagnostic process failed"
    };
  }
  try {
    return { ...spec, ...result, parsed: parseJsonOutput(result.stdout) };
  } catch (error) {
    return { ...spec, ...result, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function checkPostgresProtection(rootValue, dependencies = {}) {
  const root = resolve(rootValue ?? resolveRepoRoot(process.cwd()));
  const runCommand = dependencies.runCommand ?? runBoundedCommand;
  const results = await Promise.all(protectionDiagnosticSpecs.map((spec) => executeDiagnostic(root, spec, runCommand)));
  return {
    checkedAt: new Date().toISOString(),
    ...summarizePostgresProtection(results, { environment: dependencies.environment ?? process.env })
  };
}

function printHelp() {
  console.log([
    "Foundry PostgreSQL data-protection readiness gate",
    "",
    "Usage:",
    "  npm run db:protection:status",
    "  npm run db:protection:status:strict",
    "  npm run db:protection:status:help",
    "  npm run db:protection:status:test",
    "",
    "Behavior:",
    "  Runs bounded read-only backup, scheduler, off-host replica, PITR, and host-capacity diagnostics.",
    "  Reports localRecoveryReady separately from full protectionReady.",
    "  Never creates backups, restarts PostgreSQL, activates PITR, or removes Docker resources.",
    "",
    "Exit codes:",
    "  0  Diagnostic completed; with --strict, full data protection is ready.",
    "  1  Diagnostic failed, or --strict was requested and full protection is not ready."
  ].join("\n"));
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await checkPostgresProtection();
  console.log(JSON.stringify(report, null, 2));
  if (args.includes("--strict") && !report.summary.protectionReady) process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
