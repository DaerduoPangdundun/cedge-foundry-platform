import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import {
  buildRetentionArchivePlan,
  defaultRetentionArchiveOptions
} from "./archive_foundry_platform_db_retention.mjs";
import {
  defaultRetentionProbeTimeoutMs,
  readPostgresRetentionStatus,
  retentionWatchFamilies
} from "./check_foundry_platform_db_retention.mjs";
import {
  toolResultRetentionReviewLimit,
  toolResultRetentionReviewSql
} from "./foundry_platform_db_retention_tool_results.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  buildRetentionEnforcementPlan,
  defaultRetentionEnforcementOptions,
  guardedRetentionFamilyIds
} from "./enforce_foundry_platform_db_retention.mjs";

const { Pool } = pg;

export const defaultRetentionPolicyOptions = {
  archiveGraceDays: 7,
  archiveLimitRows: defaultRetentionArchiveOptions.limitRows,
  enforcementBatchSize: defaultRetentionEnforcementOptions.batchSize,
  enforcementMaxBatches: defaultRetentionEnforcementOptions.maxBatches
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL retention lifecycle policy check",
    "",
    "Usage:",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs --strict",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs --exact",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs --family execution-attempts,agent-terminal-jobs",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs --review-tool-results --organization-id <id> --space-id <id> --namespace <name>",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs --include-core-ledgers",
    "  node tools/database/check_foundry_platform_db_retention_policy.mjs --help",
    "  node --test tools/database/check_foundry_platform_db_retention_policy.test.mjs",
    "",
    "Behavior:",
    "  Runs a read-only lifecycle policy review over the existing retention status, archive plan, and enforcement plan.",
    "  Validates archive-before-delete posture for every high-growth retention family.",
    "  Keeps core event and transaction ledgers behind manual review even when --include-core-ledgers is used for archive review.",
    "  Does not export rows, delete rows, drop partitions, or alter schema.",
    "  With --exact, stale row counts are exact; otherwise stale-row evidence uses bounded existence probes.",
    "  --archive-grace-days sets the recommended review window reported for operators. Enforcement uses the archived retention cutoff.",
    `  --review-tool-results reports aggregate output shapes and evidence for up to ${toolResultRetentionReviewLimit} old results in one scope.`,
    "",
    "Exit codes:",
    "  0  Policy review completed. With --strict, every family is current.",
    "  1  With --strict, one or more families require archive, manual review, partition work, or schema repair.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
  ].join("\n"));
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function positiveIntegerArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

function stringListArgs(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    const raw = args[index + 1] ?? "";
    for (const value of raw.split(",")) {
      const trimmed = value.trim();
      if (trimmed) values.push(trimmed);
    }
  }
  return values;
}

function requiredReviewScopeArg(args, name) {
  const index = args.indexOf(name);
  const value = args[index + 1];
  if (index < 0 || !value?.trim() || value.startsWith("--") || args.lastIndexOf(name) !== index) {
    throw new Error(`--review-tool-results requires one value for ${name}.`);
  }
  return value;
}

export function parseRetentionPolicyArgs(args) {
  let familyIds = stringListArgs(args, "--family");
  let toolResultReviewScope;
  if (args.includes("--review-tool-results")) {
    toolResultReviewScope = [
      requiredReviewScopeArg(args, "--organization-id"),
      requiredReviewScopeArg(args, "--space-id"),
      requiredReviewScopeArg(args, "--namespace")
    ];
    if (familyIds.length && !familyIds.includes("tool-results")) {
      throw new Error("--review-tool-results requires tool-results when --family is supplied.");
    }
    if (!familyIds.length) familyIds = ["tool-results"];
  }
  return {
    strict: args.includes("--strict"),
    exact: args.includes("--exact"),
    includeCoreLedgers: args.includes("--include-core-ledgers"),
    familyIds,
    ...(toolResultReviewScope ? { toolResultReviewScope } : {}),
    archiveGraceDays: positiveIntegerArg(args, "--archive-grace-days", defaultRetentionPolicyOptions.archiveGraceDays, 365),
    archiveLimitRows: positiveIntegerArg(args, "--archive-limit", defaultRetentionPolicyOptions.archiveLimitRows),
    enforcementBatchSize: positiveIntegerArg(args, "--batch-size", defaultRetentionPolicyOptions.enforcementBatchSize, 100_000),
    enforcementMaxBatches: positiveIntegerArg(args, "--max-batches", defaultRetentionPolicyOptions.enforcementMaxBatches, 10_000)
  };
}

