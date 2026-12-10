import { createHash } from "node:crypto";
import type { PlatformControlPanelService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PlatformAuthError,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthStoredGroup,
  type PlatformAuthUser
} from "../model/platform_auth_model.js";
import { requestedGrantPermissions } from "../sessions/platform_auth_service_session_helpers.js";

export type PlatformAuthGrantApprovalResolver = (
  tenant: PlatformTenantScope
) => Pick<PlatformControlPanelService, "getApproval" | "createApproval" | "consumeApproval">;

export interface PlatformAuthGrantApprovalConsumption {
  complete(): Promise<void>;
}

type GrantState = {
  roles?: string[];
  groups?: string[];
  permissions?: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
};

export function assertNoHighRiskGrantsAtCreation(
  desired: GrantState,
  groups: PlatformAuthStoredGroup[],
  model: PlatformAuthAuthorizationModelResponse
): void {
  if (highRiskGrantReasons({}, desired, groups, model).length) {
    throw new PlatformAuthError("high-risk principals must be created without elevated grants and elevated by an approved update", 409);
  }
}

export async function requireApprovedHighRiskGrantChange(input: {
  targetKind: "user" | "group" | "service_account";
  targetId: string;
  expectedUpdatedAt: string;
  approvalId?: string;
  existing: GrantState;
  desired: GrantState;
  groups: PlatformAuthStoredGroup[];
  model: PlatformAuthAuthorizationModelResponse;
  actor: PlatformAuthUser;
  tenant: PlatformTenantScope;
  approvals?: PlatformAuthGrantApprovalResolver;
}): Promise<PlatformAuthGrantApprovalConsumption | undefined> {
  const reasons = highRiskGrantReasons(input.existing, input.desired, input.groups, input.model);
  if (!reasons.length) return undefined;
  if (!input.approvals) throw new PlatformAuthError("high-risk grant approval service is unavailable", 503);
  const service = input.approvals(input.tenant);
  if (!service.getApproval || !service.consumeApproval) {
    throw new PlatformAuthError("high-risk grant approval service is incomplete", 503);
  }
  const payload = approvalPayload(input, reasons);
  if (!input.approvalId?.trim()) {
    const created = await service.createApproval({
      moduleId: "authentication",
      title: `Approve high-risk ${input.targetKind} grant change`,
      requestedBy: input.actor.username,
      requestedByPrincipalId: input.actor.userId,
      summary: reasons.join("; "),
      payload
    });
    throw new PlatformAuthError(`high-risk grant change requires approval: ${created.approval.approvalId}`, 409);
  }
  const approval = await service.getApproval(input.approvalId.trim());
  if (approval.moduleId !== "authentication" || approval.status !== "approved") {
    throw new PlatformAuthError("high-risk grant approval is not approved", 409);
  }
  if (stableJson(approval.payload ?? {}) !== stableJson(payload)) {
    throw new PlatformAuthError("high-risk grant approval does not match the requested mutation", 409);
  }
  const reviewer = approval.reviewedByPrincipalId ?? approval.reviewedBy;
  if (!reviewer || reviewer === input.actor.userId || reviewer === input.actor.username) {
    throw new PlatformAuthError("high-risk grant approval requires a different reviewer", 409);
  }
  const consumer = "authentication.high-risk-grant";
  const idempotencyKey = String(payload.grantDigest);
  if (approval.consumption) {
    if (approval.consumption.consumer === consumer && approval.consumption.idempotencyKey === idempotencyKey) {
      return undefined;
    }
    throw new PlatformAuthError("high-risk grant approval was consumed by another immutable target", 409);
  }
  return {
    complete: async () => {
      await service.consumeApproval!(input.approvalId!.trim(), {
        consumer,
        idempotencyKey,
        actor: input.actor.username,
        expectedUpdatedAt: approval.updatedAt,
        evidence: { targetKind: input.targetKind, targetId: input.targetId }
      });
    }
  };
}

function highRiskGrantReasons(
  existing: GrantState,
  desired: GrantState,
  groups: PlatformAuthStoredGroup[],
  model: PlatformAuthAuthorizationModelResponse
): string[] {
  const reasons: string[] = [];
  const before = requestedGrantPermissions(existing, groups, model);
  const after = requestedGrantPermissions(desired, groups, model);
  if (!before.has(PLATFORM_PERMISSION_PLATFORM_ADMIN) && after.has(PLATFORM_PERMISSION_PLATFORM_ADMIN)) {
    reasons.push("adds platform administration");
  }
  for (const [label, beforeValues, afterValues] of [
    ["organization scope", existing.organizationIds, desired.organizationIds],
    ["security markings", existing.markingIds, desired.markingIds],
    ["security classifications", existing.classificationIds, desired.classificationIds]
  ] as const) {
    const previous = new Set((beforeValues ?? []).map((value) => value.toLowerCase()));
    if ((afterValues ?? []).some((value) => !previous.has(value.toLowerCase()))) reasons.push(`expands ${label}`);
  }
  return reasons;
}

function approvalPayload(
  input: Pick<Parameters<typeof requireApprovedHighRiskGrantChange>[0], "targetKind" | "targetId" | "expectedUpdatedAt" | "desired">,
  reasons: string[]
): Record<string, unknown> {
  const bound = {
    kind: "auth_grant_change_v1",
    targetKind: input.targetKind,
    targetId: input.targetId,
    expectedUpdatedAt: input.expectedUpdatedAt,
    desired: input.desired,
    reasons
  };
  return {
    ...bound,
    grantDigest: createHash("sha256").update(stableJson(bound)).digest("hex")
  };
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
    .join(",")}}`;
}
