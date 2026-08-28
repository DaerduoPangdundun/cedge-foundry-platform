import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_BUILD_CACHE_BUDGET,
  buildDockerBuildCacheBudgetPlan,
  normalizeDockerBuilder,
  parseDockerBuildCacheBudgetArgs,
  summarizeDockerBuildCache
} from "./platform_docker_build_cache_budget_contract.mjs";

function builderRow(overrides = {}) {
  return {
    Current: true,
    Name: "desktop-linux",
    Driver: "docker",
    Dynamic: false,
    Nodes: [{
      Name: "desktop-linux",
      Endpoint: "desktop-linux",
      Status: "running",
      Version: "v0.29.0",
      IDs: ["worker-1"],
      Labels: { "org.mobyproject.buildkit.worker.containerd.uuid": "uuid-1" },
      GCPolicy: [{ all: true, reservedSpace: 20 * 1024 ** 3 }]
    }],
    ...overrides
  };
}

function cacheRecords() {
  return [
    { ID: "cache0001", Size: "50GiB", Reclaimable: true, Shared: false, Mutable: false, Type: "regular", UsageCount: 1 },
    { ID: "cache0002", Size: "25GiB", Reclaimable: true, Shared: true, Mutable: false, Type: "regular", UsageCount: 2 },
    { ID: "cache0003", Size: "5GiB", Reclaimable: true, Shared: false, Mutable: true, Type: "source.local", UsageCount: 3 }
  ];
}

test("BuildKit budget arguments are bounded and dry-run planning is the only mode", () => {
  const defaults = parseDockerBuildCacheBudgetArgs([]);
  assert.equal(defaults.maxUsedSpaceBytes, DEFAULT_BUILD_CACHE_BUDGET.maxUsedSpaceBytes);
  assert.equal(defaults.reservedSpaceBytes, DEFAULT_BUILD_CACHE_BUDGET.reservedSpaceBytes);
  const custom = parseDockerBuildCacheBudgetArgs([
    "--builder", "smoke-builder", "--max-used-space", "10GiB",
    "--reserved-space", "2GiB", "--min-free-space", "50GiB", "--no-write"
  ]);
  assert.equal(custom.maxUsedSpaceBytes, 10 * 1024 ** 3);
  assert.equal(custom.writeArtifacts, false);
  assert.throws(() => parseDockerBuildCacheBudgetArgs(["--max-used-space", "1GiB", "--reserved-space", "2GiB"]), /cannot exceed/);
  assert.throws(() => parseDockerBuildCacheBudgetArgs(["--apply"]), /unknown argument/);
});

test("BuildKit builder identity pins driver, worker, version, and GC policy", () => {
  const builder = normalizeDockerBuilder([builderRow()], undefined);
  assert.equal(builder.name, "desktop-linux");
  assert.equal(builder.nodes[0].workerUuid, "uuid-1");
  assert.match(builder.identitySha256, /^[a-f0-9]{64}$/u);
  assert.throws(() => normalizeDockerBuilder([builderRow({ Nodes: [{ Status: "stopped" }] })]), /not fully running/);
  assert.throws(() => normalizeDockerBuilder([builderRow()], "missing"), /was not found/);
});

test("BuildKit cache summary separates private reclaimable and shared records", () => {
  const cache = summarizeDockerBuildCache(cacheRecords());
  assert.equal(cache.recordCount, 3);
  assert.equal(cache.totalBytes, 80 * 1024 ** 3);
  assert.equal(cache.privateReclaimableBytes, 55 * 1024 ** 3);
  assert.equal(cache.sharedBytes, 25 * 1024 ** 3);
  assert.equal(cache.mutableRecords, 1);
  assert.match(cache.inventorySha256, /^[a-f0-9]{64}$/u);
});

test("BuildKit cache plan remains shared-impact and unauthorized", () => {
  const builder = normalizeDockerBuilder([builderRow()], undefined);
  const cache = summarizeDockerBuildCache(cacheRecords());
  const plan = buildDockerBuildCacheBudgetPlan({
    builder,
    cache,
    checkedAt: "2026-08-10T08:30:00.000Z",
    budget: { maxUsedSpaceBytes: 60 * 1024 ** 3, reservedSpaceBytes: 40 * 1024 ** 3, minFreeSpaceBytes: 300 * 1024 ** 3 }
  });
  assert.equal(plan.status, "manual_confirmation_required");
  assert.equal(plan.budget.requestedReductionBytes, 20 * 1024 ** 3);
  assert.equal(plan.impact.sharedBuilder, true);
  assert.equal(plan.impact.applyAuthorized, false);
  assert.match(plan.planSha256, /^[a-f0-9]{64}$/u);
});
