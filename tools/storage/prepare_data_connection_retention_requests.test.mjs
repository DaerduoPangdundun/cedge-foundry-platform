import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDataConnectionRetentionRequestBundle,
  defaultDataConnectionRetentionRequestOptions,
  parseDataConnectionRetentionRequestArgs
} from "./prepare_data_connection_retention_requests.mjs";
import {
  dataConnectionRetentionApprovalPayload,
  dataConnectionRetentionPolicyDigest,
  verifyDataConnectionRetentionApproval
} from "./data_connection_retention_policy.mjs";

function missingCandidate(overrides = {}) {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    namespace: "default",
    projectId: "project-one",
    sourceId: "source-weather",
    scheduleId: "schedule-weather",
    targetDatasetId: "dataset-weather",
    syncName: "Wind Speed snapshots",
    intervalMs: 600_000,
    sampledRuns: 8,
    averageEventsPerRun: 2,
    averageDeletesPerRun: 1,
    reasons: ["high_frequency_snapshot_uses_global_retention"],
    retentionPolicy: {
      status: "missing",
      transactionType: "snapshot",
      recommendedGenerationRetentionDays: 7,
      recommendedGovernanceRetentionDays: 365
    },
    ...overrides
  };
}

test("builds a deterministic request with official selector semantics and exact approval payload", () => {
  const first = buildDataConnectionRetentionRequestBundle(
    [missingCandidate()],
    { generatedAt: "2026-08-02T00:00:00.000Z" }
  );
  const second = buildDataConnectionRetentionRequestBundle(
    [missingCandidate()],
    { generatedAt: "2026-08-02T00:00:00.000Z" }
  );
  assert.deepEqual(first, second);
  assert.equal(first.status, "pending_approval");
  assert.equal(first.summary.proposedRequests, 1);
  const request = first.requests[0];
  assert.ok(request);
  assert.equal(request.policy.approval.status, "proposed");
  assert.deepEqual(request.selectors.dataset, {
    mode: "select",
    datasetIds: ["dataset-weather"]
  });
  assert.deepEqual(request.selectors.transaction, {
    mode: "select",
    transactionTypes: ["snapshot"]
  });
  assert.equal(request.selectors.latestView, "protected");
  assert.equal(request.officialAlignment.customPolicyLimitPerSpace, 50);
  assert.deepEqual(
    request.approvalRequest.payload,
    {
      kind: "data_connection_retention_request",
      requestId: request.requestId,
      moduleId: "data-connection-retention",
      status: "pending",
      ...dataConnectionRetentionApprovalPayload(request.policy)
    }
  );
  assert.equal(request.policyDigest, dataConnectionRetentionPolicyDigest(request.policy));
});

test("the generated payload can be verified after a reviewer creates the durable approval record", async () => {
  const bundle = buildDataConnectionRetentionRequestBundle(
    [missingCandidate()],
    { generatedAt: "2026-08-02T00:00:00.000Z" }
  );
  const request = bundle.requests[0];
  assert.ok(request);
  const approvedAt = "2026-08-02T01:00:00.000Z";
  const approvedPolicy = {
    ...request.policy,
    approval: {
      status: "approved",
      approvalId: "approval-retention-one",
      approvedBy: "reviewer-one",
      approvedAt
    }
  };
  const result = await verifyDataConnectionRetentionApproval({
    async query(sql, values) {
      assert.match(sql, /organization_id = \$1/);
      assert.deepEqual(values, ["org-one", "space-one", "default", "approval-retention-one"]);
      return {
        rows: [{
          module_id: "data-connection-retention",
          status: "approved",
          reviewed_by: "reviewer-one",
          payload: {
            approvalId: "approval-retention-one",
            moduleId: "data-connection-retention",
            status: "approved",
            reviewedBy: "reviewer-one",
            reviewedAt: approvedAt,
            payload: request.approvalRequest.payload
          }
        }]
      };
    }
  }, approvedPolicy);
  assert.equal(result.verified, true);
  assert.deepEqual(result.reasons, []);
});

test("ignores non-missing diagnostics and blocks incomplete retention scopes", () => {
  const bundle = buildDataConnectionRetentionRequestBundle([
    missingCandidate({
      scheduleId: "schedule-ready",
      retentionPolicy: {
        status: "explicit",
        transactionType: "snapshot",
        recommendedGenerationRetentionDays: 7,
        recommendedGovernanceRetentionDays: 365
      }
    }),
    missingCandidate({
      scheduleId: "schedule-incomplete",
      targetDatasetId: undefined
    })
  ], { generatedAt: "2026-08-02T00:00:00.000Z" });
  assert.equal(bundle.summary.ignoredCandidates, 1);
  assert.equal(bundle.summary.proposedRequests, 0);
  assert.equal(bundle.status, "blocked");
  assert.equal(bundle.blockedCandidates[0]?.reason, "retention_scope_incomplete");
  assert.deepEqual(bundle.blockedCandidates[0]?.missingFields, ["targetDatasetId"]);
});

test("does not guess across duplicate scopes or exceed the official per-Space policy limit", () => {
  const duplicate = buildDataConnectionRetentionRequestBundle([
    missingCandidate({ scheduleId: "schedule-a" }),
    missingCandidate({ scheduleId: "schedule-b" })
  ], { generatedAt: "2026-08-02T00:00:00.000Z" });
  assert.equal(duplicate.status, "blocked");
  assert.equal(duplicate.summary.proposedRequests, 0);
  assert.ok(duplicate.summary.blockedReasons.includes("ambiguous_retention_scope"));

  const candidates = Array.from({ length: defaultDataConnectionRetentionRequestOptions.maxCustomPoliciesPerSpace + 1 }, (_, index) => (
    missingCandidate({
      scheduleId: `schedule-${index}`,
      targetDatasetId: `dataset-${index}`
    })
  ));
  const overLimit = buildDataConnectionRetentionRequestBundle(candidates, {
    generatedAt: "2026-08-02T00:00:00.000Z"
  });
  assert.equal(overLimit.status, "blocked");
  assert.equal(overLimit.summary.proposedRequests, 0);
  assert.equal(overLimit.blockedCandidates.length, 51);
  assert.ok(overLimit.summary.blockedReasons.includes("space_custom_policy_limit_exceeded"));
  assert.equal(overLimit.spaceSummaries[0]?.status, "blocked");
});

test("parses bounded CLI options without inventing an output path", () => {
  assert.deepEqual(parseDataConnectionRetentionRequestArgs(["--limit", "999", "--strict"]), {
    candidateLimit: 250,
    output: undefined,
    strict: true
  });
  assert.deepEqual(parseDataConnectionRetentionRequestArgs(["--output", "bundle.json", "--limit", "12"]), {
    candidateLimit: 12,
    output: "bundle.json",
    strict: false
  });
});
