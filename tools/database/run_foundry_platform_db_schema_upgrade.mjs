import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runBoundedCommand } from "./run_foundry_platform_db_schema_rebuild.mjs";

const STEP_TIMEOUT_MS = 2 * 60 * 60 * 1000;

function printHelp() {
  console.log([
    "Foundry PostgreSQL protected schema upgrade",
    "",
    "Usage:",
    "  npm run db:schema:upgrade",
    "  npm run db:schema:upgrade:apply",
    "",
    "The default command prints the complete non-mutating workflow.",
    "Apply requires an explicit maintenance window, drains managed writers, creates a fresh protection-grade",
    "encrypted backup, proves an isolated full-table restore, applies all pending modules atomically under",
    "an all-table write fence, verifies readiness, and restores managed services in a finally path."
  ].join("\n"));
}

function parseArgs(args) {
  const known = new Set(["--apply", "--acknowledge-maintenance-window"]);
  const unknown = args.filter((arg) => !known.has(arg));
  if (unknown.length) throw new Error(`Unknown protected schema upgrade option: ${unknown.join(", ")}`);
  return {
    apply: args.includes("--apply"),
    acknowledgeMaintenanceWindow: args.includes("--acknowledge-maintenance-window")
  };
}

function powerShellCommand() {
  return process.platform === "win32" ? "powershell.exe" : "pwsh";
}

function powerShellFileArgs(path, extra = []) {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path, ...extra];
}

export function schemaUpgradeCommandPlan(root) {
  const powershell = powerShellCommand();
  return [
    {
      id: "stop-managed-runtime",
      command: powershell,
      args: powerShellFileArgs(resolve(root, "tools/deployment/manage_development_runtime.ps1"), ["-Action", "Stop"])
    },
    { id: "stop-martin", command: "docker", args: ["compose", "stop", "martin"] },
    {
      id: "encrypted-backup",
      command: powershell,
      args: powerShellFileArgs(resolve(root, "tools/database/backup_compose_postgres.ps1"), [
        "-Target", "Platform", "-ProtectionGrade"
      ])
    },
    {
      id: "isolated-full-table-restore-verification",
      command: powershell,
      args: powerShellFileArgs(resolve(root, "tools/database/verify_restore_compose_postgres.ps1"), [
        "-Target", "Platform", "-BackupPath", "<backup>", "-FullReconciliation"
      ])
    },
    {
      id: "protected-schema-upgrade",
      command: process.execPath,
      args: [
        resolve(root, "tools/database/apply_foundry_platform_db_schema.mjs"),
        "--acknowledge-maintenance-window",
        "--migration-protection-evidence",
        "<restore-evidence>"
      ]
    },
    {
      id: "post-upgrade-readiness",
      command: process.execPath,
      args: [resolve(root, "tools/database/check_foundry_platform_db_readiness.mjs")]
    },
    { id: "start-martin", command: "docker", args: ["compose", "up", "-d", "martin"] },
    {
      id: "start-managed-runtime",
      command: powershell,
      args: powerShellFileArgs(resolve(root, "tools/deployment/manage_development_runtime.ps1"), ["-Action", "Start"])
    }
  ];
}

function requireSuccess(result) {
  if (result.timedOut || result.exitCode !== 0) {
    throw new Error(`${result.id} failed${result.timedOut ? " after timeout" : ""}: ${(result.stderr || result.stdout).trim()}`);
  }
  return result;
}

function requiredOutputPath(result, key, root, directory) {
  requireSuccess(result);
  const prefix = `${key}=`;
  const value = result.stdout.split(/\r?\n/u).find((line) => line.startsWith(prefix))?.slice(prefix.length).trim();
  if (!value) throw new Error(`${result.id} did not emit ${key}=... evidence.`);
  const path = resolve(isAbsolute(value) ? value : resolve(root, value));
  const parent = resolve(root, directory);
  const relation = relative(parent, path);
  if (relation.startsWith("..") || isAbsolute(relation)) throw new Error(`${result.id} emitted a path outside ${parent}.`);
  return path;
}

export async function runSchemaUpgradeWorkflow({
  root,
  apply = false,
  acknowledgeMaintenanceWindow = false,
  runCommand = runBoundedCommand
}) {
  const plan = schemaUpgradeCommandPlan(root);
  if (!apply) return { status: "planned", changed: false, plan };
  if (!acknowledgeMaintenanceWindow) {
    throw new Error("Protected schema upgrade apply requires --acknowledge-maintenance-window.");
  }
  let maintenanceStarted = false;
  let workflowError;
  let recoveryError;
  let completed;
  try {
    requireSuccess(await runCommand(plan[0], { root, timeoutMs: STEP_TIMEOUT_MS }));
    maintenanceStarted = true;
    requireSuccess(await runCommand(plan[1], { root, timeoutMs: STEP_TIMEOUT_MS }));
    const backupResult = await runCommand(plan[2], { root, timeoutMs: STEP_TIMEOUT_MS });
    const backupPath = requiredOutputPath(backupResult, "backup", root, "backups/postgres");
    const verificationResult = await runCommand({
      ...plan[3],
      args: plan[3].args.map((value) => value === "<backup>" ? backupPath : value)
    }, { root, timeoutMs: STEP_TIMEOUT_MS });
    const evidencePath = requiredOutputPath(verificationResult, "evidence", root, "backups/postgres");
    requireSuccess(await runCommand({
      ...plan[4],
      args: plan[4].args.map((value) => value === "<restore-evidence>" ? evidencePath : value)
    }, { root, timeoutMs: STEP_TIMEOUT_MS }));
    requireSuccess(await runCommand(plan[5], { root, timeoutMs: STEP_TIMEOUT_MS }));
    completed = { status: "completed", changed: true, backupPath, evidencePath, readinessVerified: true };
  } catch (error) {
    workflowError = error;
  } finally {
    if (maintenanceStarted) {
      for (const step of [plan[6], plan[7]]) {
        try {
          requireSuccess(await runCommand(step, { root, timeoutMs: STEP_TIMEOUT_MS }));
        } catch (error) {
          recoveryError = recoveryError
            ? new Error(`${recoveryError.message}; ${error instanceof Error ? error.message : String(error)}`)
            : error;
        }
      }
    }
  }
  if (workflowError && recoveryError) {
    throw new Error(`${workflowError instanceof Error ? workflowError.message : String(workflowError)}; service recovery also failed: ${recoveryError instanceof Error ? recoveryError.message : String(recoveryError)}`);
  }
  if (workflowError) throw workflowError;
  if (recoveryError) throw recoveryError;
  return completed;
}

async function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) return printHelp();
  const root = resolve(process.cwd());
  console.log(JSON.stringify(await runSchemaUpgradeWorkflow({ root, ...parseArgs(rawArgs) }), null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
