import type {
  ActionInterfaceExecutionResolution,
  ActionTypeDefinition
} from "#shared/actions";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  assertProjectResourcePermission,
  projectPrincipalOntologyResourceCapabilities
} from "../../platform/projects/model/platform_project_model.js";
import { actionOntologyResourceTargets } from "./action_ontology_resource_targets.js";

export async function platformActionResourceAccessBlockers(options: {
  actionType: ActionTypeDefinition;
  principal: PlatformObjectSetPrincipal;
  projects: PlatformProjectService;
  scope: {
    projectId?: string;
    organizationId?: string;
    spaceId?: string;
  };
  interfaceResolutions?: ActionInterfaceExecutionResolution[];
}): Promise<string[]> {
  const projectId = options.scope.projectId?.trim();
  const actor = options.principal.id?.trim();
  if (!projectId || !actor) {
    return ["Current Action resource authorization requires an explicit project and principal."];
  }
  const access = {
    actor,
    actorGroups: options.principal.groups,
    organizationId: options.scope.organizationId,
    spaceId: options.scope.spaceId
  };
  const response = await options.projects.getProject(projectId, access);
  if (!response.project) return ["Current Action requester no longer has project access."];
  try {
    assertProjectResourcePermission(response.project, {
      actor,
      groups: options.principal.groups ?? []
    }, "update");
  } catch {
    return ["Current Action requester no longer has project write access."];
  }

  const targets = actionOntologyResourceTargets(
    options.actionType,
    options.interfaceResolutions
  );
  if (!options.projects.hydrateOntologyResourceAccess) {
    return ["Current Action ontology-resource authorization service is unavailable."];
  }
  const project = await options.projects.hydrateOntologyResourceAccess(
    response.project,
    targets,
    access
  );
  const denied = targets.filter((target) => !projectPrincipalOntologyResourceCapabilities(
    project,
    { actor, groups: options.principal.groups ?? [] },
    target
  ).has("view"));
  return denied.length
    ? ["Current Action requester cannot view every ontology resource required by the Action."]
    : [];
}
