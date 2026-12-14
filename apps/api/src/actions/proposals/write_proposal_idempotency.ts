import { createHash } from "node:crypto";
import type { WriteProposalRecord, WriteProposalRequest } from "#shared/actions";
import { actionProposalIdempotencyIdentityText } from "#shared/actions";
import { HttpRouteError } from "../../http/route_helpers.js";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value)
    .filter(([, item]) => item !== undefined).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function proposalRequestDigest(request: WriteProposalRequest): string {
  const { idempotencyKey: _key, idempotencyRequestDigest: _digest, ...payload } = request;
  return createHash("sha256").update(canonical(payload)).digest("hex");
}

export function proposalIdempotency(request: WriteProposalRequest): WriteProposalRecord["idempotency"] | undefined {
  if (!request.idempotencyKey) return undefined;
  if (!/^[A-Za-z0-9_-]{16,160}$/u.test(request.idempotencyKey) ||
    !/^[a-f0-9]{64}$/u.test(request.idempotencyRequestDigest ?? "") ||
    !request.organizationId || !request.spaceId || !request.projectId || !request.requestedBy)
    throw new HttpRouteError("idempotent proposal creation requires verified tenant, project, actor and request digest", 400);
  const keyDigest = createHash("sha256").update(actionProposalIdempotencyIdentityText({
    organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId,
    actor: request.requestedBy, actionTypeId: request.actionTypeId ?? request.operation,
    key: request.idempotencyKey
  })).digest("hex");
  return { keyDigest, requestDigest: request.idempotencyRequestDigest! };
}

export function idempotentProposalId(request: WriteProposalRequest): string | undefined {
  const identity = proposalIdempotency(request);
  return identity ? `proposal-request-${identity.keyDigest}` : undefined;
}

/** Derive the original request identity from current authenticated scope; no calculation or write is performed. */
export function proposalRequestLookupIdentity(input: {
  organizationId?: string; spaceId?: string; projectId?: string; actor?: string; actionTypeId: string; idempotencyKey: string;
}): {proposalId: string; keyDigest: string} {
  if (!input.organizationId || !input.spaceId || !input.projectId || !input.actor
    || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/u.test(input.actionTypeId)
    || !/^[A-Za-z0-9_-]{16,160}$/u.test(input.idempotencyKey)) {
    throw new HttpRouteError("proposal request lookup requires verified tenant, project, actor, Action and request key",400);
  }
  const keyDigest=createHash("sha256").update(actionProposalIdempotencyIdentityText({
    organizationId:input.organizationId,spaceId:input.spaceId,projectId:input.projectId,
    actor:input.actor,actionTypeId:input.actionTypeId,key:input.idempotencyKey
  })).digest("hex");
  return {proposalId:`proposal-request-${keyDigest}`,keyDigest};
}

export function assertProposalReplay(existing: WriteProposalRecord, request: WriteProposalRequest): void {
  const identity = proposalIdempotency(request);
  // URL resource filters are merged after hashing the body and are not part of the stable key.
  if (!identity || existing.idempotency?.keyDigest !== identity.keyDigest ||
    existing.idempotency.requestDigest !== identity.requestDigest ||
    existing.resourceId !== request.resourceId || existing.resourceType !== request.resourceType)
    throw new HttpRouteError("idempotency key was already used for a different proposal request", 409);
}
