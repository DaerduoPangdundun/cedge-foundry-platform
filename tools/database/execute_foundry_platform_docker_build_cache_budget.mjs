import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  dockerBuildCachePruneArgs,
  parseDockerBuildCacheExecutionArgs,
  verifyDockerBuildCacheBudgetPlan,
  verifyDockerBuildCacheEvidence
} from "./execute_foundry_platform_docker_build_cache_budget_contract.mjs";
import { readDockerBuildCacheBudgetEvidence } from "./plan_foundry_platform_docker_build_cache_budget.mjs";
import { dockerBuildCacheSha256 } from "./platform_docker_build_cache_budget_contract.mjs";

function printHelp() {
  console.log([
    "Docker BuildKit shared-cache budget executor",
    "",
    "Usage:",
    "  npm run db:storage:build-cache:apply -- --plan PATH",
    "  npm run db:storage:build-cache:apply -- --plan PATH --expect-plan-sha256 SHA256 --apply",
    "    --acknowledge-shared-builder-rebuild-cost",
    "",
    "Safety:",
    "  Dry-run is the default. Apply requires an exact plan hash and explicit acknowledgement that",
    "  this is a shared builder without project attribution and future builds may become slower.",
    "  Builder identity and the full cache inventory must still match. Prune uses LRU space budgets",
    "  without --all and cannot remove images, containers, or volumes."
  ].join("\n"));
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function atomicWrite(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  await rename(temporary, path);
}

function receipt(body) {
  return { ...body, receiptSha256: dockerBuildCacheSha256(body) };
}

export async function runDockerBuildCacheBudgetExecution(options, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const planPath = resolve(root, options.planPath);
  if (!insideRoot(root, planPath)) throw new Error("plan path must resolve below the repository root");
  const now = dependencies.now?.() ?? new Date();
  const plan = verifyDockerBuildCacheBudgetPlan(JSON.parse(await readFile(planPath, "utf8")), {
    expectedPlanSha256: options.expectedPlanSha256,
    now
  });
  const readEvidence = dependencies.readEvidence ?? readDockerBuildCacheBudgetEvidence;
  const before = await readEvidence({ builder: plan.builder.name }, dependencies);
  verifyDockerBuildCacheEvidence(plan, before);
  const base = {
    kind: "foundry_docker_build_cache_budget_execution",
    checkedAt: new Date(now).toISOString(),
    mode: options.apply ? "apply" : "dry_run",
    planPath,
    planSha256: plan.planSha256,
    builderIdentitySha256: plan.builder.identitySha256,
    beforeInventorySha256: before.cache.inventorySha256,
    beforeTotalBytes: before.cache.totalBytes,
    beforePrivateReclaimableBytes: before.cache.privateReclaimableBytes,
    budget: plan.budget,
    destructiveActionTaken: false
  };
  if (!options.apply) return { ...base, status: "validated", applyAuthorized: false };
  if (plan.budget.requestedReductionBytes <= 0) return { ...base, status: "within_budget", destructiveActionTaken: false };

  const outputDir = resolve(root, options.outputDir ?? "artifacts/docker-build-cache-budget-executions");
  if (!insideRoot(root, outputDir)) throw new Error("outputDir must resolve below the repository root");
  const timestamp = new Date(now).toISOString().replace(/[:.]/gu, "-");
  const receiptPath = join(outputDir, `${timestamp}-${plan.planSha256.slice(0, 12)}-build-cache-execution.json`);
  await atomicWrite(receiptPath, receipt({ ...base, status: "started" }));
  const args = dockerBuildCachePruneArgs(plan);
  let result;
  try {
    result = await (dependencies.runCommand ?? runBoundedCommand)("docker", args, {
      timeoutMs: 10 * 60 * 1000,
      maxOutputBytes: 4 * 1024 * 1024
    });
    if (result.exitCode !== 0 || result.timedOut || result.overflow) {
      throw new Error(String(result.stderr || result.stdout || result.error || "unknown prune failure").trim());
    }
    const after = await readEvidence({ builder: plan.builder.name }, dependencies);
    if (after.builder.identitySha256 !== plan.builder.identitySha256) {
      throw new Error("Docker builder identity changed during cache prune");
    }
    const totalReductionBytes = Math.max(0, before.cache.totalBytes - after.cache.totalBytes);
    const completed = receipt({
      ...base,
      status: after.cache.totalBytes <= plan.budget.maxUsedSpaceBytes ? "completed" : "completed_with_residual",
      completedAt: new Date(dependencies.now?.() ?? new Date()).toISOString(),
      destructiveActionTaken: true,
      command: { args, usedAllFlag: false },
      afterInventorySha256: after.cache.inventorySha256,
      afterTotalBytes: after.cache.totalBytes,
      afterPrivateReclaimableBytes: after.cache.privateReclaimableBytes,
      totalReductionBytes,
      stdout: String(result.stdout ?? "").trim()
    });
    await atomicWrite(receiptPath, completed);
    return { ...completed, receiptPath };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failed = receipt({
      ...base,
      status: "failed",
      destructiveActionTaken: true,
      failedAt: new Date(dependencies.now?.() ?? new Date()).toISOString(),
      command: { args, usedAllFlag: false },
      error: message,
      stdout: String(result?.stdout ?? "").trim(),
      stderr: String(result?.stderr ?? "").trim()
    });
    await atomicWrite(receiptPath, failed);
    throw new Error(`Docker BuildKit cache budget execution failed: ${message}`, { cause: error });
  }
}

async function main() {
  const options = parseDockerBuildCacheExecutionArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  console.log(JSON.stringify(await runDockerBuildCacheBudgetExecution(options), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
