import assert from "node:assert/strict";
import test from "node:test";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import {
  platformAuthAuthorizationModel,
  type PlatformAuthUser
} from "./platform_auth_model.js";
import {
  assertNoHighRiskGrantsAtCreation,
  requireApprovedHighRiskGrantChange
} from "./platform_auth_grant_approval.js";

const ACTOR: PlatformAuthUser = {
  userId: "admin-1",
  username: "admin-one",
  displayName: "Admin One",
  status: "active",
  roles: ["platform-admin"],
  groups: [],
  permissions: [],
  organizationId: "org-one",
  defaultSpaceId: "space-one",
  createdAt: "2026-08-21T00:00:00.000Z",
  updatedAt: "2026-08-21T00:00:00.000Z"
};

test("high-risk principals cannot be created directly", () => {
  assert.throws(() => assertNoHighRiskGrantsAtCreation(
    { roles: ["platform-admin"] },
    [],
    platformAuthAuthorizationModel()
  ), /created without elevated grants/);
});

test("high-risk grant updates create, bind, and one-time consume a two-person approval", async () => {
  let payload: Record<string, unknown> | undefined;
  let consumed = false;
  const approvalId = "approval-one";
  const resolver = () => ({
    createApproval: async (request: { payload?: Record<string, unknown> }) => {
      payload = request.payload;
      return response(record("pending", payload));
    },
    getApproval: async () => record("approved", payload),
    consumeApproval: async (_id: string, request: { idempotencyKey: string }) => {
      assert.equal(request.idempotencyKey, payload?.grantDigest);
      consumed = true;
      return response({ ...record("approved", payload), consumption: {
        consumer: "authentication.high-risk-grant",
        idempotencyKey: request.idempotencyKey,
        consumedAt: "2026-08-21T00:03:00.000Z",
        consumedBy: ACTOR.username
      } });
    }
  });
  const base = {
    targetKind: "user" as const,
    targetId: "user-two",
    expectedUpdatedAt: "2026-08-21T00:00:00.000Z",
    existing: { roles: ["viewer"] },
    desired: { roles: ["platform-admin"], markingIds: ["classified"] },
    groups: [],
    model: platformAuthAuthorizationModel(),
    actor: ACTOR,
    tenant: { organizationId: "org-one", spaceId: "space-one" },
    approvals: resolver
  };

  await assert.rejects(() => requireApprovedHighRiskGrantChange(base), /requires approval: approval-one/);
  assert.equal(payload?.kind, "auth_grant_change_v1");
  assert.equal(payload?.targetId, "user-two");
  assert.equal(typeof payload?.grantDigest, "string");

  const consumption = await requireApprovedHighRiskGrantChange({ ...base, approvalId });
  assert.equal(consumed, false);
  await consumption?.complete();
  assert.equal(consumed, true);
});

function record(
  status: ControlPanelApprovalRecord["status"],
  payload: Record<string, unknown> | undefined
): ControlPanelApprovalRecord {
  return {
    approvalId: "approval-one",
    kind: "control_panel_approval",
    moduleId: "authentication",
    title: "High-risk grants",
    status,
    createdAt: "2026-08-21T00:00:00.000Z",
    updatedAt: "2026-08-21T00:02:00.000Z",
    requestedAt: "2026-08-21T00:00:00.000Z",
    requestedByPrincipalId: ACTOR.userId,
    reviewedByPrincipalId: "reviewer-two",
    ...(payload ? { payload } : {})
  };
}

function response(approval: ControlPanelApprovalRecord) {
  return {
    ok: true as const,
    kind: "control_panel_approval" as const,
    generatedAt: "2026-08-21T00:02:00.000Z",
    approval
  };
}
