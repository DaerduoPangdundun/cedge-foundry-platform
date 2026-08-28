import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import {
  dataConnectionRetentionApprovalModuleId,
  dataConnectionRetentionPolicyAuthorityShape,
  dataConnectionRetentionPolicyDigest,
  dataConnectionRetentionPolicySchema
} from "./data_connection_retention_policy.mjs";
import {
  defaultDataConnectionMirrorChurnThresholds,
  readPostgresStorageStatus
} from "../database/check_foundry_platform_db_storage.mjs";
import { resolveRepoRoot } from "../database/check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "../database/foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const dataConnectionRetentionRequestBundleSchema =
  "foundry_data_connection_retention_request_bundle_v1";

/**
 * Foundry retention policies are independently managed per Space. The
 * official UI allows at most 50 custom policies in one Space, so the request
 * builder refuses to silently produce a bundle that would exceed that limit.
 */
export const defaultDataConnectionRetentionRequestOptions = {
  candidateLimit: 50,
  maxCustomPoliciesPerSpace: 50
};

function printHelp() {
  console.log([
    "Prepare Data Connection retention policy requests",
    "",
    "Usage:",
    "  npm run db:retention:requests",
    "  npm run db:retention:requests -- --limit 50",
    "  npm run db:retention:requests -- --output artifacts/data-connection-retention-requests.json",
    "  npm run db:retention:requests -- --strict",
    "  npm run db:retention:requests:help",
    "  npm run db:retention:requests:test",
    "",
    "Behavior:",
    "  Runs the storage/churn diagnostic in a read-only PostgreSQL transaction.",
    "  Emits proposed Space/Dataset-scoped retention requests for schedules whose policy is missing.",
    "  Includes the exact approval payload and digest expected by the governed archive/enforce guards.",
    "  Does not create Control Panel approvals, approve requests, change schedules, archive rows, or delete rows.",
    "  Use --output only when an auditable request bundle file is explicitly desired; stdout is the default.",
    "  --strict exits 1 when an eligible candidate cannot be represented safely (for example, an ambiguous scope).",
    "",
    "Official alignment:",
    "  Policies are Space-local, use a Select-mode Dataset selector, protect the latest view by default,",
    "  and are bounded by 50 custom policies per Space. The generated artifact is a request, not execution authority.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
  ].join("\n"));
}

function numberArg(args, name, fallback, max = 250) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}

export function parseDataConnectionRetentionRequestArgs(args) {
  const outputIndex = args.indexOf("--output");
  const output = outputIndex >= 0 && typeof args[outputIndex + 1] === "string"
    ? args[outputIndex + 1].trim()
    : undefined;
  return {
    candidateLimit: numberArg(
      args,
      "--limit",
      defaultDataConnectionRetentionRequestOptions.candidateLimit,
      250
    ),
    output: output || undefined,
    strict: args.includes("--strict")
  };
}

function cleanString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function canonicalScopeIdentity(candidate, generationRetentionDays, governanceRetentionDays) {
  return JSON.stringify({
    organizationId: cleanString(candidate.organizationId),
    spaceId: cleanString(candidate.spaceId),
    namespace: cleanString(candidate.namespace),
    projectId: cleanString(candidate.projectId),
    sourceId: cleanString(candidate.sourceId),
    targetDatasetId: cleanString(candidate.targetDatasetId),
    transactionType: cleanString(candidate.retentionPolicy?.transactionType) ?? "snapshot",
    generationRetentionDays,
    governanceRetentionDays
  });
}

function stablePolicyId(candidate, generationRetentionDays, governanceRetentionDays) {
  const digest = createHash("sha256")
    .update(canonicalScopeIdentity(candidate, generationRetentionDays, governanceRetentionDays), "utf8")
    .digest("hex")
    .slice(0, 16);
  return `dc-retention-${digest}`;
}

function scopeKey(candidate) {
  return [
    cleanString(candidate.organizationId) ?? "",
    cleanString(candidate.spaceId) ?? "",
    cleanString(candidate.namespace) ?? "",
    cleanString(candidate.projectId) ?? "",
    cleanString(candidate.sourceId) ?? "",
    cleanString(candidate.targetDatasetId) ?? "",
    cleanString(candidate.retentionPolicy?.transactionType) ?? "snapshot"
  ].join("\u001f");
}

