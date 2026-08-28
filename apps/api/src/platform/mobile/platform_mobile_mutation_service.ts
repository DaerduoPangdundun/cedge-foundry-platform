import { createHash } from "node:crypto";
import type {
  PlatformMobileMutation,
  PlatformMobileMutationBatchRequest,
  PlatformMobileMutationBatchResponse,
  PlatformMobileMutationKind,
  PlatformMobileMutationResult
} from "#shared";
import type { PlatformMobilePersistence } from "../../core/persistence/platform_mobile_persistence.js";
import { routeErrorBody, routeErrorStatus } from "../../http/route_helpers.js";
import type { ResolvedPlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface PlatformMobileMutationContext {
  actor: { userId: string; username?: string; displayName?: string };
  tenant: ResolvedPlatformTenantScope;
}

export type PlatformMobileMutationAdapter = (
  payload: Record<string, unknown>,
  context: PlatformMobileMutationContext
) => Promise<{ result?: Record<string, unknown>; resourceVersion?: string }>;

interface StoredMutationReceipt {
  userId: string;
  requestDigest: string;
  result: PlatformMobileMutationResult;
}

export function createPlatformMobileMutationService(
  persistence: PlatformMobilePersistence,
  adapters: Record<PlatformMobileMutationKind, PlatformMobileMutationAdapter>
) {
  return {
    applyBatch: async (
      request: PlatformMobileMutationBatchRequest,
      context: PlatformMobileMutationContext
    ): Promise<PlatformMobileMutationBatchResponse> => {
      const results: PlatformMobileMutationResult[] = [];
      for (const mutation of request.mutations) {
        results.push(await applyOne(persistence, adapters, mutation, context));
      }
      return {
        ok: true,
        kind: "platform_mobile_mutation_batch",
        batchId: request.batchId,
        results,
        summary: {
          applied: results.filter((item) => item.status === "applied").length,
          duplicate: results.filter((item) => item.status === "duplicate").length,
          conflict: results.filter((item) => item.status === "conflict").length,
          rejected: results.filter((item) => item.status === "rejected").length,
          retryable: results.filter((item) => item.status === "retryable").length
        }
      };
    }
  };
}

async function applyOne(
  persistence: PlatformMobilePersistence,
  adapters: Record<PlatformMobileMutationKind, PlatformMobileMutationAdapter>,
  mutation: PlatformMobileMutation,
  context: PlatformMobileMutationContext
): Promise<PlatformMobileMutationResult> {
  const run = () => applyOneLocked(persistence, adapters, mutation, context);
  return persistence.withMutationLock(
    `mobile-mutation:${context.tenant.organizationId}:${context.tenant.spaceId}:${context.actor.userId}:${mutation.idempotencyKey}`,
    run
  );
}

async function applyOneLocked(
  persistence: PlatformMobilePersistence,
  adapters: Record<PlatformMobileMutationKind, PlatformMobileMutationAdapter>,
  mutation: PlatformMobileMutation,
  context: PlatformMobileMutationContext
): Promise<PlatformMobileMutationResult> {
  const requestDigest = digest(stableJson({ kind: mutation.kind, payload: mutation.payload }));
  const recordId = `mmr_${digest(`${context.actor.userId}\0${mutation.idempotencyKey}`).slice(0, 40)}`;
  const existing = await persistence.getMutationReceipt<StoredMutationReceipt>(recordId, context.tenant);
  if (existing) {
    if (existing.payload.userId !== context.actor.userId || existing.payload.requestDigest !== requestDigest) {
      return baseResult(mutation, "conflict", "IDEMPOTENCY_KEY_REUSED", "idempotency key was already used for different content");
    }
    return { ...existing.payload.result, status: "duplicate" };
  }
  let result: PlatformMobileMutationResult;
  try {
    const applied = await adapters[mutation.kind](mutation.payload, context);
    result = {
      ...baseResult(mutation, "applied"),
      ...(applied.resourceVersion ? { resourceVersion: applied.resourceVersion } : {}),
      ...(applied.result ? { result: applied.result } : {})
    };
  } catch (error) {
    const status = routeErrorStatus(error);
    const body = routeErrorBody(error);
    if (status >= 500 || status === 408 || status === 429) {
      return baseResult(mutation, "retryable", typeof body.code === "string" ? body.code : "TRANSIENT_FAILURE", body.error);
    }
    result = baseResult(
      mutation,
      status === 409 || status === 412 ? "conflict" : "rejected",
      typeof body.code === "string" ? body.code : status === 409 ? "VERSION_CONFLICT" : "MUTATION_REJECTED",
      body.error
    );
  }
  const now = new Date().toISOString();
  await persistence.commitMutationReceipt(recordId, {
    payload: { userId: context.actor.userId, requestDigest, result }, createdAt: now, updatedAt: now
  }, {
    eventType: `mobile.mutation_${result.status}`,
    payload: { userId: context.actor.userId, mutationId: mutation.mutationId, kind: mutation.kind }
  }, context.tenant);
  return result;
}

function baseResult(
  mutation: PlatformMobileMutation,
  status: PlatformMobileMutationResult["status"],
  code?: string,
  message?: string
): PlatformMobileMutationResult {
  return { mutationId: mutation.mutationId, idempotencyKey: mutation.idempotencyKey, kind: mutation.kind, status, ...(code ? { code } : {}), ...(message ? { message } : {}) };
}

function digest(value: string): string { return createHash("sha256").update(value, "utf8").digest("hex"); }
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
