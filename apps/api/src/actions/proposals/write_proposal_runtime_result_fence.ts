import {createProposalActionRuntimeBatch} from "../registry/action_runtime_authority.js";
import type {PlatformWriteProposalServicesOptions} from "./write_proposal_service.js";
import {actionEvidenceAccessFactory,withActionEvidenceAccess} from "../authority/action_evidence_context.js";

/** Fence native response delivery after commits/async providers; never undo or replay a completed effect. */
export function actionRuntimeResultFence<T extends object>(service: T, options: PlatformWriteProposalServicesOptions, skip: string[] = []): T {
  async function verify(value: unknown, authorize: ReturnType<typeof createProposalActionRuntimeBatch>): Promise<void> {
    if (Array.isArray(value)) {for (const item of value) await verify(item, authorize); return;}
    if (!value || typeof value !== "object") return;
    const row = value as Record<string, unknown>;
    if (row.mode === "write_proposed" || typeof row.outboxId === "string" && typeof row.operation === "string") {
      await authorize(row as unknown as Parameters<typeof authorize>[0]); return;
    }
    // Business parameter/payload objects are not admission records.
    for (const key of ["proposal", "outbox", "result", "items", "proposals", "outboxes"]) if (row[key]) await verify(row[key], authorize);
  }
  return Object.fromEntries(Object.entries(service).map(([key, fn]) => [key, typeof fn !== "function" ? fn : async (...args: unknown[]) => {
    const factory=key==="create"&&args[2]?async()=>args[2] as import("#shared/objects").PlatformObjectSetAccessRequest:actionEvidenceAccessFactory(args);
    return withActionEvidenceAccess(factory,async()=>{
      const result = await fn.apply(service, args);
      const read=key==="get"||key.startsWith("list")||["getOutbox","execute","revertOutbox","reject","withdraw","observeOutcome","reviewDecision"].includes(key);
      if(!skip.includes(key))await verify(result, createProposalActionRuntimeBatch(options,read?"read":"act"));
      return result;
    });
  }])) as T;
}
