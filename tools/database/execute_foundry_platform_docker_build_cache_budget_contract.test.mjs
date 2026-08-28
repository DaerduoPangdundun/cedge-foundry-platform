import assert from "node:assert/strict";
import test from "node:test";

import {
  dockerBuildCachePruneArgs,
  parseDockerBuildCacheExecutionArgs,
  verifyDockerBuildCacheBudgetPlan,
  verifyDockerBuildCacheEvidence
} from "./execute_foundry_platform_docker_build_cache_budget_contract.mjs";
import {
  buildDockerBuildCacheBudgetPlan,
  normalizeDockerBuilder,
  summarizeDockerBuildCache
} from "./platform_docker_build_cache_budget_contract.mjs";

function evidence() {
  const builder = normalizeDockerBuilder([{
    Current: true,
    Name: "desktop-linux",
    Driver: "docker",
    Nodes: [{ Name: "desktop-linux", Endpoint: "desktop-linux", Status: "running", Version: "v1", IDs: ["worker"] }]
  }]);
  const cache = summarizeDockerBuildCache([
    { ID: "cache0001", Size: "80GiB", Reclaimable: true, Shared: false, Mutable: false, Type: "regular" }
  ]);
  return { builder, cache };
}

function plan() {
  return buildDockerBuildCacheBudgetPlan({
    ...evidence(),
    checkedAt: "2026-08-10T08:30:00.000Z",
    budget: { maxUsedSpaceBytes: 60 * 1024 ** 3, reservedSpaceBytes: 40 * 1024 ** 3, minFreeSpaceBytes: 300 * 1024 ** 3 }
  });
}

test("BuildKit cache apply parser requires exact hash and shared-builder acknowledgement", () => {
  assert.deepEqual(parseDockerBuildCacheExecutionArgs(["--plan", "plan.json"]), {
    apply: false,
    acknowledgeSharedBuilderRebuildCost: false,
    planPath: "plan.json"
  });
  assert.throws(() => parseDockerBuildCacheExecutionArgs(["--plan", "plan.json", "--apply"]), /expect-plan-sha256/);
  assert.throws(() => parseDockerBuildCacheExecutionArgs([
    "--plan", "plan.json", "--apply", "--expect-plan-sha256", "a".repeat(64)
  ]), /acknowledge-shared-builder/);
  assert.equal(parseDockerBuildCacheExecutionArgs([
    "--plan", "plan.json", "--apply", "--expect-plan-sha256", "a".repeat(64),
    "--acknowledge-shared-builder-rebuild-cost"
  ]).apply, true);
});

test("BuildKit cache execution validates integrity, freshness, and live inventory", () => {
  const sourcePlan = plan();
  const sourceEvidence = evidence();
  assert.equal(verifyDockerBuildCacheBudgetPlan(sourcePlan, {
    expectedPlanSha256: sourcePlan.planSha256,
    now: "2026-08-10T08:45:00.000Z"
  }), sourcePlan);
  assert.equal(verifyDockerBuildCacheEvidence(sourcePlan, sourceEvidence), sourceEvidence);
  assert.throws(() => verifyDockerBuildCacheBudgetPlan({ ...sourcePlan, status: "tampered" }, {
    now: "2026-08-10T08:45:00.000Z"
  }), /does not match its SHA-256/);
  assert.throws(() => verifyDockerBuildCacheBudgetPlan(sourcePlan, {
    now: "2026-08-10T10:00:01.000Z"
  }), /older than one hour/);
  assert.throws(() => verifyDockerBuildCacheEvidence(sourcePlan, {
    ...sourceEvidence,
    cache: { ...sourceEvidence.cache, inventorySha256: "b".repeat(64) }
  }), /inventory differs/);
});

test("BuildKit cache prune command uses LRU budgets without all or other Docker resource commands", () => {
  const args = dockerBuildCachePruneArgs(plan());
  assert.deepEqual(args.slice(0, 4), ["buildx", "prune", "--builder", "desktop-linux"]);
  assert.ok(args.includes("--max-used-space"));
  assert.ok(args.includes("--reserved-space"));
  assert.ok(args.includes("--min-free-space"));
  assert.ok(args.includes("--force"));
  assert.ok(!args.includes("--all"));
  assert.ok(!args.includes("image"));
  assert.ok(!args.includes("volume"));
});
