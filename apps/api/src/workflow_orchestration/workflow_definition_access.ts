import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {NativeWorkflowOperationProvider} from "../platform/operations/platform_operation_native_workflow_provider.js";
import type { WorkflowDefinition } from "./workflow_definition.js";
import type { PlatformProjectAccessOptions } from "../platform/projects/platform_project_contract.js";
import type { PlatformLogicService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { logicFunctionResourceScope, logicFunctionVisibleInScope } from "../platform/logic/access/platform_logic_project_binding_model.js";
class WorkflowDependencyError extends Error { constructor(message: string, readonly status: number) { super(message); } }
interface WorkflowDependencyAccess { nativeAccess?:PlatformObjectSetAccessRequest;organizationId: string; spaceId: string; accessOptions: PlatformProjectAccessOptions }

export async function authorizeWorkflowDefinitionDependencies(definition: WorkflowDefinition, access: WorkflowDependencyAccess, context: {
  nativeOperations?:NativeWorkflowOperationProvider;projects?: PlatformProjectService; logic?: PlatformLogicService; agents?: PlatformAgentStudioService; auth?: PlatformAuthService;
}): Promise<void> {
  const scope = { ...access.accessOptions, projectId: definition.projectId, organizationId: access.organizationId, spaceId: access.spaceId };
  const roles = new Set<string>();
  for (const node of definition.nodes) {
    if (node.kind === "approval") { node.reviewerRoleIds.forEach(role => roles.add(role)); continue; }
    if(node.kind==="operation"){
      if(!context.nativeOperations||!access.nativeAccess)throw new WorkflowDependencyError("workflow native operation authority is unavailable",503);
      await context.nativeOperations.validateBinding(access.nativeAccess,{operation:node.operation,target:node.target,requestPins:node.requestPins});continue;
    }
    if (node.kind === "logic") {
      if (!context.logic?.listFunctionVersions) throw new WorkflowDependencyError("workflow function version validation is unavailable", 503);
      const current = await context.logic.getFunction(node.resourceId, scope);
      if (!current || current.id !== node.resourceId || !logicFunctionVisibleInScope(current, { projectId: definition.projectId })) throw new WorkflowDependencyError("workflow dependency is unavailable in this project", 404);
      if (logicFunctionResourceScope(current) === "project") {
        const binding = current.projectBinding;
        if (!binding?.resourceId || !binding.projectId || !context.projects?.getResource) throw new WorkflowDependencyError("workflow function repository validation is unavailable", 503);
        const resource = (await context.projects.getResource(binding.projectId, binding.resourceId, access.accessOptions)).resource;
        if (!resource || resource.status !== "active" || resource.projectId !== definition.projectId || resource.resourceId !== binding.resourceId || (binding.resourceType && resource.resourceType !== binding.resourceType)) throw new WorkflowDependencyError("workflow function repository is unavailable", 404);
      }
      const versions = await context.logic.listFunctionVersions(node.resourceId, scope);
      const version = versions.find(version => version.version === node.version && version.definition.version === node.version && version.functionId === node.resourceId && version.definition.id === node.resourceId && logicFunctionVisibleInScope(version.definition, { projectId: definition.projectId }));
      if (!version || version.definition.status === "draft" || version.definition.status === "deprecated") throw new WorkflowDependencyError("workflow function version is unavailable", 409);
      if (logicFunctionResourceScope(version.definition) === "project") {
        const binding = version.definition.projectBinding;
        if (!binding?.resourceId || !binding.projectId || !context.projects?.getResource) throw new WorkflowDependencyError("workflow function repository validation is unavailable", 503);
        const resource = (await context.projects.getResource(binding.projectId, binding.resourceId, access.accessOptions)).resource;
        if (!resource || resource.status !== "active" || resource.projectId !== definition.projectId || resource.resourceId !== binding.resourceId || (binding.resourceType && resource.resourceType !== binding.resourceType)) throw new WorkflowDependencyError("workflow function repository is unavailable", 404);
      }
    } else if (node.kind === "agent") {
      if (!context.agents || !context.projects?.getResource) throw new WorkflowDependencyError("workflow Agent validation is unavailable", 503);
      const { app } = await context.agents.getPublishedApp(node.resourceId, scope);
      if (!app || app.projectId !== definition.projectId || app.agentId !== node.resourceId) throw new WorkflowDependencyError("workflow dependency is unavailable in this project", 404);
      if (String(app.version) !== node.version) throw new WorkflowDependencyError("workflow Agent version is unavailable", 409);
      const resource = (await context.projects.getResource(app.projectId, app.resourceId, access.accessOptions)).resource;
      if (!resource || resource.status !== "active" || resource.projectId !== definition.projectId || resource.resourceId !== app.resourceId || resource.resourceType !== app.resourceType) throw new WorkflowDependencyError("workflow Agent resource is unavailable", 404);
    }
  }
  if (roles.size) {
    if (!context.auth?.validateObjectSecurityReferencesForTenant) throw new WorkflowDependencyError("workflow reviewer role validation is unavailable", 503);
    const checked = await context.auth.validateObjectSecurityReferencesForTenant({ userIds: [], groupIds: [], roleIds: [...roles], permissionIds: [] }, { organizationId: access.organizationId, spaceId: access.spaceId });
    if (checked.unknownRoleIds.length) throw new WorkflowDependencyError("workflow reviewer role is unavailable", 409);
  }
}
