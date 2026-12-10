import type { WorkflowDefinition } from "../../workflow_orchestration/workflow_definition.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";
import { authorizeWorkflowDefinitionDependencies } from "../../workflow_orchestration/workflow_definition_access.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";

/** HTTP publication and background execution share the same dependency checks. */
export function authorizeWorkflowDependencies(definition: WorkflowDefinition, access: RouteProjectAccessResult & {nativeAccess?:PlatformObjectSetAccessRequest}, context: Parameters<typeof authorizeWorkflowDefinitionDependencies>[2]): Promise<void> {
  return authorizeWorkflowDefinitionDependencies(definition, access, context);
}
