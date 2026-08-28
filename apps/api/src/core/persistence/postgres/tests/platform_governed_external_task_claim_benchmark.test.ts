import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createGovernedTaskClaimWorkerPlans,
  governedTaskClaimBenchmarkViolations,
  parseGovernedTaskClaimBenchmarkOptions,
  summarizeGovernedTaskClaimLatencies,
  type GovernedTaskClaimBenchmarkResult
} from "../platform_governed_external_task_claim_benchmark.js";

describe("governed external task claim benchmark helpers", () => {
  it("parses bounded workload and regression gate options", () => {
    const options = parseGovernedTaskClaimBenchmarkOptions([
      "--dry-run",
      "--queue-depth", "2000",
      "--task-count", "4",
      "--concurrency", "8",
      "--claims", "32",
      "--mode", "partitioned",
      "--max-p95-ms", "75",
      "--min-throughput", "40"
    ]);
    assert.deepEqual(options, {
      claimCount: 32,
      concurrency: 8,
      dryRun: true,
      keepRows: false,
      maxP95Ms: 75,
      minThroughput: 40,
      modes: ["partitioned-capabilities"],
      namespacePrefix: "governed-task-claim-benchmark",
      queueDepth: 2000,
      taskCount: 4,
      yes: false
    });
  });

  it("rejects unsafe or impossible workloads", () => {
    assert.throws(
      () => parseGovernedTaskClaimBenchmarkOptions(["--queue-depth", "10", "--claims", "11"]),
      /must not exceed/
    );
    assert.throws(
      () => parseGovernedTaskClaimBenchmarkOptions(["--concurrency", "0"]),
      /positive integer/
    );
    assert.throws(
      () => parseGovernedTaskClaimBenchmarkOptions(["--mode", "unknown"]),
      /shared, partitioned, or both/
    );
  });

  it("distributes claims across worker lanes and exposes lock affinity", () => {
    const workload = { claimCount: 17, concurrency: 4, taskCount: 2 };
    const shared = createGovernedTaskClaimWorkerPlans(workload, "shared-capabilities");
    const partitioned = createGovernedTaskClaimWorkerPlans(workload, "partitioned-capabilities");
    assert.equal(shared.flatMap((plan) => plan.claimOrdinals).length, 17);
    assert.equal(shared.every((plan) => plan.supportedTaskIds.length === 2), true);
    assert.deepEqual(partitioned.map((plan) => plan.supportedTaskIds), [
      ["benchmark-task-1"],
      ["benchmark-task-2"],
      ["benchmark-task-1"],
      ["benchmark-task-2"]
    ]);
  });

  it("summarizes latency percentiles and rejects correctness or performance drift", () => {
    assert.deepEqual(summarizeGovernedTaskClaimLatencies([1, 2, 3, 4, 10]), {
      max: 10,
      mean: 4,
      p50: 3,
      p95: 10
    });
    const result: GovernedTaskClaimBenchmarkResult = {
      claimedCount: 7,
      cleanupResidualRows: 3,
      dedicatedRows: 100,
      duplicateClaims: 1,
      genericRows: 2,
      latencyMs: { max: 120, mean: 50, p50: 40, p95: 100 },
      mode: "shared-capabilities",
      namespace: "benchmark",
      nullClaims: 1,
      queuedRows: 93,
      runningRows: 7,
      throughputClaimsPerSecond: 20,
      wallClockMs: 350
    };
    assert.deepEqual(governedTaskClaimBenchmarkViolations([result], {
      claimCount: 8,
      maxP95Ms: 75,
      minThroughput: 30
    }), [
      "shared-capabilities: expected 8 claims, received 7",
      "shared-capabilities: 1 claim calls returned no run",
      "shared-capabilities: 1 duplicate run claims",
      "shared-capabilities: 2 governed-task rows leaked outside dedicated task storage",
      "shared-capabilities: cleanup left 3 residual rows",
      "shared-capabilities: p95 100ms exceeds 75ms",
      "shared-capabilities: throughput 20/s is below 30/s"
    ]);
  });
});