function candidateReasons(candidate) {
  return Array.isArray(candidate?.reasons)
    ? candidate.reasons.filter((reason) => typeof reason === "string" && reason.trim())
    : [];
}

function candidateDisplayName(candidate) {
  return cleanString(candidate.syncName)
    ?? cleanString(candidate.sourceName)
    ?? cleanString(candidate.sourceId)
    ?? cleanString(candidate.targetDatasetId)
    ?? "Data Connection mirror";
}

function buildBlockedCandidate(candidate, reason, extra = {}) {
  return {
    organizationId: cleanString(candidate?.organizationId),
    spaceId: cleanString(candidate?.spaceId),
    namespace: cleanString(candidate?.namespace),
    projectId: cleanString(candidate?.projectId),
    sourceId: cleanString(candidate?.sourceId),
    scheduleId: cleanString(candidate?.scheduleId),
    targetDatasetId: cleanString(candidate?.targetDatasetId),
    syncName: cleanString(candidate?.syncName),
    reason,
    diagnosticReasons: candidateReasons(candidate),
    ...extra
  };
}

function normalizeCandidate(candidate) {
  const retention = candidate?.retentionPolicy && typeof candidate.retentionPolicy === "object"
    ? candidate.retentionPolicy
    : {};
  const generationRetentionDays = positiveInteger(retention.recommendedGenerationRetentionDays);
  const governanceRetentionDays = positiveInteger(retention.recommendedGovernanceRetentionDays);
  const transactionType = cleanString(retention.transactionType) ?? "snapshot";
  const missing = retention.status === "missing";
  const scope = {
    organizationId: cleanString(candidate?.organizationId),
    spaceId: cleanString(candidate?.spaceId),
    namespace: cleanString(candidate?.namespace),
    projectId: cleanString(candidate?.projectId),
    sourceId: cleanString(candidate?.sourceId),
    targetDatasetId: cleanString(candidate?.targetDatasetId)
  };
  const missingFields = Object.entries(scope)
    .filter(([key, value]) => ["organizationId", "spaceId", "namespace", "targetDatasetId"].includes(key) && !value)
    .map(([key]) => key);
  if (!missing) return { kind: "ignored", reason: "candidate_not_missing_policy", candidate };
  if (missingFields.length) {
    return {
      kind: "blocked",
      candidate: buildBlockedCandidate(candidate, "retention_scope_incomplete", { missingFields })
    };
  }
  if (!generationRetentionDays || !governanceRetentionDays) {
    return {
      kind: "blocked",
      candidate: buildBlockedCandidate(candidate, "retention_recommendation_incomplete", {
        generationRetentionDays,
        governanceRetentionDays
      })
    };
  }
  if (!["snapshot", "append", "update", "incremental", "cdc"].includes(transactionType)) {
    return {
      kind: "blocked",
      candidate: buildBlockedCandidate(candidate, "transaction_type_invalid", { transactionType })
    };
  }
  return {
    kind: "eligible",
    candidate,
    scope,
    transactionType,
    generationRetentionDays,
    governanceRetentionDays
  };
}

