import { compactPostgresStorage } from "./compact_foundry_platform_db_storage.mjs";
import { reclaimPostgresEmptyStorage } from "./reclaim_foundry_platform_db_empty_storage.mjs";
import { rebuildPostgresIndexStorage } from "./reindex_foundry_platform_db_storage.mjs";

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function candidateCount(result) {
  if (result?.plan?.status !== "ready") return 0;
  return result.plan.eligibleLeafTables
    ?? result.plan.candidates?.length
    ?? 0;
}

export function summarizeDbMaintenancePhysicalStorage(run) {
  const children = [run.emptyStorage, run.nonEmptyStorage, run.indexStorage];
  const failedChildren = children.filter((child) => child?.status === "attention").length;
  const emptyCandidates = candidateCount(run.emptyStorage);
  const nonEmptyCandidates = candidateCount(run.nonEmptyStorage);
  const indexCandidates = candidateCount(run.indexStorage);
  const candidates = emptyCandidates + nonEmptyCandidates + indexCandidates;
  const apply = Boolean(run.execute && run.enabled);
  const reclaimedBytes = children.reduce(
    (sum, child) => sum + numeric(child?.summary?.reclaimedBytes),
    0
  );
  return {
    status: failedChildren > 0 || (!apply && candidates > 0) ? "attention" : "ok",
    enabled: Boolean(run.enabled),
    mode: apply ? "apply" : "dry-run",
    emptyCandidates,
    nonEmptyCandidates,
    indexCandidates,
    candidates,
    failedChildren,
    reclaimedBytes
  };
}

export async function runDbMaintenancePhysicalStorage(client, options = {}) {
  const enabled = Boolean(options.enabled);
  const execute = Boolean(options.execute);
  const apply = enabled && execute;
  const emptyStorage = await reclaimPostgresEmptyStorage(client, {
    execute: apply,
    lockTimeoutMs: options.lockTimeoutMs
  });
  const nonEmptyStorage = await compactPostgresStorage(client, {
    execute: apply,
    lockTimeoutMs: options.lockTimeoutMs,
    statementTimeoutMs: options.statementTimeoutMs
  });
  const indexStorage = await rebuildPostgresIndexStorage(client, {
    execute: apply,
    lockTimeoutMs: options.lockTimeoutMs,
    statementTimeoutMs: options.statementTimeoutMs
  });
  const result = {
    enabled,
    execute,
    emptyStorage,
    nonEmptyStorage,
    indexStorage
  };
  return {
    ...result,
    summary: summarizeDbMaintenancePhysicalStorage(result)
  };
}
