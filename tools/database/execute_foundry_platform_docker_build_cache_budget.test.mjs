import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { runDockerBuildCacheBudgetExecution } from "./execute_foundry_platform_docker_build_cache_budget.mjs";
import {
  buildDockerBuildCacheBudgetPlan,
  normalizeDockerBuilder,
  summarizeDockerBuildCache
} from "./platform_docker_build_cache_budget_contract.mjs";

function builder() {
  return normalizeDockerBuilder([{
    Current: true,
    Name: "smoke-builder",
    Driver: "docker-container",
    Nodes: [{ Name: "smoke-builder0", Endpoint: "unix://smoke", Status: "running", Version: "v1", IDs: ["worker"] }]
  }]);
}

function cache(size) {
  return summarizeDockerBuildCache(size > 0 ? [{
    ID: "cache0001",
    Size: `${size}B`,
    Reclaimable: true,
    Shared: false,
    Mutable: false,
    Type: "regular"
  }] : []);
}

async function fixture(root) {
  const before = { builder: builder(), cache: cache(4096) };
  const plan = buildDockerBuildCacheBudgetPlan({
    ...before,
    checkedAt: "2026-08-10T08:30:00.000Z",
    budget: { maxUsedSpaceBytes: 1024, reservedSpaceBytes: 512, minFreeSpaceBytes: 2048 }
  });
  await writeFile(join(root, "plan.json"), JSON.stringify(plan), "utf8");
  return { before, plan };
}

test("BuildKit budget execution dry-run validates without pruning", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-build-cache-dry-"));
  try {
    const { before } = await fixture(root);
    let commands = 0;
    const result = await runDockerBuildCacheBudgetExecution({ planPath: "plan.json", apply: false }, {
      root,
      now: () => new Date("2026-08-10T08:45:00.000Z"),
      readEvidence: async () => before,
      runCommand: async () => { commands += 1; }
    });
    assert.equal(result.status, "validated");
    assert.equal(result.destructiveActionTaken, false);
    assert.equal(commands, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("BuildKit budget execution applies only the pinned builder budget and writes a receipt", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-build-cache-apply-"));
  try {
    const { before, plan } = await fixture(root);
    const evidence = [before, { builder: before.builder, cache: cache(512) }];
    const commands = [];
    const result = await runDockerBuildCacheBudgetExecution({
      planPath: "plan.json",
      apply: true,
      acknowledgeSharedBuilderRebuildCost: true,
      expectedPlanSha256: plan.planSha256,
      outputDir: "artifacts/executions"
    }, {
      root,
      now: () => new Date("2026-08-10T08:45:00.000Z"),
      readEvidence: async () => evidence.shift(),
      runCommand: async (command, args, options) => {
        commands.push({ command, args, options });
        return { exitCode: 0, stdout: "reclaimed", stderr: "", timedOut: false, overflow: false };
      }
    });
    assert.equal(result.status, "completed");
    assert.equal(result.totalReductionBytes, 3584);
    assert.equal(commands.length, 1);
    assert.equal(commands[0].command, "docker");
    assert.ok(!commands[0].args.includes("--all"));
    const stored = JSON.parse(await readFile(result.receiptPath, "utf8"));
    assert.equal(stored.receiptSha256, result.receiptSha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("BuildKit budget execution records a failed receipt when post-prune verification fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-build-cache-verify-failure-"));
  try {
    const { before, plan } = await fixture(root);
    const evidence = [before, { builder: { ...before.builder, identitySha256: "f".repeat(64) }, cache: cache(512) }];
    await assert.rejects(
      runDockerBuildCacheBudgetExecution({
        planPath: "plan.json",
        apply: true,
        acknowledgeSharedBuilderRebuildCost: true,
        expectedPlanSha256: plan.planSha256,
        outputDir: "artifacts/executions"
      }, {
        root,
        now: () => new Date("2026-08-10T08:45:00.000Z"),
        readEvidence: async () => evidence.shift(),
        runCommand: async () => ({ exitCode: 0, stdout: "reclaimed", stderr: "", timedOut: false, overflow: false })
      }),
      /builder identity changed/u
    );
    const [receiptName] = await readdir(join(root, "artifacts/executions"));
    const stored = JSON.parse(await readFile(join(root, "artifacts/executions", receiptName), "utf8"));
    assert.equal(stored.status, "failed");
    assert.equal(stored.destructiveActionTaken, true);
    assert.match(stored.error, /builder identity changed/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