function buildPolicyRequest(entry, options = {}) {
  const candidate = entry.candidate;
  const policyId = stablePolicyId(candidate, entry.generationRetentionDays, entry.governanceRetentionDays);
  const policy = {
    schema: dataConnectionRetentionPolicySchema,
    policyId,
    organizationId: entry.scope.organizationId,
    spaceId: entry.scope.spaceId,
    namespace: entry.scope.namespace,
    ...(entry.scope.projectId ? { projectId: entry.scope.projectId } : {}),
    ...(entry.scope.sourceId ? { sourceId: entry.scope.sourceId } : {}),
    targetDatasetId: entry.scope.targetDatasetId,
    transactionType: entry.transactionType,
    generationRetentionDays: entry.generationRetentionDays,
    governanceRetentionDays: entry.governanceRetentionDays,
    activeGenerationProtection: true,
    archiveRequired: true,
    approval: { status: "proposed" }
  };
  const authority = dataConnectionRetentionPolicyAuthorityShape(policy);
  const digest = dataConnectionRetentionPolicyDigest(policy);
  const requestId = `request-${policyId}`;
  const displayName = candidateDisplayName(candidate);
  const approvalPayload = {
    kind: "data_connection_retention_request",
    requestId,
    moduleId: dataConnectionRetentionApprovalModuleId,
    status: "pending",
    dataConnectionRetentionPolicy: authority,
    dataConnectionRetentionPolicyDigest: digest
  };
  return {
    requestId,
    status: "pending_approval",
    policy,
    policyDigest: digest,
    scope: {
      ...entry.scope,
      scheduleId: cleanString(candidate.scheduleId),
      syncName: cleanString(candidate.syncName),
      sourceName: cleanString(candidate.sourceName)
    },
    selectors: {
      dataset: {
        mode: "select",
        datasetIds: [entry.scope.targetDatasetId]
      },
      transaction: {
        mode: "select",
        transactionTypes: [entry.transactionType]
      },
      latestView: "protected"
    },
    officialAlignment: {
      policyScope: "space",
      datasetSelectorMode: "select",
      latestViewProtection: "protected_by_default",
      customPolicyLimitPerSpace: options.maxCustomPoliciesPerSpace
    },
    approvalRequest: {
      moduleId: dataConnectionRetentionApprovalModuleId,
      title: `Data Connection retention: ${displayName}`,
      summary: `Review a ${entry.generationRetentionDays}-day retired-generation and ${entry.governanceRetentionDays}-day governance-history policy for Dataset ${entry.scope.targetDatasetId}.`,
      notes: [
        "This is a proposed policy request. It is not archive or delete authority.",
        "A reviewer must approve the exact Dataset scope, retention windows, latest-view protection, and archive-before-delete requirement.",
        "After approval, create the policy file with the real approvalId, reviewedBy, and reviewedAt from the durable Control Panel record."
      ],
      payload: approvalPayload
    },
    sourceEvidence: {
      scheduleId: cleanString(candidate.scheduleId),
      intervalMs: candidate.intervalMs,
      sampledRuns: candidate.sampledRuns,
      averageEventsPerRun: candidate.averageEventsPerRun,
      averageDeletesPerRun: candidate.averageDeletesPerRun,
      reasons: candidateReasons(candidate)
    }
  };
}

/**
 * Build a deterministic, request-only bundle from storage diagnostics. The
 * function deliberately does not create approval rows: the Control Panel
 * reviewer remains the authority and the archive/enforce tools verify that
 * durable record independently.
 */
