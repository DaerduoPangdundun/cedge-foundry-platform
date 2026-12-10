import { createHash } from "node:crypto";

/**
 * Dataset-scoped Data Connection retention policy primitives.
 *
 * The existing retention families intentionally keep a global baseline. This
 * module is the narrower, governed layer used when an operator wants to
 * archive only one tenant/source/dataset scope. It never turns a declaration
 * into destructive authority: an explicit approval plus current PostgreSQL
 * active-head and foreign-key ownership proof are required before a caller may
 * mark a scope eligible. Proof booleans embedded in a policy file are ignored.
 */

export const dataConnectionRetentionPolicySchema = "foundry_data_connection_retention_policy_v2";
export const dataConnectionRetentionApprovalModuleId = "data-connection-retention";

export const dataConnectionRetentionFamilyIds = [
  "data-connection-mirror-incomplete-generations",
  "data-connection-mirror-retired-generations",
  "data-connection-dataset-kernel-superseded-primitives",
  "data-connection-mirror-schema-snapshots",
  "data-connection-mirror-schema-reviews"
];

const RETENTION_FAMILY_SET = new Set(dataConnectionRetentionFamilyIds);
const MAX_RETENTION_DAYS = 3_650;

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function cleanString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInteger(value, field, reasons) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_RETENTION_DAYS) {
    reasons.push(`${field}_must_be_positive_integer`);
    return undefined;
  }
  return parsed;
}

