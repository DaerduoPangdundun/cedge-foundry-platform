import { MODEL_RESOURCE_TYPE, MODEL_TRAINING_JOB_RESOURCE_TYPE } from "#shared";
import { HttpRouteError } from "../../http/route_helpers.js";
import { projectContextFiltersFromUrl, type PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";

export function modelStudioProjectScopeFromUrl(url: URL): PlatformProjectContextFilters {
  const filters = projectContextFiltersFromUrl(url);
  if (!filters.projectId) {
    throw new HttpRouteError("model studio workspace requires projectId", 400);
  }
  return filters;
}

export function modelStudioTrainingJobScopeFromUrl(url: URL): PlatformProjectContextFilters {
  const filters = projectContextFiltersFromUrl(url);
  if (!filters.projectId || !filters.resourceId || filters.resourceType !== MODEL_TRAINING_JOB_RESOURCE_TYPE) {
    throw new HttpRouteError("model studio training job creation requires projectId, resourceId, and resourceType model-training-job", 400);
  }
  return filters;
}

export function modelStudioModelScopeFromUrl(url: URL): PlatformProjectContextFilters {
  const filters = modelStudioProjectScopeFromUrl(url);
  if (filters.resourceType && filters.resourceType !== MODEL_RESOURCE_TYPE) {
    throw new HttpRouteError("model studio model version promotion requires resourceType model", 400);
  }
  return filters;
}
