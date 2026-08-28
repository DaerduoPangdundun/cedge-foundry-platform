import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { runDockerBuildCacheBudgetPlan } from "./plan_foundry_platform_docker_build_cache_budget.mjs";

test("BuildKit budget planner uses bounded read-only commands and writes a hash-pinned artifact", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-build-cache-plan-"));
  const calls = [];
  try {
    const result = await runDockerBuildCacheBudgetPlan({
      maxUsedSpaceBytes: 1024,
      reservedSpaceBytes: 512,
      minFreeSpaceBytes: 4096,
      outputDir: "artifacts/plans",
      writeArtifacts: true
    }, {
      root,
      now: () => new Date("2026-08-10T08:30:00.000Z"),
      runCommand: async (_command, args, options) => {
        calls.push({ args, options });
        if (args[1] === "ls") return {
          exitCode: 0,
          stdout: `${JSON.stringify({ Current: true, Name: "desktop-linux", Driver: "docker", Nodes: [{ Name: "desktop-linux", Endpoint: "desktop-linux", Status: "running", Version: "v1", IDs: ["worker"] }] })}\n`
        };
        return {
          exitCode: 0,
          stdout: `${JSON.stringify({ ID: "cache0001", Size: "2KiB", Reclaimable: true, Shared: false, Mutable: false, Type: "regular" })}\n`
        };
      }
    });
    assert.equal(result.status, "manual_confirmation_required");
    assert.equal(result.impact.applyAuthorized, false);
    assert.equal(calls.length, 2);
    assert.ok(calls.every((call) => !call.args.includes("prune")));
    assert.ok(calls.every((call) => call.options.timeoutMs === 30_000));
    const artifact = JSON.parse(await readFile(result.artifacts.reportPath, "utf8"));
    assert.equal(artifact.planSha256, result.planSha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