export function buildDataConnectionRetentionRequestBundle(input, options = {}) {
  const maxCustomPoliciesPerSpace = Number.isInteger(options.maxCustomPoliciesPerSpace)
    && options.maxCustomPoliciesPerSpace > 0
    ? options.maxCustomPoliciesPerSpace
    : defaultDataConnectionRetentionRequestOptions.maxCustomPoliciesPerSpace;
  const candidates = Array.isArray(input)
    ? input
    : Array.isArray(input?.dataConnectionMirrorChurn?.candidates)
      ? input.dataConnectionMirrorChurn.candidates
      : [];
  const normalized = candidates.map(normalizeCandidate);
  const ignored = normalized
    .filter((entry) => entry.kind === "ignored")
    .map((entry) => entry.candidate);
  const blocked = normalized
    .filter((entry) => entry.kind === "blocked")
    .map((entry) => entry.candidate);
  const eligible = normalized.filter((entry) => entry.kind === "eligible");

  const entriesByScope = new Map();
  for (const entry of eligible) {
    const key = scopeKey(entry.candidate);
    const list = entriesByScope.get(key) ?? [];
    list.push(entry);
    entriesByScope.set(key, list);
  }
  const uniqueEntries = [];
  for (const entries of entriesByScope.values()) {
    if (entries.length === 1) {
      uniqueEntries.push(entries[0]);
      continue;
    }
    const first = entries[0];
    const sameRecommendation = entries.every((entry) => (
      entry.generationRetentionDays === first.generationRetentionDays
      && entry.governanceRetentionDays === first.governanceRetentionDays
    ));
    for (const entry of entries) {
      blocked.push(buildBlockedCandidate(entry.candidate, "ambiguous_retention_scope", {
        conflictingScheduleIds: entries
          .map((candidate) => cleanString(candidate.candidate.scheduleId))
          .filter(Boolean),
        conflictingRetentionWindowsMatch: sameRecommendation
      }));
    }
  }
  const entriesBySpace = new Map();
  for (const entry of uniqueEntries) {
    const key = `${entry.scope.organizationId}\u001f${entry.scope.spaceId}`;
    const list = entriesBySpace.get(key) ?? [];
    list.push(entry);
    entriesBySpace.set(key, list);
  }
  const requests = [];
  const spaceSummaries = [];
  for (const [spaceKey, entries] of entriesBySpace) {
    const sortedEntries = [...entries].sort((left, right) => (
      `${left.scope.namespace}\u001f${left.scope.targetDatasetId}`
        .localeCompare(`${right.scope.namespace}\u001f${right.scope.targetDatasetId}`)
    ));
    const [organizationId, spaceId] = spaceKey.split("\u001f");
    if (sortedEntries.length > maxCustomPoliciesPerSpace) {
      for (const entry of sortedEntries) {
        blocked.push(buildBlockedCandidate(entry.candidate, "space_custom_policy_limit_exceeded", {
          organizationId,
          spaceId,
          requestedPolicyCount: sortedEntries.length,
          maxCustomPoliciesPerSpace
        }));
      }
      spaceSummaries.push({
        organizationId,
        spaceId,
        proposedPolicies: 0,
        blockedPolicies: sortedEntries.length,
        maxCustomPoliciesPerSpace,
        status: "blocked"
      });
      continue;
    }
    for (const entry of sortedEntries) requests.push(buildPolicyRequest(entry, { maxCustomPoliciesPerSpace }));
    spaceSummaries.push({
      organizationId,
      spaceId,
      proposedPolicies: sortedEntries.length,
      blockedPolicies: 0,
      maxCustomPoliciesPerSpace,
      status: "ready_for_review"
    });
  }

  const generatedAt = cleanString(options.generatedAt) ?? new Date().toISOString();
  const diagnosticStatus = cleanString(input?.status) ?? cleanString(input?.dataConnectionMirrorChurn?.status);
  return {
    schema: dataConnectionRetentionRequestBundleSchema,
    generatedAt,
    status: blocked.length ? "blocked" : requests.length ? "pending_approval" : "no_requests",
    authority: "control_panel_approval_required",
    officialAlignment: {
      policyScope: "space",
      datasetSelectorMode: "select",
      latestViewProtection: "protected_by_default",
      customPolicyLimitPerSpace: maxCustomPoliciesPerSpace
    },
    source: {
      diagnostic: "db:storage:status",
      diagnosticStatus,
      readOnly: true,
      archiveOrDeletePerformed: false
    },
    summary: {
      inputCandidates: candidates.length,
      ignoredCandidates: ignored.length,
      proposedRequests: requests.length,
      blockedCandidates: blocked.length,
      spaces: spaceSummaries.length,
      blockedReasons: [...new Set(blocked.map((entry) => entry.reason))]
    },
    spaceSummaries,
    requests,
    blockedCandidates: blocked,
    ignoredCandidates: ignored.map((candidate) => ({
      scheduleId: cleanString(candidate?.scheduleId),
      targetDatasetId: cleanString(candidate?.targetDatasetId),
      reason: "candidate_not_missing_policy"
    }))
  };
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
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    return;
  }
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
  const options = parseDataConnectionRetentionRequestArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const storage = await readPostgresStorageStatus(client, {
      candidateLimit: options.candidateLimit,
      thresholds: defaultDataConnectionMirrorChurnThresholds
    });
    const bundle = buildDataConnectionRetentionRequestBundle(storage, {
      generatedAt: new Date().toISOString(),
      maxCustomPoliciesPerSpace: defaultDataConnectionRetentionRequestOptions.maxCustomPoliciesPerSpace
    });
    const serialized = `${JSON.stringify(bundle, null, 2)}\n`;
    if (options.output) {
      const outputPath = resolve(options.output);
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, serialized, "utf8");
    }
    console.log(serialized.trimEnd());
    if (options.strict && bundle.status === "blocked") process.exitCode = 1;
    await client.query("rollback");
    transactionStarted = false;
  } finally {
    if (transactionStarted) await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
