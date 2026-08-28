import { spawn } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_OUTPUT_BYTES = 1024 * 1024;
const STEP_TIMEOUT_MS = 2 * 60 * 60 * 1000;

function printHelp() {
  console.log([
    "Foundry PostgreSQL protected schema rebuild",
    "",
    "Usage:",
    "  npm run db:schema:rebuild",
    "  npm run db:schema:rebuild:apply",
    "",
    "The default command prints the protected workflow without changing PostgreSQL.",
    "Apply requires --apply --acknowledge-data-reset, drains managed writers, and performs a connection-fenced encrypted backup plus isolated full-table restore verification before schema reset.",
    "Managed runtime and Martin are restored in a finally path whether the workflow succeeds or fails."
  ].join("\n"));
}

function parseArgs(args) {
  const known = new Set(["--apply", "--acknowledge-data-reset"]);
  const unknown = args.filter((arg) => !known.has(arg));
  if (unknown.length) throw new Error(`Unknown protected schema rebuild option: ${unknown.join(", ")}`);
  return {
    apply: args.includes("--apply"),
    acknowledgeDataReset: args.includes("--acknowledge-data-reset")
  };
}

function powerShellCommand() {
  return process.platform === "win32" ? "powershell.exe" : "pwsh";
}

function powerShellFileArgs(path, extra = []) {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path, ...extra];
}

export function schemaRebuildCommandPlan(root) {
  const powershell = powerShellCommand();
  return [
    {
      id: "stop-managed-runtime",
      command: powershell,
      args: powerShellFileArgs(resolve(root, "tools/deployment/manage_development_runtime.ps1"), ["-Action", "Stop"])
    },
    {
      id: "stop-martin",
      command: "docker",
      args: ["compose", "stop", "martin"]
    },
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
      id: "protected-schema-rebuild",
      command: process.execPath,
      args: [
        resolve(root, "tools/database/apply_foundry_platform_db_schema.mjs"),
        "--rebuild",
        "--acknowledge-data-reset",
        "--rebuild-protection-evidence",
        "<restore-evidence>"
      ]
    },
    {
      id: "start-martin",
      command: "docker",
      args: ["compose", "up", "-d", "martin"]
    },
    {
      id: "start-managed-runtime",
      command: powershell,
      args: powerShellFileArgs(resolve(root, "tools/deployment/manage_development_runtime.ps1"), ["-Action", "Start"])
    }
  ];
}

function appendBounded(current, chunk) {
  const next = current + chunk;
  if (Buffer.byteLength(next) <= MAX_OUTPUT_BYTES) return next;
  return Buffer.from(next).subarray(-MAX_OUTPUT_BYTES).toString("utf8");
}

export async function runBoundedCommand(step, { root, timeoutMs = STEP_TIMEOUT_MS } = {}) {
  return await new Promise((resolveResult, reject) => {
    const child = spawn(step.command, step.args, {
      cwd: root,
      windowsHide: true,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout = appendBounded(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = appendBounded(stderr, chunk); });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timeout);
      resolveResult({ ...step, exitCode, stdout, stderr, timedOut });
    });
  });
}

function requiredOutputPath(result, key, root, directory) {
  if (result.timedOut || result.exitCode !== 0) {
    throw new Error(`${result.id} failed${result.timedOut ? " after timeout" : ""}: ${(result.stderr || result.stdout).trim()}`);
  }
  const prefix = `${key}=`;
  const value = result.stdout.split(/\r?\n/u).find((line) => line.startsWith(prefix))?.slice(prefix.length).trim();
  if (!value) throw new Error(`${result.id} did not emit ${key}=... evidence.`);
  const path = resolve(isAbsolute(value) ? value : resolve(root, value));
  const parent = resolve(root, directory);
  const relation = relative(parent, path);
  if (relation.startsWith("..") || isAbsolute(relation)) throw new Error(`${result.id} emitted a path outside ${parent}.`);
  return path;
}

export async function runSchemaRebuildWorkflow({
  root,
  apply = false,
  acknowledgeDataReset = false,
  runCommand = runBoundedCommand
}) {
  const plan = schemaRebuildCommandPlan(root);
  if (!apply) return { status: "planned", changed: false, plan };
  if (!acknowledgeDataReset) throw new Error("Protected schema rebuild apply requires --acknowledge-data-reset.");
  let maintenanceStarted = false;
  let workflowError;
  let recoveryError;
  let completed;
  try {
    const stopRuntime = await runCommand(plan[0], { root });
    if (stopRuntime.timedOut || stopRuntime.exitCode !== 0) {
      throw new Error(`stop-managed-runtime failed: ${(stopRuntime.stderr || stopRuntime.stdout).trim()}`);
    }
    maintenanceStarted = true;
    const stopMartin = await runCommand(plan[1], { root });
    if (stopMartin.timedOut || stopMartin.exitCode !== 0) {
      throw new Error(`stop-martin failed: ${(stopMartin.stderr || stopMartin.stdout).trim()}`);
    }
    const backupResult = await runCommand(plan[2], { root });
    const backupPath = requiredOutputPath(backupResult, "backup", root, "backups/postgres");
    const verifyStep = {
      ...plan[3],
      args: plan[3].args.map((value) => value === "<backup>" ? backupPath : value)
    };
    const verificationResult = await runCommand(verifyStep, { root });
    const evidencePath = requiredOutputPath(verificationResult, "evidence", root, "backups/postgres");
    const rebuildStep = {
      ...plan[4],
      args: plan[4].args.map((value) => value === "<restore-evidence>" ? evidencePath : value)
    };
    const rebuildResult = await runCommand(rebuildStep, { root });
    if (rebuildResult.timedOut || rebuildResult.exitCode !== 0) {
      throw new Error(`protected-schema-rebuild failed; recovery backup remains at ${backupPath}: ${(rebuildResult.stderr || rebuildResult.stdout).trim()}`);
    }
    completed = { status: "completed", changed: true, backupPath, evidencePath };
  } catch (error) {
    workflowError = error;
  } finally {
    if (maintenanceStarted) {
      for (const step of [plan[5], plan[6]]) {
        try {
          const result = await runCommand(step, { root });
          if (result.timedOut || result.exitCode !== 0) {
            throw new Error(`${step.id} failed: ${(result.stderr || result.stdout).trim()}`);
          }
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
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
    printHelp();
    return;
  }
  const root = resolve(process.cwd());
  const options = parseArgs(rawArgs);
  const result = await runSchemaRebuildWorkflow({ root, ...options });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
