import type { ActionTypeDefinition } from "#shared/actions";
import type { PlatformObjectSetPrincipal, PlatformWriteDryRunService, PlatformWriteExecutionService, PlatformWriteProposalCursor, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import { automaticIntakePolicyBlockers, publishedAutomaticIntakePolicy } from "../proposals/automatic_intake_policy.js";
import { readIntakeProposalPage } from "./intake_proposal_page.js";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";

/** Durable proposals are the work queue; the cursor only bounds each scan and is safe to lose on restart. */
export function createAutomaticIntakeWorker(options: {
  proposals: PlatformWriteProposalService;
  dryRuns: PlatformWriteDryRunService;
  executions: PlatformWriteExecutionService;
  actions: (scope: WriteOutboxScope) => Promise<ActionTypeDefinition[]>;
  hasCandidates?: (scope: WriteOutboxScope) => Promise<boolean>;
  authorize: (principalId: string, actionTypeId: string, scope: WriteOutboxScope) => Promise<PlatformObjectSetPrincipal | null>;
  onError: (error: unknown, proposalId: string) => void;
}) {
  const cursors = new Map<string, PlatformWriteProposalCursor>();
  return async (scope: WriteOutboxScope, signal: AbortSignal): Promise<void> => {
    if (signal.aborted || !options.proposals.approveByPolicy) return;
    const scopeKey = JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId]);
    if (options.hasCandidates) {
      const pending = await options.hasCandidates(scope);
      if (typeof pending !== "boolean") throw new Error("Pending intake probe is unavailable");
      if (!pending) { cursors.delete(scopeKey); return; }
    }
    if (signal.aborted) return;
    const actions = (await options.actions(scope)).filter(action => action.projectId === scope.projectId && action.automaticIntakePolicy);
    if (!actions.length) return;
    const before = cursors.get(scopeKey);
    const page = await readIntakeProposalPage(options.proposals, {
      ...scope, stage: "pending", actionTypeIds: actions.map(action => action.id), ...(before ? { before } : {})
    });
    if (before && page.nextBefore?.proposalId === before.proposalId) throw new Error("Automatic intake pagination did not advance");
    for (const original of page.records) {
      if (signal.aborted) return;
      if (original.organizationId !== scope.organizationId || original.spaceId !== scope.spaceId || original.projectId !== scope.projectId) continue;
      const action = actions.find(candidate => candidate.id === original.actionTypeId);
      if (!action) continue;
      const policy = publishedAutomaticIntakePolicy(action, scope);
      if (!policy || actions.filter(candidate => candidate.automaticIntakePolicy?.policyId === policy.policyId).length !== 1) continue;
      if (original.status !== "draft" && !(original.status === "approved" && original.approvalPolicy?.policyId === policy.policyId)) continue;
      if (automaticIntakePolicyBlockers(policy, { ...original, status: "draft" }, action).length) continue;
      try {
        const principal = await options.authorize(policy.submitterPrincipalId, action.id, scope);
        if (!principal || signal.aborted) continue;
        if (original.status === "draft") await options.proposals.approveByPolicy(original.proposalId, policy.policyId, scope);
        if (signal.aborted) return;
        const filters = { ...scope, actor: principal.id, actorGroups: principal.groups, actorPermissions: principal.permissions };
        const dryRun = await options.dryRuns.dryRun(original.proposalId, filters);
        if (!dryRun.ok || signal.aborted) continue;
        await options.executions.execute(original.proposalId, { attestation: "execute_as_current_principal", confirmRealWrite: true }, filters, { currentPrincipal: principal, signal });
      } catch (error) { if (!signal.aborted) options.onError(error, original.proposalId); }
    }
    if (signal.aborted) return;
    if (page.nextBefore) cursors.set(scopeKey, page.nextBefore);
    else cursors.delete(scopeKey);
  };
}