function dateString(value) {
  const clean = cleanString(value);
  if (!clean) return undefined;
  const date = new Date(clean);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function scopeValue(input, key, fallback) {
  return cleanString(input?.[key] ?? fallback);
}

function policyAuthorityShape(policy) {
  const normalized = normalizeDataConnectionRetentionPolicy(policy);
  return {
    schema: normalized.schema,
    policyId: normalized.policyId ?? null,
    organizationId: normalized.organizationId ?? null,
    spaceId: normalized.spaceId ?? null,
    namespace: normalized.namespace ?? null,
    projectId: normalized.projectId ?? null,
    sourceId: normalized.sourceId ?? null,
    targetDatasetId: normalized.targetDatasetId ?? null,
    transactionId: normalized.transactionId ?? null,
    transactionType: normalized.transactionType ?? null,
    generationRetentionDays: normalized.generationRetentionDays ?? null,
    governanceRetentionDays: normalized.governanceRetentionDays ?? null,
    activeGenerationProtection: normalized.activeGenerationProtection,
    archiveRequired: normalized.archiveRequired
  };
}

export function dataConnectionRetentionPolicyAuthorityShape(policy) {
  return policyAuthorityShape(policy);
}

export function dataConnectionRetentionPolicyDigest(policy) {
  return createHash("sha256").update(canonicalJson(policyAuthorityShape(policy)), "utf8").digest("hex");
}

/**
 * Build the payload that a real Control Panel approval must carry. Keeping the
 * digest over the normalized scope and windows prevents an approval for one
 * Dataset or cutoff from being replayed against another policy file.
 */
export function dataConnectionRetentionApprovalPayload(policy) {
  const authority = policyAuthorityShape(policy);
  return {
    dataConnectionRetentionPolicy: authority,
    dataConnectionRetentionPolicyDigest: dataConnectionRetentionPolicyDigest(policy)
  };
}

function sameInstant(left, right) {
  const leftMs = Date.parse(String(left ?? ""));
  const rightMs = Date.parse(String(right ?? ""));
  return Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs === rightMs;
}

/**
 * Verify the approval evidence against the durable Control Panel approval
 * directory. A JSON policy file is only an input declaration; it is never
 * allowed to mint its own approval. The client is intentionally structural so
 * this guard can be unit-tested without a database while the CLI passes a real
 * PostgreSQL client.
 */
export async function verifyDataConnectionRetentionApproval(client, policy, options = {}) {
  const normalized = normalizeDataConnectionRetentionPolicy(policy);
  const approvalId = normalized.approval?.approvalId;
  const reasons = [];
  if (!client || typeof client.query !== "function") reasons.push("approval_record_lookup_unavailable");
  if (!approvalId) reasons.push("approval_id_required");
  if (reasons.length) return { verified: false, approvalId, reasons };

  // Control Panel approvals are tenant- and namespace-scoped in the same way
  // as the Dataset policy. Do not silently fall back to the default namespace
  // when a governed policy carries an explicit namespace; that would either
  // miss a valid approval or, worse, look up an approval from the wrong scope.
  const namespace = cleanString(options.namespace) ?? normalized.namespace ?? "default";
  const result = await client.query(
    `select module_id, status, payload, reviewed_by
       from platform_control_panel_approvals
      where organization_id = $1
        and space_id = $2
        and namespace = $3
        and approval_id = $4
      limit 1`,
    [normalized.organizationId, normalized.spaceId, namespace, approvalId]
  );
  const row = result.rows?.[0];
  if (!row) return { verified: false, approvalId, reasons: ["approval_record_missing"] };
  const record = row.payload && typeof row.payload === "object" ? row.payload : {};
  const rowStatus = cleanString(row.status);
  const recordStatus = cleanString(record.status);
  if (rowStatus !== "approved" || recordStatus !== "approved") reasons.push("approval_record_not_approved");
  if (cleanString(row.module_id) !== dataConnectionRetentionApprovalModuleId
    || cleanString(record.moduleId) !== dataConnectionRetentionApprovalModuleId) {
    reasons.push("approval_record_module_mismatch");
  }
  if (cleanString(record.approvalId) !== approvalId) reasons.push("approval_record_id_mismatch");

  const approvalPayload = record.payload && typeof record.payload === "object" ? record.payload : {};
  const expectedPayload = dataConnectionRetentionApprovalPayload(policy);
  if (canonicalJson(approvalPayload.dataConnectionRetentionPolicy) !== canonicalJson(expectedPayload.dataConnectionRetentionPolicy)
    || approvalPayload.dataConnectionRetentionPolicyDigest !== expectedPayload.dataConnectionRetentionPolicyDigest) {
    reasons.push("approval_record_policy_mismatch");
  }
  const payloadReviewedBy = cleanString(record.reviewedBy);
  const columnReviewedBy = cleanString(row.reviewed_by);
  const reviewedBy = payloadReviewedBy ?? columnReviewedBy;
  const reviewedAt = dateString(record.reviewedAt);
  if (!reviewedBy
    || reviewedBy !== normalized.approval.approvedBy
    || (payloadReviewedBy && columnReviewedBy && payloadReviewedBy !== columnReviewedBy)) {
    reasons.push("approval_reviewer_mismatch");
  }
  if (!reviewedAt || !sameInstant(reviewedAt, normalized.approval.approvedAt)) reasons.push("approval_review_time_mismatch");
  return {
    verified: reasons.length === 0,
    approvalId,
    moduleId: cleanString(row.module_id),
    reviewedBy,
    reviewedAt,
    reasons: [...new Set(reasons)]
  };
}

function projectHintMatchesSql(payload, project) {
  return `jsonb_typeof(${payload}) = 'object' and (
    ${payload} -> 'projectId' is null or (
      jsonb_typeof(${payload} -> 'projectId') = 'string' and ${payload} ->> 'projectId' = ${project}
    )
  )`;
}

/**
 * Rebuild the destructive-retention safety proof from current PostgreSQL
 * state. A policy file is an operator declaration, not a trustworthy source
 * for active-head or foreign-key ownership facts.
 */
export async function verifyDataConnectionRetentionDatabaseProof(client, policy) {
  const normalized = normalizeDataConnectionRetentionPolicy(policy);
  const reasons = [];
  if (!client || typeof client.query !== "function") {
    return {
      verified: false,
      activeHeadVerified: false,
      cascadeOwnershipVerified: false,
      reasons: ["database_proof_lookup_unavailable"]
    };
  }
  if (!normalized.organizationId || !normalized.spaceId || !normalized.namespace || !normalized.targetDatasetId) {
    return {
      verified: false,
      activeHeadVerified: false,
      cascadeOwnershipVerified: false,
      reasons: ["database_proof_scope_invalid"]
    };
  }
  try {
    const headResult = await client.query(
      `select count(*)::int as mirror_count,
              count(*) filter (
                where head.active_generation_id is null
                   or generation.generation_id is null
                   or generation.status <> 'published'
                   or generation.target_dataset_id <> mirror.target_dataset_id
                   or ($6::text is not null and (${projectHintMatchesSql("mirror.payload", "mirror.project_id")}) is not true)
              )::int as invalid_head_count
         from platform_data_connection_source_mirrors mirror
         left join platform_data_connection_mirror_heads head
           on head.organization_id = mirror.organization_id
          and head.space_id = mirror.space_id
          and head.namespace = mirror.namespace
          and head.mirror_id = mirror.mirror_id
         left join platform_data_connection_mirror_generations generation
           on generation.organization_id = head.organization_id
          and generation.space_id = head.space_id
          and generation.namespace = head.namespace
          and generation.mirror_id = head.mirror_id
          and generation.generation_id = head.active_generation_id
        where mirror.organization_id = $1
          and mirror.space_id = $2
          and mirror.namespace = $3
          and mirror.target_dataset_id = $4
          and ($5::text is null or mirror.source_id = $5)
          and ($6::text is null or mirror.project_id = $6)`,
      [
        normalized.organizationId,
        normalized.spaceId,
        normalized.namespace,
        normalized.targetDatasetId,
        normalized.sourceId ?? null,
        normalized.projectId ?? null
      ]
    );
    const mirrorCount = Number(headResult.rows?.[0]?.mirror_count ?? 0);
    const invalidHeadCount = Number(headResult.rows?.[0]?.invalid_head_count ?? (mirrorCount || 1));
    const activeHeadVerified = Number.isSafeInteger(mirrorCount)
      && mirrorCount > 0
      && invalidHeadCount === 0;
    if (mirrorCount <= 0) reasons.push("database_active_head_scope_missing");
    if (invalidHeadCount > 0) reasons.push("database_active_head_invalid");

    const expectedConstraints = new Map([
      ["platform_dc_mirror_generation_rows_generation_fk", {
        child: "platform_data_connection_mirror_generation_rows",
        parent: "platform_data_connection_mirror_generations",
        deleteAction: "c"
      }],
      ["platform_dc_mirror_generation_events_generation_fk", {
        child: "platform_data_connection_mirror_generation_events",
        parent: "platform_data_connection_mirror_generations",
        deleteAction: "c"
      }],
      ["platform_dc_mirror_heads_generation_fk", {
        child: "platform_data_connection_mirror_heads",
        parent: "platform_data_connection_mirror_generations",
        deleteAction: "a"
      }]
    ]);
    const constraintResult = await client.query(
      `select constraint_row.conname,
              constraint_row.confdeltype,
              constraint_row.convalidated,
              child.relname as child_table,
              parent.relname as parent_table
         from pg_constraint constraint_row
         join pg_class child on child.oid = constraint_row.conrelid
         join pg_class parent on parent.oid = constraint_row.confrelid
        where constraint_row.contype = 'f'
          and constraint_row.conname = any($1::text[])`,
      [[...expectedConstraints.keys()]]
    );
    const actualConstraints = new Map((constraintResult.rows ?? []).map((row) => [String(row.conname), row]));
    let cascadeOwnershipVerified = true;
    for (const [name, expected] of expectedConstraints) {
      const actual = actualConstraints.get(name);
      if (!actual
        || actual.convalidated !== true
        || String(actual.child_table) !== expected.child
        || String(actual.parent_table) !== expected.parent
        || String(actual.confdeltype) !== expected.deleteAction) {
        cascadeOwnershipVerified = false;
        reasons.push(`database_retention_constraint_invalid:${name}`);
      }
    }
    return {
      verified: activeHeadVerified && cascadeOwnershipVerified,
      activeHeadVerified,
      cascadeOwnershipVerified,
      reasons,
      evidence: {
        mirrorCount,
        invalidHeadCount,
        validatedConstraintCount: [...expectedConstraints.keys()].filter((name) => actualConstraints.has(name)).length
      }
    };
  } catch {
    return {
      verified: false,
      activeHeadVerified: false,
      cascadeOwnershipVerified: false,
      reasons: ["database_retention_proof_query_failed"]
    };
  }
}

function scopeMatches(policy, selector) {
  for (const key of ["organizationId", "spaceId", "namespace"]) {
    const expected = cleanString(selector?.[key]);
    if (expected && policy[key] !== expected) return false;
  }
  for (const key of ["projectId", "sourceId", "targetDatasetId", "transactionId"]) {
    const expected = cleanString(selector?.[key]);
    const declared = policy[key];
    // An omitted optional selector is a wildcard. A policy may also be
    // dataset-scoped without repeating the source/project binding because the
    // Dataset identity is already the governing boundary.
    if (expected && declared && declared !== expected) return false;
  }
  return true;
}

function specificity(policy) {
  return ["targetDatasetId", "sourceId", "transactionId", "projectId"].reduce(
    (score, key) => score + (policy[key] ? 1 : 0),
    0
  );
}

/**
 * Normalize a policy declaration without granting it execution authority.
 * The accepted input can be the policy object itself or a schedule payload's
 * `retention` object plus its tenant/source fields.
 */
export function normalizeDataConnectionRetentionPolicy(input, options = {}) {
  const value = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const scope = value.scope && typeof value.scope === "object" ? value.scope : value;
  const retention = value.retention && typeof value.retention === "object"
    ? value.retention
    : value;
  const reasons = [];
  const organizationId = scopeValue(scope, "organizationId", options.organizationId);
  const spaceId = scopeValue(scope, "spaceId", options.spaceId);
  const namespace = scopeValue(scope, "namespace", options.namespace);
  const projectId = scopeValue(scope, "projectId", options.projectId);
  const sourceId = scopeValue(scope, "sourceId", options.sourceId);
  const targetDatasetId = scopeValue(scope, "targetDatasetId", options.targetDatasetId)
    ?? scopeValue(scope, "datasetId", options.datasetId);
  const transactionId = scopeValue(scope, "transactionId", options.transactionId);
  const policyId = scopeValue(retention, "policyId", value.policyId);
  const generationRetentionDays = positiveInteger(
    retention.generationRetentionDays,
    "generation_retention_days",
    reasons
  );
  const governanceRetentionDays = positiveInteger(
    retention.governanceRetentionDays,
    "governance_retention_days",
    reasons
  );
  if (!organizationId) reasons.push("organization_scope_required");
  if (!spaceId) reasons.push("space_scope_required");
  if (!namespace) reasons.push("namespace_scope_required");
  if (!targetDatasetId) reasons.push("target_dataset_binding_required");
  if (!policyId) reasons.push("policy_id_required");
  if (retention.activeGenerationProtection !== true) reasons.push("active_generation_protection_required");
  if (retention.archiveRequired !== true) reasons.push("archive_required_flag_required");

  const approvalValue = retention.approval && typeof retention.approval === "object"
    ? retention.approval
    : value.approval && typeof value.approval === "object"
      ? value.approval
      : {};
  const approvalStatus = cleanString(approvalValue.status) ?? "proposed";
  const approvalId = cleanString(approvalValue.approvalId ?? approvalValue.id);
  const approvedBy = cleanString(approvalValue.approvedBy);
  const approvedAt = dateString(approvalValue.approvedAt);
  if (approvalStatus !== "approved") reasons.push("approval_required");
  if (approvalStatus === "approved" && !approvalId) reasons.push("approval_id_required");
  if (approvalStatus === "approved" && !approvedBy) reasons.push("approved_by_required");
  if (approvalStatus === "approved" && !approvedAt) reasons.push("approved_at_required");

  const transactionType = cleanString(retention.transactionType ?? value.transactionType);
  if (transactionType && !["snapshot", "append", "update", "incremental", "cdc"].includes(transactionType)) {
    reasons.push("transaction_type_invalid");
  }

  const schema = cleanString(value.schema ?? retention.schema) ?? dataConnectionRetentionPolicySchema;
  if (schema !== dataConnectionRetentionPolicySchema) reasons.push("policy_schema_invalid");

  return {
    schema,
    policyId,
    organizationId,
    spaceId,
    namespace,
    projectId,
    sourceId,
    targetDatasetId,
    transactionId,
    transactionType,
    generationRetentionDays,
    governanceRetentionDays,
    activeGenerationProtection: retention.activeGenerationProtection === true,
    archiveRequired: retention.archiveRequired === true,
    approval: {
      status: approvalStatus,
      approvalId,
      approvedBy,
      approvedAt
    },
    status: reasons.length ? "invalid" : approvalStatus === "approved" ? "approved" : "proposed",
    declarationValid: reasons.every((reason) => ![
      "approval_required",
      "approval_id_required",
      "approved_by_required",
      "approved_at_required"
    ].includes(reason)),
    reasons
  };
}

/**
 * Resolve the most specific policy for a tenant/source/Dataset selector.
 * Equal-specificity matches are rejected rather than guessed.
 */
export function resolveDataConnectionRetentionPolicy(policies, selector = {}, options = {}) {
  const normalized = (Array.isArray(policies) ? policies : [])
    .map((policy) => normalizeDataConnectionRetentionPolicy(policy, options))
    .filter((policy) => scopeMatches(policy, selector));
  const candidates = normalized
    .sort((left, right) => specificity(right) - specificity(left));
  const highestScore = candidates.length ? specificity(candidates[0]) : 0;
  const highest = candidates.filter((policy) => specificity(policy) === highestScore);
  const reasons = [];
  let policy;
  if (!highest.length) {
    reasons.push("retention_policy_missing_for_scope");
  } else if (highest.length > 1) {
    reasons.push("retention_policy_ambiguous_for_scope");
  } else {
    policy = highest[0];
    reasons.push(...policy.reasons);
  }

  const proof = options.proof && typeof options.proof === "object" ? options.proof : {};
  if (Array.isArray(proof.reasons)) reasons.push(...proof.reasons.filter((reason) => typeof reason === "string"));
  if (policy && proof.activeHeadVerified !== true) reasons.push("active_head_proof_required");
  if (policy && proof.cascadeOwnershipVerified !== true) reasons.push("cascade_ownership_proof_required");
  if (policy && options.requireApprovalRecord === true && options.approvalVerification?.verified !== true) {
    reasons.push(...(
      Array.isArray(options.approvalVerification?.reasons) && options.approvalVerification.reasons.length
        ? options.approvalVerification.reasons
        : ["approval_record_verification_required"]
    ));
  }
  const archiveEligible = Boolean(
    policy
    && policy.status === "approved"
    && policy.reasons.length === 0
    && proof.activeHeadVerified === true
    && proof.cascadeOwnershipVerified === true
    && (options.requireApprovalRecord !== true || options.approvalVerification?.verified === true)
  );
  return {
    status: archiveEligible ? "ready" : reasons.length ? "blocked" : "noop",
    archiveEligible,
    policy,
    matchedPolicies: highest,
    specificity: highestScore,
    reasons: [...new Set(reasons)],
    proof: {
      activeHeadVerified: proof.activeHeadVerified === true,
      cascadeOwnershipVerified: proof.cascadeOwnershipVerified === true
    }
  };
}

export function dataConnectionRetentionDaysForFamily(familyId, policy) {
  if (!RETENTION_FAMILY_SET.has(familyId)) return undefined;
  if (familyId === "data-connection-mirror-incomplete-generations") return 0;
  if (familyId === "data-connection-mirror-schema-snapshots"
    || familyId === "data-connection-mirror-schema-reviews") {
    return policy?.governanceRetentionDays;
  }
  return policy?.generationRetentionDays;
}

function scopedParam(index) {
  return `$${index}`;
}

/**
 * Return a parameterized predicate and values for a scoped Data Connection
 * retention family. The caller must place these values after its cutoff/limit
 * parameters. No values are interpolated into SQL.
 */
export function dataConnectionRetentionScopeSql(familyId, policy, startParameter = 3) {
  if (!RETENTION_FAMILY_SET.has(familyId)) {
    throw new Error(`Unsupported Data Connection retention family: ${familyId}`);
  }
  const normalized = normalizeDataConnectionRetentionPolicy(policy);
  if (!normalized.organizationId || !normalized.spaceId || !normalized.namespace || !normalized.targetDatasetId) {
    throw new Error("Data Connection retention scope requires tenant and target Dataset identifiers.");
  }
  const organization = scopedParam(startParameter);
  const space = scopedParam(startParameter + 1);
  const namespace = scopedParam(startParameter + 2);
  const dataset = scopedParam(startParameter + 3);
  const values = [normalized.organizationId, normalized.spaceId, normalized.namespace, normalized.targetDatasetId];
  const clauses = [
    `target.organization_id = ${organization}`,
    `target.space_id = ${space}`,
    `target.namespace = ${namespace}`
  ];

  const generationFamily = familyId === "data-connection-mirror-incomplete-generations"
    || familyId === "data-connection-mirror-retired-generations";
  const schemaReviewFamily = familyId === "data-connection-mirror-schema-reviews";
  if (familyId === "data-connection-dataset-kernel-superseded-primitives") {
    clauses.push(`target.payload_dataset_id = ${dataset}`);
  } else if (schemaReviewFamily) {
    clauses.push(`exists (
      select 1
      from platform_data_connection_source_mirrors scoped_mirror
      where scoped_mirror.organization_id = target.organization_id
        and scoped_mirror.space_id = target.space_id
        and scoped_mirror.namespace = target.namespace
        and scoped_mirror.mirror_id = target.mirror_id
        and scoped_mirror.target_dataset_id = ${dataset}
    )`);
  } else {
    clauses.push(`target.target_dataset_id = ${dataset}`);
  }

  let nextParameter = startParameter + 4;
  if (normalized.sourceId) {
    const sourceColumn = familyId === "data-connection-dataset-kernel-superseded-primitives"
      ? "target.payload #>> '{source,sourceId}'"
      : "target.source_id";
    if (generationFamily) {
      clauses.push(`exists (
        select 1
        from platform_data_connection_source_mirrors scoped_mirror
        where scoped_mirror.organization_id = target.organization_id
          and scoped_mirror.space_id = target.space_id
          and scoped_mirror.namespace = target.namespace
          and scoped_mirror.mirror_id = target.mirror_id
          and scoped_mirror.source_id = ${scopedParam(nextParameter)}
      )`);
    } else {
      clauses.push(`${sourceColumn} = ${scopedParam(nextParameter)}`);
    }
    values.push(normalized.sourceId);
    nextParameter += 1;
  }
  if (normalized.projectId) {
    const project = scopedParam(nextParameter);
    if (generationFamily) {
      clauses.push(`exists (
        select 1
        from platform_data_connection_source_mirrors scoped_mirror
        where scoped_mirror.organization_id = target.organization_id
          and scoped_mirror.space_id = target.space_id
          and scoped_mirror.namespace = target.namespace
          and scoped_mirror.mirror_id = target.mirror_id
        and scoped_mirror.project_id = ${project}
        and ${projectHintMatchesSql("scoped_mirror.payload", project)}
      )`);
    } else if (familyId === "data-connection-dataset-kernel-superseded-primitives") {
      clauses.push(`target.payload_dataset_project_id = ${project}
        and jsonb_typeof(target.payload #> '{dataset,projectId}') = 'string'
        and ${projectHintMatchesSql("target.payload", project)}`);
    } else {
      clauses.push(`target.project_id = ${project}`);
    }
    values.push(normalized.projectId);
    nextParameter += 1;
  }
  if (normalized.transactionId) {
    if (familyId === "data-connection-dataset-kernel-superseded-primitives") {
      clauses.push(`target.payload_transaction_id = ${scopedParam(nextParameter)}`);
    } else if (generationFamily || schemaReviewFamily || familyId === "data-connection-mirror-schema-snapshots") {
      clauses.push(`target.run_id = ${scopedParam(nextParameter)}`);
    }
    values.push(normalized.transactionId);
    nextParameter += 1;
  }

  return {
    predicate: clauses.join(" and "),
    values,
    nextParameter
  };
}

export function dataConnectionRetentionScopeSummary(resolution) {
  return {
    status: resolution?.status ?? "blocked",
    archiveEligible: resolution?.archiveEligible === true,
    policyId: resolution?.policy?.policyId,
    targetDatasetId: resolution?.policy?.targetDatasetId,
    sourceId: resolution?.policy?.sourceId,
    transactionId: resolution?.policy?.transactionId,
    generationRetentionDays: resolution?.policy?.generationRetentionDays,
    governanceRetentionDays: resolution?.policy?.governanceRetentionDays,
    reasons: resolution?.reasons ?? ["retention_policy_resolution_unavailable"],
    proof: resolution?.proof ?? {
      activeHeadVerified: false,
      cascadeOwnershipVerified: false
    }
  };
}
