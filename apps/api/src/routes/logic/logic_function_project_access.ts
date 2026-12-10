import type { LogicFunctionDefinition, LogicFunctionId } from "#shared/logic";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import { LogicServiceError } from "../../platform/logic/models/platform_logic_errors.js";
import {
  logicFunctionResourceScope,
  logicFunctionVisibleInScope as functionVisibleInScope
} from "../../platform/logic/access/platform_logic_project_binding_model.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";
import {
  routeLogicBranchContext,
  type RouteLogicBranchContext
} from "./logic_function_route_model.js";

export type LogicFunctionRepositoryAction = "read" | "update";

export function logicFunctionVisibleInScope(
  definition: LogicFunctionDefinition,
  filters: PlatformProjectContextFilters = {}
): boolean {
  return functionVisibleInScope(definition, filters);
}

/**
 * Resolve a Function only after authorizing its exact active repository.
 * Project membership is necessary but is not a substitute for repository access.
 */
export async function requireLogicFunctionInRequestedProject(
  logic: PlatformLogicService,
  functionId: LogicFunctionId,
  url: URL,
  access: RouteProjectAccessResult,
  branchContext: RouteLogicBranchContext = routeLogicBranchContext(url),
  projects?: PlatformProjectService,
  repositoryAction: LogicFunctionRepositoryAction = "read"
): Promise<LogicFunctionDefinition | null> {
  const filters = projectContextFiltersFromUrl(url);
  const definition = await logic.getFunction(functionId, {
    ...filters,
    ...branchContext,
    ...access.accessOptions
  });
  if (!definition) return null;
  const resourceScope = logicFunctionResourceScope(definition);
  if (!resourceScope) return null;
  if (resourceScope === "system" || resourceScope === "tenant") return definition;
  const binding = definition.projectBinding;
  if (!binding?.projectId || !binding.resourceId) {
    throw new LogicServiceError("logic Function repository binding is incomplete", 409);
  }
  if (!logicFunctionVisibleInScope(definition, filters)) return null;
  if (!projects?.getResource) {
    throw new LogicServiceError("logic Function repository authorization is unavailable", 503);
  }
  if (repositoryAction === "update" && !projects.authorizeResource) {
    throw new LogicServiceError("logic Function repository update authorization is unavailable", 503);
  }
  try {
    const response = repositoryAction === "update"
      ? await projects.authorizeResource!(
          binding.projectId,
          binding.resourceId,
          "update",
          access.accessOptions
        )
      : await projects.getResource(
          binding.projectId,
          binding.resourceId,
          access.accessOptions
        );
    const resource = response.resource;
    if (!resource || resource.status !== "active") return null;
    if (binding.resourceType && resource.resourceType !== binding.resourceType) return null;
    return definition;
  } catch (error) {
    if (routeErrorStatus(error) === 404) return null;
    throw error;
  }
}

function routeErrorStatus(error: unknown): number | undefined {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" ? status : undefined;
}
