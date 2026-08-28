import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, "manage_foundry_platform_postgres_backup_task.ps1");
const taskRunnerPath = join(here, "run_foundry_platform_postgres_backup_task.ps1");

test("backup task manager schedules a bounded overlap-safe cycle", async () => {
  const source = await readFile(scriptPath, "utf8");
  for (const token of [
    'ValidateSet("Install", "Status", "RunOnce", "Remove")',
    "IntervalHours = 12",
    "New-ScheduledTaskAction",
    "RepetitionInterval",
    "MultipleInstances IgnoreNew",
    "ExecutionTimeLimit",
    "RestartCount 3",
    "RestartInterval",
    "LogonType Interactive",
    "StartWhenAvailable",
    "DontStopOnIdleEnd",
    "Scheduled backup task failed with result",
    "run_foundry_platform_postgres_backup_cycle_scheduled.mjs",
    "run_foundry_platform_postgres_backup_task.ps1",
    "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass"
  ]) assert.ok(source.includes(token), token);
});

test("backup task host preserves the cycle runner exit code", async () => {
  const source = await readFile(taskRunnerPath, "utf8");
  for (const token of [
    "Set-Location -LiteralPath $repoRoot",
    "& $nodePath $runnerPath",
    "$runnerExitCode = $LASTEXITCODE",
    "exit $runnerExitCode"
  ]) assert.ok(source.includes(token), token);
});

test("backup task status is read-only for an absent unique task", { skip: process.platform !== "win32" }, async () => {
  const taskName = `FoundryPlatform-Backup-Test-${process.pid}-${Date.now()}`;
  const result = await new Promise((resolve) => {
    const child = spawn("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", scriptPath,
      "-Action", "Status",
      "-TaskName", taskName
    ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (exitCode) => resolve({ exitCode, stdout, stderr }));
  });
  assert.equal(result.exitCode, 0, result.stderr);
  const status = JSON.parse(result.stdout);
  assert.equal(status.installed, false);
  assert.equal(status.status, "absent");
});
