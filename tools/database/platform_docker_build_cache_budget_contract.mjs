import { createHash } from "node:crypto";

import { parseDockerByteSize } from "./check_foundry_platform_db_storage_docker.mjs";

export const DOCKER_BUILD_CACHE_BUDGET_PLAN_SCHEMA = "foundry-platform-docker-build-cache-budget-plan/v1";
export const DEFAULT_BUILD_CACHE_BUDGET = {
  maxUsedSpaceBytes: 60 * 1024 ** 3,
  reservedSpaceBytes: 40 * 1024 ** 3,
  minFreeSpaceBytes: 300 * 1024 ** 3
};

const BUILDER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/u;
const SHA256 = /^[a-f0-9]{64}$/u;

export function dockerBuildCacheSha256(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function requiredValue(args, index, name) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

function budgetValue(value, name) {
  const bytes = parseDockerByteSize(value);
  if (!Number.isFinite(bytes) || bytes < 0 || (bytes === 0 && !/^0(?:b)?$/iu.test(String(value)))) {
    throw new Error(`${name} must be a Docker byte size`);
  }
  return bytes;
}

export function parseDockerBuildCacheBudgetArgs(args) {
  const options = { ...DEFAULT_BUILD_CACHE_BUDGET, outputDir: "artifacts/docker-build-cache-budget-plans", writeArtifacts: true };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--builder") {
      options.builder = requiredValue(args, index, arg);
      index += 1;
    } else if (arg === "--max-used-space") {
      options.maxUsedSpaceBytes = budgetValue(requiredValue(args, index, arg), arg);
      index += 1;
    } else if (arg === "--reserved-space") {
      options.reservedSpaceBytes = budgetValue(requiredValue(args, index, arg), arg);
      index += 1;
    } else if (arg === "--min-free-space") {
      options.minFreeSpaceBytes = budgetValue(requiredValue(args, index, arg), arg);
      index += 1;
    } else if (arg === "--output-dir") {
      options.outputDir = requiredValue(args, index, arg);
      index += 1;
    } else if (arg === "--no-write") {
      options.writeArtifacts = false;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.help) return options;
  if (options.builder && !BUILDER_NAME.test(options.builder)) throw new Error("--builder contains unsupported characters");
  if (options.maxUsedSpaceBytes <= 0) throw new Error("--max-used-space must be positive");
  if (options.reservedSpaceBytes > options.maxUsedSpaceBytes) {
    throw new Error("--reserved-space cannot exceed --max-used-space");
  }
  return options;
}

function normalizeNode(node) {
  return {
    name: node?.Name,
    endpoint: node?.Endpoint,
    status: node?.Status,
    version: node?.Version,
    ids: [...(node?.IDs ?? [])].sort(),
    workerUuid: node?.Labels?.["org.mobyproject.buildkit.worker.containerd.uuid"],
    gcPolicy: (node?.GCPolicy ?? []).map((policy) => ({
      all: Boolean(policy.all),
      filter: policy.filter ?? null,
      keepDuration: Number(policy.keepDuration ?? 0),
      maxUsedSpace: Number(policy.maxUsedSpace ?? 0),
      minFreeSpace: Number(policy.minFreeSpace ?? 0),
      reservedSpace: Number(policy.reservedSpace ?? 0)
    }))
  };
}

export function normalizeDockerBuilder(builders, requestedBuilder) {
  const rows = Array.isArray(builders) ? builders : [];
  const builder = requestedBuilder
    ? rows.find((row) => row?.Name === requestedBuilder)
    : rows.find((row) => row?.Current === true);
  if (!builder) throw new Error(requestedBuilder ? `Docker builder '${requestedBuilder}' was not found` : "current Docker builder was not found");
  const nodes = (builder.Nodes ?? []).map(normalizeNode).sort((left, right) => String(left.name).localeCompare(String(right.name)));
  if (!nodes.length || nodes.some((node) => node.status !== "running")) throw new Error(`Docker builder '${builder.Name}' is not fully running`);
  const identity = {
    name: builder.Name,
    driver: builder.Driver,
    dynamic: Boolean(builder.Dynamic),
    nodes
  };
  return { ...identity, identitySha256: dockerBuildCacheSha256(identity) };
}

function normalizeRecord(record) {
  const descriptionSha256 = dockerBuildCacheSha256(String(record?.Description ?? ""));
  return {
    id: String(record?.ID ?? ""),
    bytes: parseDockerByteSize(record?.Size),
    createdAt: record?.CreatedAt,
    lastUsedAt: record?.LastUsedAt,
    mutable: Boolean(record?.Mutable),
    reclaimable: Boolean(record?.Reclaimable),
    shared: Boolean(record?.Shared),
    type: record?.Type,
    usageCount: Number(record?.UsageCount ?? 0),
    parents: [...(record?.Parents ?? [])].sort(),
    descriptionSha256
  };
}

export function summarizeDockerBuildCache(records) {
  const normalized = records.map(normalizeRecord).sort((left, right) => left.id.localeCompare(right.id));
  if (normalized.some((record) => !/^[a-z0-9]{8,}$/u.test(record.id) || record.bytes < 0)) {
    throw new Error("Docker build cache records contain invalid identity or size evidence");
  }
  const sum = (rows) => rows.reduce((total, row) => total + row.bytes, 0);
  const privateReclaimable = normalized.filter((record) => record.reclaimable && !record.shared);
  const shared = normalized.filter((record) => record.shared);
  return {
    recordCount: normalized.length,
    totalBytes: sum(normalized),
    privateReclaimableRecords: privateReclaimable.length,
    privateReclaimableBytes: sum(privateReclaimable),
    sharedRecords: shared.length,
    sharedBytes: sum(shared),
    mutableRecords: normalized.filter((record) => record.mutable).length,
    inventorySha256: dockerBuildCacheSha256(normalized),
    records: normalized
  };
}

export function buildDockerBuildCacheBudgetPlan({ builder, cache, checkedAt, budget }) {
  if (!SHA256.test(builder?.identitySha256 ?? "") || !SHA256.test(cache?.inventorySha256 ?? "")) {
    throw new Error("builder identity or cache inventory SHA-256 is invalid");
  }
  const requestedReductionBytes = Math.max(0, cache.totalBytes - budget.maxUsedSpaceBytes);
  const planBody = {
    schema: DOCKER_BUILD_CACHE_BUDGET_PLAN_SCHEMA,
    generatedAt: new Date(checkedAt).toISOString(),
    status: requestedReductionBytes > 0 ? "manual_confirmation_required" : "within_budget",
    builder,
    cache: {
      recordCount: cache.recordCount,
      totalBytes: cache.totalBytes,
      privateReclaimableRecords: cache.privateReclaimableRecords,
      privateReclaimableBytes: cache.privateReclaimableBytes,
      sharedRecords: cache.sharedRecords,
      sharedBytes: cache.sharedBytes,
      mutableRecords: cache.mutableRecords,
      inventorySha256: cache.inventorySha256
    },
    budget: {
      maxUsedSpaceBytes: budget.maxUsedSpaceBytes,
      reservedSpaceBytes: budget.reservedSpaceBytes,
      minFreeSpaceBytes: budget.minFreeSpaceBytes,
      requestedReductionBytes,
      maximumEvidenceBasedReclaimableBytes: cache.privateReclaimableBytes
    },
    impact: {
      sharedBuilder: true,
      projectAttributionAvailable: false,
      mayIncreaseFutureBuildLatency: true,
      removesImagesOrVolumes: false,
      applyAuthorized: false
    }
  };
  return { ...planBody, planSha256: dockerBuildCacheSha256(planBody) };
}
