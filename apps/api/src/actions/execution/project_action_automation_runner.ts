import type { ActionTypeDefinition } from "#shared/actions";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectSetPrincipal, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import { createCompletedIntakeProgressStore } from "./completed_intake_progress.js";
import { createIntakeAgentWorker } from "./intake_agent_worker.js";
import { createIntakeFollowupSource } from "./intake_followup_source.js";
import { createIntakeFollowupWorker, type IntakeFollowupWorkflow } from "./intake_followup_worker.js";
import { createIntakePlanningEventWriter } from "./intake_planning_events.js";
import type { IntakeProposalReader } from "./intake_proposal_page.js";
import { existingAgentWorkflows, projectActionAutomations } from "./project_action_automations.js";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";

type AutomationKind = "follow-up" | "planning";

export function createProjectActionAutomationRunner(options: {
  enabledScopes: WriteOutboxScope[];
  readActions: (scope: WriteOutboxScope) => Promise<ActionTypeDefinition[]>;
  proposals: IntakeProposalReader & Pick<PlatformWriteProposalService, "create">;
  agents?: Pick<PlatformAgentStudioService, "list" | "enqueueRunJob" | "recoverFailedRunJob" | "getJobByEnqueueKey">;
  followupSource?: Omit<Parameters<typeof createIntakeFollowupSource>[0], "binding">;
  authorizeFollowup: (workflow: IntakeFollowupWorkflow) => Promise<PlatformObjectSetPrincipal | null>;
  resolvePrincipal: (id: string, scope: WriteOutboxScope) => Promise<PlatformObjectSetPrincipal | null>;
  persistence?: PlatformPersistenceService;
  namespace: string;
  onError: (error: unknown, context: WriteOutboxScope & { kind: AutomationKind; workflowId: string; proposalId?: string }) => void;
}) {
  const planningProgress = createCompletedIntakeProgressStore("planning", options.persistence, options.namespace);
  const followupProgress = createCompletedIntakeProgressStore("follow-up", options.persistence, options.namespace);
  const { agents, followupSource, proposals } = options;

  return async (scope: WriteOutboxScope, signal: AbortSignal): Promise<void> => {
    if (signal.aborted) return;
    const actions = await options.readActions(scope);
    const { planningWorkflows, followupWorkflows } = projectActionAutomations(actions, scope, options.enabledScopes);

    const runWorkflow = async (kind: AutomationKind, workflowId: string, run: (onError: (error: unknown, proposalId: string) => void) => Promise<void>) => {
      if (signal.aborted) return;
      const context = { ...scope, kind, workflowId };
      try { await run((error, proposalId) => options.onError(error, { ...context, proposalId })); }
      catch (error) { if (!signal.aborted) options.onError(error, context); }
    };

    for (const workflow of followupWorkflows) {
      await runWorkflow("follow-up", workflow.workflowId, async onError => {
        if (!followupSource) throw new Error("Follow-up workflows require native object and project services");
        const source = createIntakeFollowupSource({ ...followupSource, binding: () => workflow });
        await createIntakeFollowupWorker({
          workflows: [workflow], proposals, ...source, onError,
          authorize: options.authorizeFollowup, updateProgress: followupProgress
        })(scope, signal);
      });
    }

    for (const workflow of planningWorkflows) {
      await runWorkflow("planning", workflow.workflowId, async onError => {
        if (!agents) throw new Error("Intake Agent workflows require the native Agent service");
        if (!(await existingAgentWorkflows([workflow], agents)).length) return;
        const recordJob = options.persistence && createIntakePlanningEventWriter(options.persistence, options.namespace);
        await createIntakeAgentWorker({
          workflows: [workflow], proposals, agents, onError, recordJob,
          resolvePrincipal: options.resolvePrincipal, updateProgress: planningProgress,
          resolveAction: async (current, proposal) => {
            const registry = await options.readActions(current);
            const matches = registry.filter(action => action.id === proposal.actionTypeId && action.projectId === current.projectId);
            return matches.length === 1 ? matches[0] : null;
          }
        })(scope, signal);
      });
    }
  };
}
