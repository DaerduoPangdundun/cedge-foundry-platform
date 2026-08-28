import {
  DOCKER_BUILD_CACHE_BUDGET_PLAN_SCHEMA,
  dockerBuildCacheSha256
} from "./platform_docker_build_cache_budget_contract.mjs";

export const MAX_BUILD_CACHE_PLAN_AGE_MS = 60 * 60 * 1000;
const SHA256 = /^[a-f0-9]{64}$/u;

function requiredValue(args, index, name) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

export function parseDockerBuildCacheExecutionArgs(args) {
  const options = { apply: false, acknowledgeSharedBuilderRebuildCost: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--plan") {
      options.planPath = requiredValue(args, index, arg);
      index += 1;
    } else if (arg === "--expect-plan-sha256") {
      options.expectedPlanSha256 = requiredValue(args, index, arg).toLowerCase();
      index += 1;
    } else if (arg === "--output-dir") {
      options.outputDir = requiredValue(args, index, arg);
      index += 1;
    } else if (arg === "--apply") {
      options.apply = true;
    } else if (arg === "--acknowledge-shared-builder-rebuild-cost") {
      options.acknowledgeSharedBuilderRebuildCost = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.help) return options;
  if (!options.planPath) throw new Error("--plan is required");
  if (options.expectedPlanSha256 && !SHA256.test(options.expectedPlanSha256)) {
    throw new Error("--expect-plan-sha256 must be a SHA-256 digest");
  }
  if (options.apply && !options.expectedPlanSha256) throw new Error("--apply requires --expect-plan-sha256");
  if (options.apply && !options.acknowledgeSharedBuilderRebuildCost) {
    throw new Error("--apply requires --acknowledge-shared-builder-rebuild-cost");
  }
  if (!options.apply && options.acknowledgeSharedBuilderRebuildCost) {
    throw new Error("--acknowledge-shared-builder-rebuild-cost is only valid with --apply");
  }
  return options;
}

export function verifyDockerBuildCacheBudgetPlan(plan, options = {}) {
  if (plan?.schema !== DOCKER_BUILD_CACHE_BUDGET_PLAN_SCHEMA) throw new Error("BuildKit cache plan schema is unsupported");
  if (!SHA256.test(plan?.planSha256 ?? "")) throw new Error("BuildKit cache plan SHA-256 is invalid");
  const { planSha256, ...body } = plan;
  if (dockerBuildCacheSha256(body) !== planSha256) throw new Error("BuildKit cache plan content does not match its SHA-256");
  if (options.expectedPlanSha256 && options.expectedPlanSha256 !== planSha256) {
    throw new Error("BuildKit cache plan SHA-256 does not match --expect-plan-sha256");
  }
  if (plan.impact?.sharedBuilder !== true || plan.impact?.projectAttributionAvailable !== false
    || plan.impact?.applyAuthorized !== false || plan.impact?.removesImagesOrVolumes !== false) {
    throw new Error("BuildKit cache plan impact contract is incomplete");
  }
  const generatedAt = Date.parse(plan.generatedAt ?? "");
  const nowValue = options.now ?? new Date();
  const nowMs = nowValue instanceof Date ? nowValue.getTime() : Date.parse(nowValue);
  if (!Number.isFinite(generatedAt) || !Number.isFinite(nowMs) || generatedAt > nowMs + 5 * 60 * 1000) {
    throw new Error("BuildKit cache plan timestamp is invalid");
  }
  if (nowMs - generatedAt > MAX_BUILD_CACHE_PLAN_AGE_MS) throw new Error("BuildKit cache plan is older than one hour");
  return plan;
}

export function verifyDockerBuildCacheEvidence(plan, evidence) {
  if (evidence?.builder?.identitySha256 !== plan.builder?.identitySha256) {
    throw new Error("live Docker builder identity differs from the plan");
  }
  if (evidence?.cache?.inventorySha256 !== plan.cache?.inventorySha256) {
    throw new Error("live BuildKit cache inventory differs from the plan");
  }
  if (evidence.cache.totalBytes !== plan.cache.totalBytes
    || evidence.cache.privateReclaimableBytes !== plan.cache.privateReclaimableBytes) {
    throw new Error("live BuildKit cache byte evidence differs from the plan");
  }
  return evidence;
}

export function dockerBuildCachePruneArgs(plan) {
  const budget = plan?.budget ?? {};
  for (const key of ["maxUsedSpaceBytes", "reservedSpaceBytes", "minFreeSpaceBytes"]) {
    if (!Number.isSafeInteger(budget[key]) || budget[key] < 0) throw new Error(`BuildKit cache budget ${key} is invalid`);
  }
  if (budget.maxUsedSpaceBytes <= 0 || budget.reservedSpaceBytes > budget.maxUsedSpaceBytes) {
    throw new Error("BuildKit cache budget ordering is invalid");
  }
  return [
    "buildx", "prune",
    "--builder", plan.builder.name,
    "--max-used-space", String(budget.maxUsedSpaceBytes),
    "--reserved-space", String(budget.reservedSpaceBytes),
    "--min-free-space", String(budget.minFreeSpaceBytes),
    "--force"
  ];
}
