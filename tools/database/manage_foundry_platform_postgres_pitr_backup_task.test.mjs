import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, "manage_foundry_platform_postgres_pitr_backup_task.ps1");

test("PITR task manager schedules a bounded overlap-safe six-hour policy", async () => {
  const source = await readFile(scriptPath, "utf8");
  for (const token of [
    'ValidateSet("Install", "Status", "RunOnce", "Remove")',
    "IntervalHours = 6",
    "check_foundry_platform_postgres_pitr_config.mjs",
    "--strict",
    "run_foundry_platform_postgres_pitr_backup_scheduled.mjs",
    "--apply",
    "MultipleInstances IgnoreNew",
    "ExecutionTimeLimit",
    "RestartCount 3",
    "LogonType Interactive",
    "StartWhenAvailable"
  ]) assert.ok(source.includes(token), token);
});

test("PITR task status is read-only for an absent unique task", { skip: process.platform !== "win32" }, async () => {
  const taskName = `FoundryPlatform-Pitr-Test-${process.pid}-${Date.now()}`;
  const result = await new Promise((resolvePromise) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath,
      "-Action", "Status", "-TaskName", taskName], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (exitCode) => resolvePromise({ exitCode, stdout, stderr }));
  });
  assert.equal(result.exitCode, 0, result.stderr);
  const status = JSON.parse(result.stdout);
  assert.equal(status.installed, false);
  assert.equal(status.status, "absent");
});