function selectedFamilySet(familyIds = []) {
  return new Set(familyIds.filter(Boolean));
}

function staleRowsForPolicy(family) {
  if (family.staleRows !== undefined) {
    return Math.max(0, Math.floor(numberValue(family.staleRows)));
  }
  return family.staleExists ? 1 : 0;
}

function commandFor(script, args = []) {
  return ["npm", "run", script, ...(args.length ? ["--", ...args] : [])].join(" ");
}

function familyById(collection = []) {
  return new Map(collection.map((family) => [family.id, family]));
}

function addPolicyFinding(findings, severity, code, message) {
  findings.push({ severity, code, message });
}

export function buildRetentionFamilyPolicy(definition, family, archiveFamily, enforcementFamily, options = {}) {
  const coreLedger = guardedRetentionFamilyIds.includes(definition.id);
  const retentionDays = family.retentionDays ?? definition.retentionDays;
  const archiveGraceDays = options.archiveGraceDays ?? defaultRetentionPolicyOptions.archiveGraceDays;
  const staleRows = staleRowsForPolicy(family);
  const staleRowsExact = family.staleRows !== undefined;
  const completeArchiveExpected = staleRowsExact && Boolean(archiveFamily && !archiveFamily.truncated);
  const archiveCommandArgs = [
    "--yes",
    "--family",
    definition.id,
    "--limit",
    String(options.archiveLimitRows ?? defaultRetentionPolicyOptions.archiveLimitRows)
  ];
  if (coreLedger) {
    archiveCommandArgs.push("--include-core-ledgers");
  }

  const findings = [];
  if (!family.present) {
    addPolicyFinding(findings, "critical", "policy_missing_table", "retention family table is missing");
  }
  if (family.status === "critical" && family.present) {
    addPolicyFinding(findings, "critical", "policy_retention_critical", "retention status reported critical pressure");
  } else if (family.status === "attention" && family.present) {
    addPolicyFinding(findings, "attention", "policy_retention_attention", "retention status reported pressure or stale data");
  }
  if (staleRows > 0 && coreLedger) {
    addPolicyFinding(findings, "attention", "policy_core_ledger_manual_review", "core append ledgers require manual archive and replay review before pruning");
  } else if (staleRows > 0 && archiveFamily?.truncated) {
    addPolicyFinding(findings, "attention", "policy_archive_truncated", "the current archive limit cannot cover the stale rows");
  } else if (staleRows > 0 && archiveFamily) {
    addPolicyFinding(findings, "attention", "policy_archive_ready", "stale rows should be archived before deletion is considered");
  } else if (staleRows > 0) {
    addPolicyFinding(findings, "attention", "policy_stale_rows_blocked", "stale rows exist but this family is not currently eligible for archive under the selected filters");
  }
  if (family.partitionRecommended) {
    addPolicyFinding(findings, "attention", "policy_partition_review", "row estimate reached the partition-review threshold");
  }

  const severity = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";

  return {
    id: definition.id,
    table: definition.table,
    area: definition.area,
    purpose: definition.purpose,
    coreLedger,
    present: Boolean(family.present),
    status: severity,
    reasons: findings.map((finding) => finding.code),
    retentionDays,
    archiveAfterDays: retentionDays,
    deleteEligibleAfterDays: retentionDays,
    recommendedDeleteAfterDays: retentionDays + archiveGraceDays,
    archiveGraceDays,
    staleRows,
    staleRowsExact,
    rowEstimate: family.rowEstimate ?? 0,
    cutoffAt: family.cutoffAt,
    oldestAt: family.oldestAt,
    newestAt: family.newestAt,
    partitionRecommended: Boolean(family.partitionRecommended),
    archiveBeforeDelete: true,
    archiveRequiredBeforeDelete: true,
    archiveEligibleNow: Boolean(archiveFamily),
    completeArchiveExpected,
    automaticDeleteAllowed: !coreLedger,
    deleteRequiresArchiveManifest: true,
    deleteMode: coreLedger ? "manual_core_ledger_review" : "archive_manifest_required",
    archiveCommand: commandFor("db:retention:archive", archiveCommandArgs),
    enforcementCommand: coreLedger
      ? undefined
      : commandFor("db:retention:enforce", [
        "--family",
        definition.id,
        "--batch-size",
        String(options.enforcementBatchSize ?? defaultRetentionPolicyOptions.enforcementBatchSize),
        "--max-batches",
        String(options.enforcementMaxBatches ?? defaultRetentionPolicyOptions.enforcementMaxBatches)
      ]),
    enforcementEligibleAfterArchive: completeArchiveExpected && Boolean(enforcementFamily) && !coreLedger,
    recommendedAction: definition.recommendedAction,
    partitionStrategy: definition.partitionStrategy,
    findings
  };
}

