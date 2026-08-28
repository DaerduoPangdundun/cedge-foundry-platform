import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, "manage_foundry_platform_db_scale_snapshot_task.ps1");

test("scheduled task manager keeps install, status, run, and removal explicit", async () => {
  const source = await readFile(scriptPath, "utf8");
  for (const token of [
    'ValidateSet("Install", "Status", "RunOnce", "Remove")',
    "New-ScheduledTaskAction",
    "-WindowStyle Hidden",
    "$encodedRunnerCommand",
    "New-ScheduledTaskTrigger",
    "RepetitionInterval",
    "MultipleInstances IgnoreNew",
    "ExecutionTimeLimit",
    "RestartCount 3",
    "RestartInterval",
    "LogonType Interactive",
    "Start-ScheduledTask",
    "Unregister-ScheduledTask",
    "run_foundry_platform_db_scale_snapshot_scheduled.mjs"
  ]) assert.ok(source.includes(token), token);
});

test("scheduled task status is read-only and reports an absent unique task", { skip: process.platform !== "win32" }, async () => {
  const taskName = `FoundryPlatform-Snapshot-Test-${process.pid}-${Date.now()}`;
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
