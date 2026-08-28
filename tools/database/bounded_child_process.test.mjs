import assert from "node:assert/strict";
import test from "node:test";

import { runBoundedChildCommand } from "./bounded_child_process.mjs";

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForProcessExit(pid, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!processIsAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !processIsAlive(pid);
}

test("bounded child guard terminates a running command and reports its failure", async () => {
  let guardCalls = 0;
  const result = await runBoundedChildCommand(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000)"],
    {
      timeoutMs: 5000,
      guardIntervalMs: 10,
      guardFn: async () => {
        guardCalls += 1;
        throw new Error("synthetic source drift");
      }
    }
  );

  assert.equal(result.exitCode, 1);
  assert.equal(result.guardFailed, true);
  assert.match(result.guardError, /synthetic source drift/);
  assert.ok(guardCalls >= 1);
  assert.equal(result.timedOut, false);
});

test("bounded child timeout terminates the complete descendant process tree", async () => {
  const parentProgram = [
    "const { spawn } = require('node:child_process');",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    "console.log(child.pid);",
    "setInterval(() => {}, 1000);"
  ].join("");
  const result = await runBoundedChildCommand(
    process.execPath,
    ["-e", parentProgram],
    { timeoutMs: 500, maxOutputBytes: 1024 }
  );
  const descendantPid = Number(result.stdout.trim().split(/\s+/)[0]);

  assert.equal(result.exitCode, 1);
  assert.equal(result.timedOut, true);
  assert.ok(Number.isInteger(descendantPid) && descendantPid > 0);
  try {
    assert.equal(await waitForProcessExit(descendantPid), true);
  } finally {
    if (processIsAlive(descendantPid)) {
      try { process.kill(descendantPid, "SIGKILL"); } catch { /* already gone */ }
    }
  }
});
