import {isDeepStrictEqual} from "node:util";
import {parseActionAutomation, type ActionTypeDefinition} from "#shared/actions";
import type {IntakeAgentWorkflow} from "./intake_agent_workflow.js";
import type {IntakeFollowupConfiguration} from "./intake_followup_config.js";
import type {WriteOutboxScope} from "./write_outbox_scheduler.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import {projectServiceAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";

/** Called for each scheduler pass with the tenant's current published project registry. */
export function projectActionAutomations(actions: ActionTypeDefinition[], scope: WriteOutboxScope, enabledScopes: WriteOutboxScope[]) {
  const planning = new Map<string, IntakeAgentWorkflow>();
  const related = new Map<string, IntakeFollowupConfiguration>();
  function add<T extends {workflowId: string; actionTypeIds: string[]}>(map: Map<string, T>, item: T) {
    const existing = map.get(item.workflowId);
    if (existing) {
      const {actionTypeIds: _previousIds, ...previous} = existing;
      const {actionTypeIds: _nextIds, ...next} = item;
      if (!isDeepStrictEqual(previous, next)) throw new Error(`Conflicting published automation bindings: ${item.workflowId}`);
      existing.actionTypeIds.push(...item.actionTypeIds);
    } else map.set(item.workflowId, item);
  }
  for (const action of actions) {
    if (!action.automation) continue;
    if (action.projectId !== scope.projectId) throw new Error("Automation Action belongs to another project");
    const automation = parseActionAutomation(action.automation, action.parameters.map(parameter => parameter.id));
    if (automation.agent) {
      if (!action.agentInput || !action.agentLifecycle) throw new Error("Agent automation requires published input and lifecycle configuration");
      add(planning, {...scope, ...automation.agent, actionTypeIds: [action.id]});
    }
    if (automation.relatedRecord) {
      const binding = automation.relatedRecord;
      if (!enabledScopes.some(target => target.organizationId === scope.organizationId && target.spaceId === scope.spaceId
        && target.projectId === binding.operationsProjectId)) throw new Error("Related record target project is not enabled for governed execution");
      add(related, {...scope, ...binding, actionTypeIds: [action.id]});
    }
  }
  return {planningWorkflows: [...planning.values()], followupWorkflows: [...related.values()]};
}

/** Published Actions may outlive an Agent. Only materialize workflows whose
 * Agent and project projection still resolve to the same lifecycle-owned row. */
export async function existingAgentWorkflows(
  workflows: IntakeAgentWorkflow[],
  agents: Pick<PlatformAgentStudioService, "list">
): Promise<IntakeAgentWorkflow[]> {
  const checks = await Promise.all(workflows.map(async workflow => {
    const listed = await agents.list(2, {
      organizationId: workflow.organizationId,
      spaceId: workflow.spaceId,
      projectId: workflow.projectId,
      resourceId: workflow.resourceId,
      resourceType: "runtime-agent",
      ...projectServiceAccessElevation(
        "project-action-automation-scheduler",
        "verify lifecycle-owned Agents for project Action automations",
        {
          projectId: workflow.projectId,
          resourceId: workflow.resourceId,
          resourceType: "runtime-agent"
        }
      )
    });
    return listed.items.some(agent => agent.agentId === workflow.agentId
      && agent.projectId === workflow.projectId && agent.resourceId === workflow.resourceId);
  }));
  return workflows.filter((_workflow, index) => checks[index]);
}
