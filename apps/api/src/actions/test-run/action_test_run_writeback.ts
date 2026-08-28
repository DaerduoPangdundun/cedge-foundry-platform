import { createHash } from "node:crypto";
import type {
  ActionEffectDefinition,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type { ActionTestRunWritebackCallResult } from "#shared/action-test-runs";
import type { PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformActionSideEffectDispatcher } from "../proposals/write_proposal_service.js";
import {
  assertActionWritebackResponseContract,
  resolveActionWritebackResponseReferences
} from "../execution/action_writeback_response.js";

export interface PlatformActionTestRunWritebackExecutor {
  execute(input: {
    effect: ActionEffectDefinition;
    proposal: WriteProposalRecord;
    principal: PlatformObjectSetPrincipal;
    signal?: AbortSignal;
  }): Promise<ActionTestRunWritebackExecution>;
}

export interface ActionTestRunWritebackExecution {
  ok: boolean;
  externalCallSubmitted: boolean;
  mutationSubmitted: false;
  result?: ActionTestRunWritebackCallResult;
  blockers: string[];
  warnings: string[];
}

/**
 * Executes only the result-producing writeback webhook phase. It never invokes
 * the governed object executor and never dispatches post-apply side effects.
 */
export function createActionTestRunWritebackExecutor(
  dispatcher: PlatformActionSideEffectDispatcher
): PlatformActionTestRunWritebackExecutor {
  return {
    execute: async ({ effect, proposal, principal, signal }) => {
      if (effect.kind !== "webhook" || effect.webhook?.mode !== "writeback") {
        return blocked("Test Run writeback execution requires one configured writeback webhook.");
      }
      const outbox = ephemeralOutbox(proposal);
      let dispatched;
      try {
        dispatched = await dispatcher.dispatch({
          effect,
          phase: "pre_object_write",
          proposal,
          outbox
        }, { signal, currentPrincipal: principal });
      } catch (error) {
        return {
          ...blocked(error instanceof Error ? error.message : String(error)),
          externalCallSubmitted: true
        };
      }
      if (!dispatched.ok) {
        return {
          ok: false,
          externalCallSubmitted: true,
          mutationSubmitted: false,
          blockers: dispatched.blockers.length
            ? dispatched.blockers
            : [`Writeback webhook '${effect.webhook.webhookId}' did not complete.`],
          warnings: dispatched.warnings
        };
      }
      const parsed = parseDispatcherResult(effect, dispatched.outputPreview);
      if (!parsed) {
        return {
          ok: false,
          externalCallSubmitted: true,
          mutationSubmitted: false,
          blockers: ["Writeback webhook returned no valid immutable execution result."],
          warnings: dispatched.warnings
        };
      }
      try {
        assertActionWritebackResponseContract(parsed.responseBody, effect.webhook.outputSchema ?? []);
      } catch (error) {
        return {
          ok: false,
          externalCallSubmitted: true,
          mutationSubmitted: false,
          blockers: [error instanceof Error ? error.message : String(error)],
          warnings: dispatched.warnings
        };
      }
      return {
        ok: true,
        externalCallSubmitted: true,
        mutationSubmitted: false,
        result: parsed,
        blockers: [],
        warnings: dispatched.warnings
      };
    }
  };
}

export function applyWritebackResponses(
  proposal: WriteProposalRecord,
  results: ActionTestRunWritebackCallResult[]
): WriteProposalRecord {
  const byEffect = new Map(results.map((result) => [result.effectId, result.responseBody]));
  let resolved = proposal;
  for (const [effectId, responseBody] of byEffect) {
    resolved = {
      ...resolved,
      actions: resolved.actions.map((action) => ({
        ...action,
        ...(action.payloadPreview !== undefined
          ? { payloadPreview: resolveActionWritebackResponseReferences(action.payloadPreview, effectId, responseBody) }
          : {})
      }))
    };
  }
  return {
    ...resolved
  };
}

function parseDispatcherResult(
  effect: ActionEffectDefinition,
  value: unknown
): ActionTestRunWritebackCallResult | null {
  if (!isRecord(value) || !isRecord(value.webhookDispatch)) return null;
  const dispatch = value.webhookDispatch;
  const operationId = text(value.operationId);
  if (!operationId || dispatch.dryRun !== false) return null;
  const statusCode = typeof dispatch.statusCode === "number" ? dispatch.statusCode : undefined;
  if (statusCode === undefined || statusCode < 200 || statusCode >= 300) return null;
  const responseBody = dispatch.responseBody;
  return {
    effectId: effect.id,
    webhookId: effect.webhook!.webhookId,
    operationId,
    statusCode,
    responseDigest: digest(responseBody),
    ...(responseBody !== undefined ? { responseBody: structuredClone(responseBody) } : {})
  };
}

function ephemeralOutbox(proposal: WriteProposalRecord): WriteExecutionOutboxRecord {
  return {
    outboxId: `test-run:${proposal.proposalId}`,
    proposalId: proposal.proposalId,
    ...(proposal.requestedBy ? { requestedBy: proposal.requestedBy } : {}),
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    ...(proposal.resourceId ? { resourceId: proposal.resourceId } : {}),
    ...(proposal.resourceType ? { resourceType: proposal.resourceType } : {}),
    ...(proposal.organizationId ? { organizationId: proposal.organizationId } : {}),
    ...(proposal.spaceId ? { spaceId: proposal.spaceId } : {}),
    operation: proposal.operation,
    ...(proposal.actionTypeId ? { actionTypeId: proposal.actionTypeId } : {}),
    ...(proposal.actionTypeVersion ? { actionTypeVersion: proposal.actionTypeVersion } : {}),
    ...(proposal.executorBinding ? { executorBinding: structuredClone(proposal.executorBinding) } : {}),
    status: "blocked",
    attempt: 0,
    maxAttempts: 1,
    createdAt: proposal.createdAt,
    updatedAt: proposal.createdAt,
    blockedReason: "Ephemeral Action Test Run; object execution is disabled.",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: false,
    executorAttached: false
  };
}

function blocked(message: string): ActionTestRunWritebackExecution {
  return {
    ok: false,
    externalCallSubmitted: false,
    mutationSubmitted: false,
    blockers: [message],
    warnings: []
  };
}

function digest(value: unknown): string {
  return `sha256:${createHash("sha256").update(stableJson(value)).digest("hex")}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
