import assert from "node:assert/strict";
import test from "node:test";

import {
  dataConnectionRetentionDaysForFamily,
  dataConnectionRetentionScopeSql,
  dataConnectionRetentionPolicySchema,
  normalizeDataConnectionRetentionPolicy,
  resolveDataConnectionRetentionPolicy,
  dataConnectionRetentionScopeSummary,
  dataConnectionRetentionApprovalPayload,
  dataConnectionRetentionPolicyDigest,
  verifyDataConnectionRetentionApproval,
  verifyDataConnectionRetentionDatabaseProof
} from "./data_connection_retention_policy.mjs";

const base = {
  schema: dataConnectionRetentionPolicySchema,
  policyId: "policy-dataset-one",
  organizationId: "org-one",
  spaceId: "space-one",
  namespace: "namespace-one",
  projectId: "project-one",
  sourceId: "source-one",
  targetDatasetId: "dataset-one",
  generationRetentionDays: 30,
  governanceRetentionDays: 365,
  activeGenerationProtection: true,
  archiveRequired: true,
  approval: {
    status: "approved",
    approvalId: "approval-one",
    approvedBy: "operator-one",
    approvedAt: "2026-08-01T00:00:00.000Z"
  }
};

test("normalizes a fully scoped policy and keeps approval evidence explicit", () => {
  const policy = normalizeDataConnectionRetentionPolicy(base);
  assert.equal(policy.status, "approved");
  assert.deepEqual(policy.reasons, []);
  assert.equal(policy.targetDatasetId, "dataset-one");
  assert.equal(policy.generationRetentionDays, 30);
  assert.equal(policy.governanceRetentionDays, 365);
});

test("blocks incomplete or merely proposed policies", () => {
  const policy = normalizeDataConnectionRetentionPolicy({
    ...base,
    governanceRetentionDays: undefined,
    activeGenerationProtection: false,
    approval: { status: "proposed" }
  });
  assert.equal(policy.status, "invalid");
  assert.ok(policy.reasons.includes("governance_retention_days_must_be_positive_integer"));
  assert.ok(policy.reasons.includes("active_generation_protection_required"));
  assert.ok(policy.reasons.includes("approval_required"));
});

test("rejects an unknown policy schema instead of treating it as governed", () => {
  const policy = normalizeDataConnectionRetentionPolicy({ ...base, schema: "foreign_policy_v9" });
  assert.equal(policy.status, "invalid");
  assert.ok(policy.reasons.includes("policy_schema_invalid"));
});

test("selects the most specific dataset policy and fails closed on duplicate specificity", () => {
  const sourcePolicy = { ...base, policyId: "source-policy", targetDatasetId: undefined };
  const datasetPolicy = { ...base };
  const resolved = resolveDataConnectionRetentionPolicy(
    [sourcePolicy, datasetPolicy],
    { organizationId: "org-one", spaceId: "space-one", namespace: "namespace-one", sourceId: "source-one", targetDatasetId: "dataset-one" },
    { proof: { activeHeadVerified: true, cascadeOwnershipVerified: true } }
  );
  assert.equal(resolved.status, "ready");
  assert.equal(resolved.policy?.policyId, "policy-dataset-one");

  const duplicate = resolveDataConnectionRetentionPolicy(
    [base, { ...base, policyId: "policy-dataset-two" }],
    { organizationId: "org-one", spaceId: "space-one", namespace: "namespace-one", targetDatasetId: "dataset-one" },
    { proof: { activeHeadVerified: true, cascadeOwnershipVerified: true } }
  );
  assert.equal(duplicate.status, "blocked");
  assert.ok(duplicate.reasons.includes("retention_policy_ambiguous_for_scope"));
});

test("allows a Dataset policy to omit a redundant source binding", () => {
  const datasetPolicy = { ...base, policyId: "dataset-only", sourceId: undefined };
  const resolved = resolveDataConnectionRetentionPolicy(
    [datasetPolicy],
    {
      organizationId: "org-one",
      spaceId: "space-one",
      namespace: "namespace-one",
      sourceId: "source-one",
      targetDatasetId: "dataset-one"
    },
    { proof: { activeHeadVerified: true, cascadeOwnershipVerified: true } }
  );
  assert.equal(resolved.status, "ready");
  assert.equal(resolved.policy?.policyId, "dataset-only");
});

test("requires active-head and cascade-ownership proof even for an approved policy", () => {
  const resolved = resolveDataConnectionRetentionPolicy([base], {
    organizationId: "org-one",
    spaceId: "space-one",
    namespace: "namespace-one",
    targetDatasetId: "dataset-one"
  });
  assert.equal(resolved.status, "blocked");
  assert.ok(resolved.reasons.includes("active_head_proof_required"));
  assert.ok(resolved.reasons.includes("cascade_ownership_proof_required"));
  assert.equal(dataConnectionRetentionScopeSummary(resolved).archiveEligible, false);
});

test("requires a durable Control Panel approval record for destructive authority", async () => {
  const approvalPayload = dataConnectionRetentionApprovalPayload(base);
  const queries = [];
  const client = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      return {
        rows: [{
          module_id: "data-connection-retention",
          status: "approved",
          reviewed_by: "operator-one",
          payload: {
            approvalId: "approval-one",
            moduleId: "data-connection-retention",
            status: "approved",
            reviewedBy: "operator-one",
            reviewedAt: "2026-08-01T00:00:00.000Z",
            payload: approvalPayload
          }
        }]
      };
    }
  };
  const verification = await verifyDataConnectionRetentionApproval(client, base);
  assert.equal(verification.verified, true);
  assert.deepEqual(verification.reasons, []);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].params[2], "namespace-one");
  assert.equal(queries[0].params.at(-1), "approval-one");
  assert.equal(dataConnectionRetentionPolicyDigest(base), approvalPayload.dataConnectionRetentionPolicyDigest);

  const blocked = resolveDataConnectionRetentionPolicy([base], base, {
    proof: { activeHeadVerified: true, cascadeOwnershipVerified: true },
    requireApprovalRecord: true,
    approvalVerification: { verified: false, reasons: ["approval_record_missing"] }
  });
  assert.equal(blocked.status, "blocked");
  assert.ok(blocked.reasons.includes("approval_record_missing"));
});

