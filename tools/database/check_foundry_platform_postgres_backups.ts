import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { PlatformPostgresBackupInventoryResponse } from "../../packages/shared/src/index.js";
import { readPlatformPostgresBackupInventory } from "../../apps/api/src/platform/governed-tasks/platform_postgres_backup_inventory.js";

export function summarizePostgresBackupProtection(inventory: PlatformPostgresBackupInventoryResponse) {
  const reasons: string[] = [];
  if (inventory.summary.total === 0) reasons.push("postgres_backup_missing");
  if (!inventory.summary.clockSkewCompliant) reasons.push("postgres_backup_clock_skew_detected");
  if (!inventory.summary.rpoCompliant) reasons.push("postgres_backup_rpo_missed");
  if (inventory.summary.latestRestoreDurationSeconds === null) reasons.push("postgres_backup_restore_unverified");
  else if (inventory.summary.rtoCompliant !== true) reasons.push("postgres_backup_rto_missed");
  if (!inventory.summary.minimumVerifiedCopiesMet) reasons.push("postgres_backup_verified_copies_insufficient");
  if (!inventory.summary.encryptionCompliant) reasons.push("postgres_backup_encryption_noncompliant");
  if (!inventory.summary.continuityCompliant) reasons.push("postgres_backup_business_continuity_unverified");
  return {
    status: inventory.summary.protectionReady ? "ok" : "critical",
    reasons,
    ...inventory.summary
  };
}

function printHelp() {
  console.log([
    "Foundry PostgreSQL backup protection status",
    "",
    "Usage:",
    "  npm run docker:backup:status",
    "  npm run docker:backup:status:strict",
    "  npm run docker:backup:status -- --policy config/platform-postgres-backup-policy.json",
    "  npm run docker:backup:status -- --summary-only",
    "",
    "Behavior:",
    "  Reads the bounded backup inventory, manifests, and isolated restore-verification evidence.",
    "  Never creates, deletes, decrypts, or restores a backup.",
    "",
    "Exit codes:",
    "  0  Status completed; with --strict, backup protection is ready.",
    "  1  Status failed, or --strict found an RPO, RTO, verification, or encryption gap."
  ].join("\n"));
}

function stringArg(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const inventory = await readPlatformPostgresBackupInventory(root, stringArg(args, "--policy"));
  const summary = summarizePostgresBackupProtection(inventory);
  const report = {
    checkedAt: new Date().toISOString(),
    status: summary.status,
    summary,
    policy: inventory.policy,
    ...(args.includes("--summary-only") ? {} : { backups: inventory.backups })
  };
  console.log(JSON.stringify(report, null, 2));
  if (args.includes("--strict") && summary.status !== "ok") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