export function summarizeRetentionPolicy(policies, archivePlan, enforcementPlan) {
  const attentionFamilies = policies.filter((family) => family.status === "attention");
  const criticalFamilies = policies.filter((family) => family.status === "critical");
  const staleFamilies = policies.filter((family) => family.staleRows > 0);
  const archiveReadyFamilies = policies.filter((family) => family.archiveEligibleNow);
  const manualReviewFamilies = policies.filter((family) => family.reasons.includes("policy_core_ledger_manual_review"));
  return {
    status: criticalFamilies.length ? "critical" : attentionFamilies.length ? "attention" : "ok",
    watchedFamilies: policies.length,
    coreLedgerFamilies: policies.filter((family) => family.coreLedger).length,
    archiveBeforeDeleteFamilies: policies.filter((family) => family.archiveBeforeDelete).length,
    automaticDeleteAllowedFamilies: policies.filter((family) => family.automaticDeleteAllowed).length,
    staleFamilies: staleFamilies.length,
    archiveReadyFamilies: archiveReadyFamilies.length,
    manualReviewFamilies: manualReviewFamilies.length,
    partitionReviewFamilies: policies.filter((family) => family.partitionRecommended).length,
    missingFamilies: policies.filter((family) => !family.present).length,
    attentionFamilies: attentionFamilies.length,
    criticalFamilies: criticalFamilies.length,
    staleRows: policies.reduce((sum, family) => sum + family.staleRows, 0),
    archiveEstimatedRows: archivePlan.estimatedArchiveRows,
    archiveMaxRowsThisRun: archivePlan.estimatedMaxRowsThisRun,
    archiveSkippedRows: archivePlan.estimatedSkippedRows,
    archiveTruncatedFamilies: archivePlan.truncatedFamilies,
    enforcementEligibleRows: policies.filter((family) => family.enforcementEligibleAfterArchive)
      .reduce((sum, family) => sum + family.staleRows, 0),
    enforcementSkippedRows: enforcementPlan.estimatedSkippedRows,
    findings: policies.flatMap((family) => family.findings.map((finding) => ({
      familyId: family.id,
      ...finding
    })))
  };
}