test("rejects an approval record whose policy digest is for another Dataset", async () => {
  const other = { ...base, targetDatasetId: "dataset-two" };
  const client = {
    query: async () => ({
      rows: [{
        module_id: "data-connection-retention",
        status: "approved",
        reviewed_by: "operator-one",
        payload: {
          approvalId: "approval-one",
          moduleId: "data-connection-retention",
          status: "approved",
          reviewedBy: "operator-one",
          reviewedAt: "2026-08-01T00:00:00.000Z",
          payload: dataConnectionRetentionApprovalPayload(other)
        }
      }]
    })
  };
  const verification = await verifyDataConnectionRetentionApproval(client, base);
  assert.equal(verification.verified, false);
  assert.ok(verification.reasons.includes("approval_record_policy_mismatch"));
});

test("rejects a Control Panel approval whose durable reviewer column diverges from its payload", async () => {
  const client = {
    query: async () => ({
      rows: [{
        module_id: "data-connection-retention",
        status: "approved",
        reviewed_by: "different-operator",
        payload: {
          approvalId: "approval-one",
          moduleId: "data-connection-retention",
          status: "approved",
          reviewedBy: "operator-one",
          reviewedAt: "2026-08-01T00:00:00.000Z",
          payload: dataConnectionRetentionApprovalPayload(base)
        }
      }]
    })
  };
  const verification = await verifyDataConnectionRetentionApproval(client, base);
  assert.equal(verification.verified, false);
  assert.ok(verification.reasons.includes("approval_reviewer_mismatch"));
});

test("rebuilds active-head and cascade ownership proof from PostgreSQL", async () => {
  const queries = [];
  const proof = await verifyDataConnectionRetentionDatabaseProof({
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes("from platform_data_connection_source_mirrors mirror")) {
        return { rows: [{ mirror_count: 1, invalid_head_count: 0 }] };
      }
      if (sql.includes("from pg_constraint")) {
        return {
          rows: [
            {
              conname: "platform_dc_mirror_generation_rows_generation_fk",
              confdeltype: "c",
              convalidated: true,
              child_table: "platform_data_connection_mirror_generation_rows",
              parent_table: "platform_data_connection_mirror_generations"
            },
            {
              conname: "platform_dc_mirror_generation_events_generation_fk",
              confdeltype: "c",
              convalidated: true,
              child_table: "platform_data_connection_mirror_generation_events",
              parent_table: "platform_data_connection_mirror_generations"
            },
            {
              conname: "platform_dc_mirror_heads_generation_fk",
              confdeltype: "a",
              convalidated: true,
              child_table: "platform_data_connection_mirror_heads",
              parent_table: "platform_data_connection_mirror_generations"
            }
          ]
        };
      }
      throw new Error("unexpected proof query");
    }
  }, base);

  assert.equal(proof.verified, true);
  assert.equal(proof.activeHeadVerified, true);
  assert.equal(proof.cascadeOwnershipVerified, true);
  assert.deepEqual(proof.reasons, []);
  assert.deepEqual(queries[0].values, [
    "org-one", "space-one", "namespace-one", "dataset-one", "source-one", "project-one"
  ]);
});

test("fails database proof closed when a cascade constraint is absent", async () => {
  const proof = await verifyDataConnectionRetentionDatabaseProof({
    async query(sql) {
      if (sql.includes("from platform_data_connection_source_mirrors mirror")) {
        return { rows: [{ mirror_count: 1, invalid_head_count: 0 }] };
      }
      return { rows: [] };
    }
  }, base);
  assert.equal(proof.verified, false);
  assert.equal(proof.cascadeOwnershipVerified, false);
  assert.ok(proof.reasons.some((reason) => reason.includes("database_retention_constraint_invalid")));
});

test("builds tenant and Dataset scoped SQL with parameters only", () => {
  const scope = dataConnectionRetentionScopeSql(
    "data-connection-mirror-retired-generations",
    base,
    3
  );
  assert.match(scope.predicate, /target\.organization_id = \$3/);
  assert.match(scope.predicate, /target\.target_dataset_id/);
  assert.match(scope.predicate, /scoped_mirror\.source_id/);
  assert.equal(scope.values.slice(0, 4).join("|"), "org-one|space-one|namespace-one|dataset-one");
  assert.equal(scope.predicate.includes("dataset-one"), false);
  assert.equal(dataConnectionRetentionDaysForFamily(
    "data-connection-mirror-incomplete-generations",
    normalizeDataConnectionRetentionPolicy(base)
  ), 0);
  const kernelScope = dataConnectionRetentionScopeSql(
    "data-connection-dataset-kernel-superseded-primitives",
    base,
    3
  );
  assert.match(kernelScope.predicate, /payload #>> '\{source,sourceId\}'/);
  assert.match(kernelScope.predicate, /target\.payload_project_id/);
  const reviewScope = dataConnectionRetentionScopeSql(
    "data-connection-mirror-schema-reviews",
    base,
    3
  );
  assert.match(reviewScope.predicate, /platform_data_connection_source_mirrors scoped_mirror/);
  assert.match(reviewScope.predicate, /scoped_mirror\.target_dataset_id = \$6/);
  assert.doesNotMatch(reviewScope.predicate, /mirror_schema_snapshots/);
});
