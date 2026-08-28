import type { PlatformActionRegistryScope } from "../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl } from "../platform/projects/project_context_filtering.js";

export function actionScopeFromUrl(url: URL): PlatformActionRegistryScope {
  const filters = projectContextFiltersFromUrl(url);
  const scope = url.searchParams.get("scope")?.trim();
  return {
    ...filters,
    ...(scope === "all" || scope === "global" || scope === "project" ? { scope } : {})
  };
}