export function buildRetentionPolicy(retentionStatus, options = {}) {
  const selectedFamilies = selectedFamilySet(options.familyIds);
  const hasFamilyFilter = selectedFamilies.size > 0;
  const filteredDefinitions = retentionWatchFamilies.filter((definition) => (
    !hasFamilyFilter || selectedFamilies.has(definition.id)
  ));
  const filteredStatus = {
    ...retentionStatus,
    families: (retentionStatus.families ?? []).filter((family) => (
      !hasFamilyFilter || selectedFamilies.has(family.id)
    ))
  };
  const archivePlan = buildRetentionArchivePlan(filteredStatus, {
    includeCoreLedgers: options.includeCoreLedgers,
    familyIds: options.familyIds,
    limitRows: options.archiveLimitRows,
    outputDir: defaultRetentionArchiveOptions.outputDir
  });
  const enforcementPlan = buildRetentionEnforcementPlan(filteredStatus, {
    includeCoreLedgers: false,
    familyIds: options.familyIds,
    batchSize: options.enforcementBatchSize,
    maxBatches: options.enforcementMaxBatches
  });
  const statusById = familyById(filteredStatus.families);
  const archiveById = familyById(archivePlan.status === "blocked" ? [] : archivePlan.eligibleFamilies);
  const enforcementById = familyById(enforcementPlan.eligibleFamilies);
  const policies = filteredDefinitions.map((definition) => {
    const family = statusById.get(definition.id) ?? {
      id: definition.id,
      table: definition.table,
      area: definition.area,
      present: false,
      status: "critical",
      reasons: ["missing_table"],
      staleExists: false,
      rowEstimate: 0
    };
    return buildRetentionFamilyPolicy(
      definition,
      family,
      archiveById.get(definition.id),
      enforcementById.get(definition.id),
      options
    );
  });
  const summary = summarizeRetentionPolicy(policies, archivePlan, enforcementPlan);
  return {
    status: summary.status,
    summary,
    options: {
      exact: Boolean(options.exact),
      includeCoreLedgers: Boolean(options.includeCoreLedgers),
      familyIds: options.familyIds ?? [],
      archiveGraceDays: options.archiveGraceDays ?? defaultRetentionPolicyOptions.archiveGraceDays,
      archiveLimitRows: options.archiveLimitRows ?? defaultRetentionPolicyOptions.archiveLimitRows,
      enforcementBatchSize: options.enforcementBatchSize ?? defaultRetentionPolicyOptions.enforcementBatchSize,
      enforcementMaxBatches: options.enforcementMaxBatches ?? defaultRetentionPolicyOptions.enforcementMaxBatches
    },
    archivePlan,
    enforcementPlan,
    families: policies
  };
}

export async function readPostgresRetentionPolicy(client, options = {}) {
  const retentionStatus = await readPostgresRetentionStatus(client, {
    exact: Boolean(options.exact),
    familyIds: options.familyIds,
    now: options.now
  });
  const policy = buildRetentionPolicy(retentionStatus, options);
  if (!options.toolResultReviewScope) return policy;
  const toolResults = retentionStatus.families.find((family) => family.id === "tool-results");
  const review = { cutoffAt: toolResults?.cutoffAt, limit: toolResultRetentionReviewLimit };
  if (!toolResults?.present || toolResults.missingRequiredTable || toolResults.missingRequiredMigration) {
    policy.toolResultReview = {
      ...review,
      status: "blocked",
      reason: toolResults?.missingRequiredMigration ?? toolResults?.missingRequiredTable ?? "missing_tool_results"
    };
    return policy;
  }
  // A maintenance role must see every reference in the selected scope.
  await client.query("select set_config('statement_timeout', $1, true), set_config('row_security', 'off', true)",
    [`${defaultRetentionProbeTimeoutMs}ms`]);
  const { rows } = await client.query(toolResultRetentionReviewSql, [
    ...options.toolResultReviewScope, toolResults.cutoffAt, toolResultRetentionReviewLimit
  ]);
  const groups = rows.map(({ category, evidence, rows: count, payload_bytes }) => ({
    category, evidence, rows: count, storedPayloadBytes: Number(payload_bytes)
  }));
  policy.toolResultReview = {
    ...review,
    status: "sampled",
    hasMore: rows[0]?.has_more ?? false,
    sampledRows: groups.reduce((total, group) => total + group.rows, 0),
    groups
  };
  return policy;
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseRetentionPolicyArgs(args);

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query(options.toolResultReviewScope ? "begin isolation level repeatable read, read only" : "begin transaction read only");
    transactionStarted = true;
    const policy = await readPostgresRetentionPolicy(client, options);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: "current_schema()",
      strict: options.strict,
      ...policy
    }, null, 2));
    if (options.strict && policy.status !== "ok") {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
      }
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
