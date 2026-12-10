import { createHash } from "node:crypto";
import type { WriteProposalRecord, WriteProposalRequest } from "#shared/actions";
import { proposalRequestDigest } from "../proposals/write_proposal_idempotency.js";
import type { PlatformObjectSetPrincipal, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import type { UpdateCompletedIntakeProgress } from "./completed_intake_progress.js";
import { createCompletedIntakeWorker, requireIntakeWorkflowPrincipal } from "./completed_intake_worker.js";
import type { IntakeProposalReader } from "./intake_proposal_page.js";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";

export interface IntakeFollowupWorkflow extends WriteOutboxScope {
  workflowId: string;
  actionTypeIds: string[];
  intakePrincipalId: string;
  applicationObjectTypeId: string;
  operationsProjectId: string;
  operationsPrincipalId: string;
  createActionTypeId: string;
  sourceIdentityParameterId: string;
  sourceIdentityPropertyId: string;
  targetIdentityParameterId: string;
  targetIdentityColumn: string;
  targetSourceProjectColumn: string;
}

export function createIntakeFollowupWorker(options: {
  workflows: IntakeFollowupWorkflow[];
  proposals: IntakeProposalReader & Pick<PlatformWriteProposalService, "create">;
  updateProgress?: UpdateCompletedIntakeProgress;
  authorize: (workflow: IntakeFollowupWorkflow) => Promise<PlatformObjectSetPrincipal | null>;
  /** Must read the authorized source and verify the executed intake's actual application identity. */
  verifyApplication: (workflow: IntakeFollowupWorkflow, proposal: WriteProposalRecord, requestId: string,
    principal: PlatformObjectSetPrincipal) => Promise<void>;
  /** Must distinguish a missing row from access denial, unavailable index, or read failure. */
  followupExists: (workflow: IntakeFollowupWorkflow, requestId: string, principal: PlatformObjectSetPrincipal) => Promise<boolean>;
  onError: (error: unknown, proposalId: string) => void;
}) {
  const identities = new Set<string>();
  const workers = options.workflows.map(input => {
    const workflow = structuredClone(input);
    for (const key of ["organizationId", "spaceId", "projectId", "workflowId", "intakePrincipalId", "applicationObjectTypeId",
      "operationsProjectId", "operationsPrincipalId", "createActionTypeId", "sourceIdentityParameterId", "sourceIdentityPropertyId", "targetIdentityParameterId", "targetIdentityColumn", "targetSourceProjectColumn"] as const) {
      if (!workflow[key]?.trim()) throw new Error(`Follow-up workflow requires ${key}`);
    }
    if (workflow.projectId === workflow.operationsProjectId || workflow.intakePrincipalId === workflow.operationsPrincipalId)
      throw new Error("Follow-up workflow requires separate source and operations projects and principals");
    if (!workflow.actionTypeIds.length || workflow.actionTypeIds.some(id => !id.trim())) throw new Error("Intake Actions are required");
    const identity = JSON.stringify([workflow.organizationId, workflow.spaceId, workflow.projectId, workflow.workflowId]);
    if (identities.has(identity)) throw new Error("Duplicate follow-up workflow");
    identities.add(identity);
    return { workflow, run: createCompletedIntakeWorker({
      proposals: options.proposals, actionTypeIds: workflow.actionTypeIds, workflowId: workflow.workflowId,
      workflowBinding: workflow,
      updateProgress: options.updateProgress,
      onError: options.onError,
      consume: async (proposal, _completionKey, signal) => {
        if (proposal.requestedBy !== workflow.intakePrincipalId) return;
        const requestId = proposal.parameters?.[workflow.sourceIdentityParameterId];
        if (typeof requestId !== "string" || !requestId.trim()) throw new Error("Executed intake has no valid application identity");
        const creation = proposal.actions?.[0];
        const payload = creation?.payloadPreview;
        if (proposal.actions?.length !== 1 || creation?.ruleKind !== "create"
          || !payload || typeof payload !== "object" || Array.isArray(payload)
          || (payload as Record<string, unknown>)[workflow.sourceIdentityPropertyId] !== requestId) {
          throw new Error("Executed intake identity does not match its resolved create payload");
        }
        const principal = await requireIntakeWorkflowPrincipal(
          () => options.authorize(workflow), workflow.operationsPrincipalId,
          "Follow-up operations principal is unavailable or unauthorized"
        );
        if (signal.aborted) return;
        if (await options.followupExists(workflow, requestId, principal)) return;
        if (signal.aborted) return;
        // Only a missing target needs source expansion and a native create.
        await options.verifyApplication(workflow, proposal, requestId, principal);
        if (signal.aborted) return;
        // Object-based identity deduplicates even different intake proposals for the same application.
        // Do not include the current clock or mutable operator fields in the request.
        const key = createHash("sha256").update(JSON.stringify([workflow.organizationId, workflow.spaceId,
          workflow.projectId, workflow.operationsProjectId, workflow.createActionTypeId, requestId])).digest("hex");
        const request: WriteProposalRequest = {
          organizationId: workflow.organizationId, spaceId: workflow.spaceId, projectId: workflow.operationsProjectId,
          actionTypeId: workflow.createActionTypeId, requestedBy: principal.id,
          idempotencyKey: `intake-followup-${key}`, persist: true,
          question: "Initialize private follow-up for an accepted application.",
          parameters: { [workflow.targetIdentityParameterId]: requestId }
        };
        await options.proposals.create({ ...request, idempotencyRequestDigest: proposalRequestDigest(request),
          actor: principal.id, actorGroups: principal.groups, actorPermissions: principal.permissions });
      }
    }) };
  });
  return async (scope: WriteOutboxScope, signal: AbortSignal) => {
    for (const {workflow, run} of workers) {
      if (signal.aborted) return;
      if (scope.organizationId === workflow.organizationId && scope.spaceId === workflow.spaceId
        && scope.projectId === workflow.projectId) await run(scope, signal);
    }
  };
}
