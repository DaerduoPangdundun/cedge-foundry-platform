import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  executeClaimedTask,
  parseGovernedTaskWorkerArgs,
  runGovernedExternalTaskWorker,
  validateGovernedTaskRegistry
} from "./run_governed_external_task_worker.mjs";

describe("governed external task worker", () => {
  it("parses bounded worker options", () => {
    assert.deepEqual(parseGovernedTaskWorkerArgs([
      "--api-base-url", "http://127.0.0.1:9999",
      "--worker-id", "worker-one",
      "--poll-interval-ms", "5000",
      "--watch"
    ]), {
      apiBaseUrl: "http://127.0.0.1:9999",
      registryPath: "config/governed-external-tasks.json",
      workerId: "worker-one",
      watch: true,
      pollIntervalMs: 5000,
      reconnectBackoffMs: 5000,
      help: false
    });
  });

  it("validates a declarative allowlist and rejects paths outside the repository", () => {
    const tasks = validateGovernedTaskRegistry({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{
        id: "task.one",
        maxConcurrentRuns: 2,
        workingDirectory: ".",
        command: "node",
        args: ["--version"]
      }]
    }, process.cwd());
    assert.equal(tasks[0]?.id, "task.one");
    assert.equal(tasks[0]?.maxConcurrentRuns, 2);
    assert.throws(() => validateGovernedTaskRegistry({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{
        id: "task.escape",
        workingDirectory: "../outside",
        command: "node",
        args: []
      }]
    }, process.cwd()), /must stay inside/);
    assert.throws(() => validateGovernedTaskRegistry({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{
        id: "task.invalid-capacity",
        maxConcurrentRuns: 33,
        workingDirectory: ".",
        command: "node",
        args: []
      }]
    }, process.cwd()), /between 1 and 32/);
  });

  it("returns empty without executing commands when no approved work is queued", async () => {
    let commandCalls = 0;
    const result = await runGovernedExternalTaskWorker(workerOptions(), {
      repoRoot: process.cwd(),
      api: {
        post: async (path) => {
          if (path === "/api/runtime/governed-tasks/workers/heartbeat") return { ok: true };
          assert.equal(path, "/api/runtime/governed-tasks/claim");
          return { claimed: false, run: null };
        }
      },
      executeCommand: async () => {
        commandCalls += 1;
        return commandResult();
      }
    });
    assert.deepEqual(result, { processed: 0, status: "empty" });
    assert.equal(commandCalls, 0);
  });

  it("keeps heartbeating but does not claim work while the control plane is draining it", async () => {
    let claimCalls = 0;
    const result = await runGovernedExternalTaskWorker(workerOptions(), {
      repoRoot: process.cwd(),
      api: {
        post: async (path) => {
          if (path === "/api/runtime/governed-tasks/workers/heartbeat") {
            return { ok: true, worker: { desiredState: "draining" } };
          }
          claimCalls += 1;
          return { claimed: false, run: null };
        }
      }
    });
    assert.deepEqual(result, { processed: 0, status: "draining" });
    assert.equal(claimCalls, 0);
  });

  it("keeps watch mode alive across a temporary control-plane outage", async () => {
    let heartbeatCalls = 0;
    const reported = [];
    const delays = [];
    await assert.rejects(
      () => runGovernedExternalTaskWorker({
        ...workerOptions(),
        watch: true,
        reconnectBackoffMs: 5000
      }, {
        repoRoot: process.cwd(),
        api: {
          post: async (path) => {
            if (path === "/api/runtime/governed-tasks/workers/heartbeat") {
              heartbeatCalls += 1;
              if (heartbeatCalls === 1) throw new Error("control plane unavailable");
              return { ok: true, worker: { desiredState: "active" } };
            }
            return { claimed: true, run: { runId: "unexpected", taskId: "unknown-task", leaseToken: "lease" } };
          }
        },
        onError: (error) => reported.push(error instanceof Error ? error.message : String(error)),
        delay: async (ms) => {
          delays.push(ms);
          if (delays.length === 2) throw new Error("test stop");
        }
      }),
      /test stop/
    );
    assert.equal(heartbeatCalls, 2);
    assert.deepEqual(reported, ["control plane unavailable", "claimed task is not present in worker registry: unknown-task"]);
    assert.deepEqual(delays, [5000, 5000]);
  });

  it("runs preflight and allowlisted command outside the API then reports terminal evidence", async () => {
    const calls = [];
    const commands = [];
    const result = await runGovernedExternalTaskWorker(workerOptions(), {
      repoRoot: process.cwd(),
      api: {
        post: async (path, body) => {
          calls.push({ path, body });
          if (path === "/api/runtime/governed-tasks/workers/heartbeat") return { ok: true };
          if (path === "/api/runtime/governed-tasks/claim") {
            return {
              claimed: true,
              run: {
                runId: "task-run-one",
                taskId: "platform.db-scale-evidence.multi-hour",
                leaseToken: "lease-one",
                idempotencyKey: "intent-one",
                approvalId: "approval-one",
                requestDigest: `sha256:${"a".repeat(64)}`,
                parameters: { strict: true }
              }
            };
          }
          return { ok: true };
        }
      },
      executeCommand: async (spec, options) => {
        const input = JSON.parse(await readFile(spec.env.FOUNDRY_GOVERNED_TASK_INPUT_FILE, "utf8"));
        assert.deepEqual(input, {
          schemaVersion: "platform.governed-external-task-input/v1",
          runId: "task-run-one",
          taskId: "platform.db-scale-evidence.multi-hour",
          idempotencyKey: "intent-one",
          approvalId: "approval-one",
          requestDigest: `sha256:${"a".repeat(64)}`,
          parameters: { strict: true }
        });
        commands.push(spec);
        options.onStopHandle?.(() => undefined);
        return commandResult();
      }
    });

    assert.deepEqual(result, { processed: 1, status: "processed" });
    assert.equal(commands.length, 2);
    const workerHeartbeat = calls.find((call) => call.path.endsWith("/workers/heartbeat"));
    assert.equal(workerHeartbeat?.body.workerId, "worker-test");
    assert.deepEqual(workerHeartbeat?.body.supportedTaskIds, [
      "platform.postgres.backup",
      "platform.postgres.restore-verification",
      "platform.map-postgres.backup",
      "platform.map-postgres.restore-verification",
      "platform.postgres.backup-retention",
      "platform.db-scale-evidence.multi-hour"
    ]);
    assert.match(commands[0].args.join(" "), /check_docker_runtime\.ps1/);
    assert.deepEqual(commands[1].args, ["run", "db:scale:evidence:multi-hour", "--", "--yes", "--strict"]);
    const completion = calls.find((call) => call.path.endsWith("/complete"));
    assert.equal(completion?.body.status, "succeeded");
    assert.deepEqual(completion?.body.artifactRefs, [
      "artifacts/db-scale-evidence/latest.json",
      "artifacts/db-scale-evidence/index.jsonl"
    ]);
  });

  it("cooperatively stops a leased command after a persisted cancellation request", async () => {
    const calls = [];
    let stopped = false;
    const api = {
      post: async (path, body) => {
        calls.push({ path, body });
        if (path.endsWith("/heartbeat") && !path.endsWith("/workers/heartbeat")) {
          return {
            ok: true,
            run: {
              runId: "task-run-cancel",
              status: "running",
              cancellationRequestedAt: new Date().toISOString(),
              cancellationReason: "operator requested stop"
            }
          };
        }
        return { ok: true };
      }
    };
    const executeCommand = async (_spec, options) => new Promise((resolve) => {
      options.onStopHandle?.(() => {
        stopped = true;
        resolve({ exitCode: 1, signal: "SIGTERM", timedOut: false, stdout: "", stderr: "stopped" });
      });
    });
    await executeClaimedTask(
      api,
      "worker-test",
      { runId: "task-run-cancel", taskId: "task-one", leaseToken: "lease-one" },
      {
        id: "task-one",
        command: "node",
        args: ["--version"],
        workingDirectory: process.cwd(),
        timeoutMs: 10_000,
        heartbeatMs: 5,
        leaseMs: 30_000,
        artifactRefs: []
      },
      async () => ({ ok: true, worker: { desiredState: "active" } }),
      executeCommand
    );
    assert.equal(stopped, true);
    const completion = calls.find((call) => call.path.endsWith("/complete"));
    assert.equal(completion?.body.status, "cancelled");
    assert.equal(completion?.body.error, "operator requested stop");
  });
});

function workerOptions() {
  return {
    apiBaseUrl: "http://127.0.0.1:8790",
    registryPath: "config/governed-external-tasks.json",
    workerId: "worker-test",
    watch: false,
    pollIntervalMs: 1000,
    reconnectBackoffMs: 5000,
    help: false
  };
}

function commandResult() {
  return { exitCode: 0, signal: null, timedOut: false, stdout: "ok", stderr: "" };
}
